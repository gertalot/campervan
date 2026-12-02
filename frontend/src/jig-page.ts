import { createViewerDrag } from './viewer-drag';
import { createMotionTransforms, type Motion } from './viewer-motion';
import { mountPositionSlider } from './position-slider';
import { createModelViewport } from './model-viewport';
import { setupFieldOfView } from './viewer-camera';
import { applyModelVisibility, createVisibilityButton, modelVisibility, updateVisibilityButton } from './visibility';
import { assetUrl, isStaticSite } from './site-runtime';
import { jigs, onTab, type Jig } from './tabs';

interface AssemblyNode { id: string; name: string; parts?: AssemblyNode[] }

interface JigMotion extends Motion { depthRange?: [number, number] }

export function setupJigPages(template: HTMLTemplateElement) {
  const pages = jigs.map(jig => {
    const panel = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
    panel.id = `${jig.slug}-panel`;
    const title = panel.querySelector('h2')!;
    title.id = `${jig.prefix}-title`;
    title.textContent = jig.title;
    panel.setAttribute('aria-labelledby', title.id);
    const sidebar = panel.querySelector('aside')!;
    sidebar.id = `${jig.prefix}-sidebar`;
    panel.querySelector('.sidebar-resizer')!.setAttribute('aria-controls', sidebar.id);
    panel.querySelector('.camera-controls')!.id = `${jig.prefix}-camera-controls`;
    const family = jig.slug === 'bench' ? 'bench' : 'saw';
    for (const block of panel.querySelectorAll<HTMLElement>('[data-jig]')) {
      if (block.dataset.jig !== family) block.remove();
    }
    if (jig.slug !== 'track-saw') panel.querySelector('.track-length')?.remove();
    template.before(panel);
    return setupJig(panel, jig);
  });
  return { setSession(id: string) { for (const page of pages) page.setSession(id); } };
}

