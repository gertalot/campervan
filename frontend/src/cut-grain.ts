import { Matrix4, Vector3 } from 'three';
import type { Data, Placement } from './cutting-types';

const axes = { X: new Vector3(1, 0, 0), Y: new Vector3(0, 1, 0), Z: new Vector3(0, 0, 1) };
type Axis = keyof typeof axes;

// Cut profiles use positive local axes and start at the minimum of the nominal outline.
function sheetFrame(profileAxes: string, placement: Placement) {
  const match = /^Length = local ([XYZ]); width = local ([XYZ])$/.exec(profileAxes);
  if (!match || !placement.outline.length) return;
  const along = axes[match[1] as Axis], across = axes[match[2] as Axis];
  const thin = new Vector3().crossVectors(along, across);
  const localToProfile = new Matrix4().makeBasis(along, across, thin).transpose();
  const angle = placement.angle * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  // Undo the sheet rotation before finding the corner. The first vertex can be anywhere on the outline.
  let u = Infinity, v = Infinity;
  for (const [x, y] of placement.outline) {
    u = Math.min(u, c * x + s * y);
    v = Math.min(v, c * y - s * x);
  }
  localToProfile.setPosition(u, v, 0);
  return localToProfile.premultiply(new Matrix4().makeRotationZ(angle));
}

export function cabinetGrainFrames(data: Data) {
  const frames = new Map<string, Matrix4>();
  if (!data.current) return frames;
  for (const group of data.groups) {
    const result = data.state.results[`${group.key}:${data.state.settings.algorithm}`];
    if (!result || result.source !== data.sources[group.key]) continue;
    const profiles = new Map(group.parts.filter(part => part.path.startsWith('Cabinet / '))
      .map(part => [part.path, part.profile_axes]));
    for (const sheet of result.sheets) for (const placement of sheet.parts) {
      const profile = profiles.get(placement.path);
      const frame = profile && sheetFrame(profile, placement);
      if (frame) frames.set(placement.path, frame);
    }
  }
  return frames;
}
