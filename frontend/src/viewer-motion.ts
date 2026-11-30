import type { PieceViewer } from './viewer-pieces';

export interface Track {
  path: string; axis: 'x' | 'y' | 'z'; kind?: 'rotation' | 'translation'; travel?: number;
  keyframes?: [number, number][]; interpolation?: 'linear' | 'step';
}
export interface Motion { position: number; tracks: Track[]; drag?: { label: string; paths: string[] } }

export function createMotionTransforms() {
  const bases = new Map<string, { x: number; y: number; z: number }>();
  function capture(viewer: PieceViewer | undefined, motions: Record<string, Motion>) {
    bases.clear();
    for (const motion of Object.values(motions)) {
      for (const track of motion.tracks) {
        const group = viewer?.rendered.nestedGroup.groups[track.path];
        if (group) {
          const transform = track.kind === 'rotation' ? group.rotation : group.position;
          bases.set(`${track.path}:${track.kind ?? 'translation'}`, { x: transform.x, y: transform.y, z: transform.z });
        }
      }
    }
  }
  function apply(viewer: PieceViewer | undefined, motions: Record<string, Motion>,
    pose: Record<string, number>, changed?: ReadonlySet<string>) {
    if (!viewer?.ready) return;
    for (const [name, motion] of Object.entries(motions)) {
      if (changed && !changed.has(name)) continue;
      const percent = pose[name] ?? motion.position;
      const fraction = (percent - motion.position) / 100;
      for (const track of motion.tracks) {
        const group = viewer.rendered.nestedGroup.groups[track.path];
        const base = bases.get(`${track.path}:${track.kind ?? 'translation'}`);
        if (!group || !base) continue;
        const transform = track.kind === 'rotation' ? group.rotation : group.position;
        const units = track.kind === 'rotation' ? Math.PI / 180 : 1;
        if (track.keyframes) {
          const points = track.keyframes;
          if (track.interpolation === 'step') {
            let value = points[0][1];
            for (const [threshold, next] of points) {
              if (percent < threshold) break;
              value = next;
            }
            transform[track.axis] = value * units;
          } else {
            const endIndex = points.findIndex(([position], index) => index > 0 && position >= percent);
            const [start, a] = points[endIndex - 1];
            const [end, b] = points[endIndex];
            transform[track.axis] = (a + (b - a) * (percent - start) / (end - start)) * units;
          }
        } else {
          transform[track.axis] = base[track.axis] + fraction * track.travel! * units;
        }
        group.updateMatrixWorld(true);
      }
    }
  }

  return { capture, apply };
}