function setupJig(panel: HTMLElement, jig: Jig) {
  const container = panel.querySelector<HTMLElement>('.model-viewport')!;
  container.id = `${jig.prefix}-viewer`;
  const status = panel.querySelector<HTMLElement>('[role="status"]')!;
  const storage = `campervan.${jig.storage}`;
  let motions: Record<string, JigMotion> = {};
  const positionKey = `${storage}.positions`;
  const saved: Record<string, number> = JSON.parse(localStorage.getItem(positionKey) ?? '{}');
  const { finished_strip_mm, rip_width_mm: oldTrackGap, rip_width: oldFencePercent, ...pose } = saved;
  // The old track gap included the 2 mm kerf. The older percentage covered 173 mm of travel.
  const savedFenceMm = finished_strip_mm ?? (oldTrackGap === undefined ? undefined : oldTrackGap - 2)
    ?? (oldFencePercent === undefined ? undefined : oldFencePercent * 173 / 100);
  const transforms = createMotionTransforms();
  const controls = new Map<string, { input: HTMLInputElement; output: HTMLOutputElement }>();
  const viewport = createModelViewport(container, {
    cameraKey: `${storage}.camera`, measurement: 'mesh',
    cancelTools() { drag.cancel(); }, cancelDrag() { drag.cancel(); },
    beforeReplace() { drag.cancel(); }, toolChanged() { drag.toolChanged(); },
  });
  function sliderRange(motion: JigMotion): [number, number] {
    if (!motion.depthRange) return [0, motion.tracks[0].travel!];
    const lift = ['saw_lift', 'sled_lift'].reduce((mm, name) =>
      mm + pose[name] / 100 * motions[name].tracks[0].travel!, 0);
    const [min, max] = motion.depthRange;
    return [min - lift, max - lift];
  }

  function move(patch: Record<string, number>) {
    Object.assign(pose, patch);
    transforms.apply(viewport.viewer, motions, pose);
    for (const [name, { input, output }] of controls) {
      const motion = motions[name];
      const [min, max] = sliderRange(motion);
      input.min = min.toFixed(1);
      input.max = max.toFixed(1);
      input.value = (min + pose[name] / 100 * (max - min)).toFixed(1);
      const unit = !motion.depthRange && motion.tracks[0].kind === 'rotation' ? '°' : ' mm';
      output.value = input.ariaValueText = input.valueAsNumber.toFixed(motion.depthRange || name === 'rip_width' ? 1 : 0) + unit;
    }
    viewport.viewer?.idPicker?.setDirty();
    viewport.viewer?.update(true, true);
    const positions = { ...pose };
    const fence = controls.get('rip_width');
    if (fence) {
      delete positions.rip_width;
      positions.finished_strip_mm = fence.input.valueAsNumber;
    }
    localStorage.setItem(positionKey, JSON.stringify(positions));
    return pose;
  }
  const drag = createViewerDrag(container, {
    viewer: () => viewport.viewer, painting: () => false, motions: () => motions, pose: () => pose,
    pick: viewport.pieces.pickPoint, preview: move, save() {},
    snapshot: () => ({ positions: { ...pose } }), restore: snapshot => { move(snapshot.positions); },
  });
  viewport.pieces.setCommands(() => [...viewport.human.commands(), ...drag.commands()]);

  function mountMotions(next: Record<string, JigMotion>) {
    const slideMm = controls.get('slide')?.input.valueAsNumber;
    motions = next;
    const shoeHeight = panel.querySelector('[data-shoe-height]');
    if (shoeHeight) shoeHeight.textContent = String(-motions.plunge.depthRange![0]);
    transforms.capture(viewport.viewer, motions);
    const host = panel.querySelector('.jig-motions')!;
    host.replaceChildren();
    controls.clear();
    for (const [name, motion] of Object.entries(motions)) {
      const row = document.createElement('div');
      const input = document.createElement('input');
      input.type = 'range'; input.id = `${jig.prefix}-${name}`; input.step = '0.1';
      const label = document.createElement('label');
      label.textContent = motion.drag!.label;
      const output = mountPositionSlider(row, label, input);
      input.oninput = () => {
        const min = Number(input.min), max = Number(input.max);
        move({ [name]: (input.valueAsNumber - min) / (max - min) * 100 });
      };
      host.append(row);
      controls.set(name, { input, output });
      if (pose[name] === undefined && name === 'rip_width' && savedFenceMm !== undefined) {
        const [min, max] = sliderRange(motion);
        pose[name] = 100 * (Math.max(min, Math.min(max, savedFenceMm)) - min) / (max - min);
      }
      pose[name] ??= motion.position;
    }
    const slide = motions.slide;
    const slideHint = panel.querySelector<HTMLElement>('[data-slide-hint]');
    if (slideHint) slideHint.hidden = !slide;
    if (slide && slideMm !== undefined) pose.slide = Math.min(100, slideMm / slide.tracks[0].travel! * 100);
    move(pose);
    drag.attach();
  }
  setupFieldOfView(panel.querySelector('.camera-controls')!, viewport);
  const visibilityKey = `${storage}.visibility`;
  const rules: Record<string, boolean> = JSON.parse(localStorage.getItem(visibilityKey) ?? '{}');
  const rows = new Map<HTMLButtonElement, AssemblyNode>();

  function refreshParts() {
    const viewer = viewport.viewer!;
    applyModelVisibility(viewer, rules);
    const hidden = Object.keys(rules).filter(path => !rules[path]);
    for (const [eye, node] of rows) {
      eye.disabled = hidden.some(path => node.id.startsWith(path + '/'));
      updateVisibilityButton(eye, node.name, modelVisibility(viewer, [node.id]));
    }
    viewer.update(true, true);
  }

  function partRow(node: AssemblyNode): HTMLLIElement {
    const row = document.createElement('li');
    const eye = createVisibilityButton(node.name, () => {
      rules[node.id] = modelVisibility(viewport.viewer, [node.id]) !== 'shown';
      for (const path of Object.keys(rules)) if (path.startsWith(node.id + '/')) delete rules[path];
      localStorage.setItem(visibilityKey, JSON.stringify(rules));
      refreshParts();
    });
    eye.id = `${jig.prefix}-part-${rows.size}`;
    rows.set(eye, node);
    row.append(eye);
    if (node.parts?.length) {
      const details = document.createElement('details');
      const summary = document.createElement('summary'); summary.textContent = node.name;
      const list = document.createElement('ul'); list.append(...node.parts.map(partRow));
      details.append(summary, list); row.append(details);
    } else {
      const label = document.createElement('label'); label.htmlFor = eye.id;
      label.textContent = node.name; row.append(label);
    }
    return row;
  }

  const lengths = panel.querySelector<HTMLElement>('.track-length');
  const lengthKey = `${storage}.length`;
  const savedLength = localStorage.getItem(lengthKey);
  for (const radio of lengths?.querySelectorAll<HTMLInputElement>('input') ?? []) {
    if (radio.value === savedLength) radio.checked = true;
  }
  let connection: ReturnType<typeof viewport.connect> | undefined;
  let request: AbortController | undefined;
  let loaded = '';
  let session: string | undefined;
  let loadedSession: string | undefined;
  async function show() {
    if (!isStaticSite && session === undefined) return;
    const slug = lengths?.querySelector<HTMLInputElement>('input:checked')?.value ?? jig.slug;
    request?.abort();
    if (slug === loaded && session === loadedSession) { status.textContent = ''; return; }
    request = new AbortController();
    const { signal } = request;
    status.textContent = `Loading ${jig.title}…`;
    try {
      const source = isStaticSite ? `${slug}.json` : `api/v1/jigs/${slug}`;
      const response = await fetch(assetUrl(source), { signal });
      if (!response.ok) throw new Error(`Could not load ${jig.title} (HTTP ${response.status}).`);
      const frames = await response.json();
      if (signal.aborted) return;
      connection ??= viewport.connect().catch(error => { connection = undefined; throw error; });
      const display = await connection;
      if (signal.aborted) return;
      for (const frame of frames) {
        if (frame.type === 'campervan_motion') {
          const width = panel.querySelector('[data-laminate-width]');
          if (width) width.textContent = `${frame.trackWidth} mm`;
          mountMotions(frame.motions);
          continue;
        }
        display(frame);
        if (frame.type === 'data') {
          rows.clear();
          const root: AssemblyNode = frame.data.shapes;
          panel.querySelector('.jig-parts')!.replaceChildren(...(root.parts ?? [root]).map(partRow));
          refreshParts();
        }
      }
      for (const note of panel.querySelectorAll<HTMLElement>('[data-stock]')) note.hidden = note.dataset.stock !== slug;
      loaded = slug;
      loadedSession = session;
      if (lengths) localStorage.setItem(lengthKey, slug);
      status.textContent = '';
    } catch (error) {
      if (signal.aborted) return;
      const previous = lengths?.querySelector<HTMLInputElement>(`input[value="${loaded}"]`);
      if (previous) previous.checked = true;
      status.textContent = error instanceof Error ? error.message : String(error);
    }
  }

  lengths?.addEventListener('change', () => { void show(); });
  onTab(tab => {
    if (tab !== jig.tab) { request?.abort(); drag.cancel(); viewport.deactivate(); }
    else void show();
  });
  return {
    setSession(id: string) {
      if (isStaticSite || session === id) return;
      session = id;
      if (!panel.hidden) void show();
    },
  };
}
