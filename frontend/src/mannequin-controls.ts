import {
  lyingPose, secondLyingPose, seatedPose, restoreMannequinPose, type MannequinPose, type MannequinSettings,
} from './mannequin';
import { createVisibilityButton, updateVisibilityButton } from './visibility';
import { cadViewKey, isStaticSite } from './site-runtime';

/** Live pose controls, independent of CAD regeneration. */
function setupPoseControls(
  container: HTMLDetailsElement,
  defaults: MannequinPose,
  change: (pose: MannequinPose) => void,
) {
  const storageKey = `campervan.mannequin.${defaults.mode}`;
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
  const pose = restoreMannequinPose(defaults, saved);
  const inputs = new Map<keyof MannequinPose, HTMLInputElement>();
  const outputs = new Map<keyof MannequinPose, HTMLOutputElement>();
  container.open = localStorage.getItem(`${storageKey}.collapsed`) !== 'true';
  container.addEventListener('toggle', () => localStorage.setItem(`${storageKey}.collapsed`, String(!container.open)));
  const summary = document.createElement('summary');
  const title = defaults.mode === 'seated' ? 'Seated mannequin' : defaults.mode === 'lying' ? 'Lying mannequin' : 'Second lying mannequin';
  summary.textContent = title;
  const eye = createVisibilityButton(title, () => { pose.visible = !pose.visible; update(); });
  summary.append(eye);
  container.append(summary);
  const unit = (name: keyof MannequinPose) => ['x', 'y', 'z', 'compression'].includes(name)
    || (defaults.mode !== 'seated' && ['shoulder', 'elbow'].includes(name)) ? 'mm' : '°';
  function update() {
    updateVisibilityButton(eye, title, pose.visible ? 'shown' : 'hidden');
    for (const [name, input] of inputs) {
      input.value = String(pose[name]);
      const output = outputs.get(name);
      if (output) output.value = `${Math.round(Number(pose[name]))}${unit(name)}`;
    }
    hint.textContent = pose.mode !== 'seated' ? 'Shown automatically at full bed extension. Position offsets are relative to its pillow.'
      : 'Position at hip joint · mm. Feet stay on the floor; leg angles and hip height are linked.';
    inputs.get('compression')!.closest('.parameter-row')!.querySelector('label')!.textContent =
      pose.mode !== 'seated' ? 'Pillow compression' : 'Foam compression';
    inputs.get('compression')!.max = pose.mode !== 'seated' ? '130' : '50';
    localStorage.setItem(storageKey, JSON.stringify({ ...pose, poseVersion: 2 }));
    change(pose);
  }
  const presets = document.createElement('div');
  presets.className = 'mannequin-presets';
  for (const [label, angles] of Object.entries({
    'Reset posture': defaults,
  })) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => { Object.assign(pose, angles, { visible: pose.visible }); update(); });
    presets.append(button);
  }
  container.append(presets);
  const hint = document.createElement('p');
  hint.className = 'dimension-hint';
  hint.textContent = 'Position at hip joint · mm. Feet stay on the floor; leg angles and hip height are linked.';
  container.append(hint);
  const status = document.createElement('p');
  status.id = `mannequin-${defaults.mode}-status`;
  status.className = 'dimension-hint';
  status.setAttribute('role', 'status');
  container.append(status);
  const controls: [Exclude<keyof MannequinPose, 'visible' | 'autoLegs' | 'fitSeat' | 'mode'>, string, number, number, boolean][] = [
    ['x', 'Across (X)', 0, 1500, true],
    ['y', 'Along (Y)', 0, 2500, true],
    ['z', 'Hip height (Z)', 120, 900, true],
    ['facing', 'Facing', 0, 360, true],
    ['compression', 'Foam compression', 0, 50, true],
    ['lean', 'Back recline', -90, 150, true],
    ['curvature', 'Back curvature', 0, 90, true],
    ['headTilt', 'Head tilt down', 0, 60, true],
    ['hip', 'Hip bend', 0, 120, true],
    ['knee', 'Knee bend', 0, 140, true],
    ['shoulder', 'Arms forward', -30, 150, true],
    ['elbow', 'Elbows bent', 0, 140, true],
  ];
  if (defaults.mode !== 'seated') {
    controls.splice(0, controls.length,
      ['x', 'Across offset', -500, 500, true], ['y', 'Along offset', -500, 500, true],
      ['z', 'Height offset', -100, 300, true], ['facing', 'Body rotation', -90, 90, true],
      ['compression', 'Pillow compression', 0, 130, true], ['lean', 'Back lift', -20, 40, true],
      ['curvature', 'Back curvature', 0, 60, true], ['headTilt', 'Head tilt adjustment', -30, 30, true],
      ['hip', 'Hip bend', -15, 60, true], ['knee', 'Knee bend', 0, 90, true],
      ['shoulder', 'Hands along belly', -100, 100, true], ['elbow', 'Hand height offset', -150, 150, true]);
  }
  for (const [name, labelText, min, max, slider] of controls) {
    const row = document.createElement('div');
    row.className = slider ? 'parameter-row position-row' : 'parameter-row';
    const label = document.createElement('label');
    label.textContent = labelText;
    label.htmlFor = `mannequin-${defaults.mode}-${name}`;
    const input = document.createElement('input');
    input.id = label.htmlFor;
    input.type = slider ? 'range' : 'number';
    input.min = String(min);
    input.max = String(max);
    input.step = slider ? '1' : '5';
    row.append(label);
    if (slider) {
      const output = document.createElement('output');
      output.htmlFor = input.id;
      outputs.set(name, output);
      row.append(output);
    }
    row.append(input);
    inputs.set(name, input);
    input.addEventListener('input', () => {
      if (!Number.isFinite(input.valueAsNumber)) return;
      const previous = pose[name];
      pose[name] = Math.max(min, Math.min(Number(input.max), input.valueAsNumber));
      if (['x', 'y', 'z', 'facing', 'hip', 'knee'].includes(name)) pose.fitSeat = false;
      if (name === 'hip' || name === 'knee') pose.autoLegs = false;
      if (name === 'z') pose.autoLegs = true;
      if (name === 'compression' && pose.mode === 'seated') {
        pose.z += previous - pose.compression;
        pose.autoLegs = true;
        pose.fitSeat = false;
      }
      update();
    });
    container.append(row);
  }
  update();
  return {
    restore(saved: MannequinSettings['poses'][MannequinPose['mode']]) {
      Object.assign(pose, restoreMannequinPose(defaults, saved));
      update();
    },
    fitted(values: Pick<MannequinPose, 'x' | 'y' | 'z' | 'facing' | 'hip' | 'knee'>) {
      if (pose.mode !== 'seated') return false;
      const changed = pose.fitSeat || Object.entries(values).some(([key, value]) => pose[key as keyof MannequinPose] !== value);
      Object.assign(pose, values);
      pose.fitSeat = false;
      for (const name of ['x', 'y', 'z', 'facing', 'hip', 'knee'] as const) {
        inputs.get(name)!.value = String(pose[name]);
        outputs.get(name)!.value = `${Math.round(pose[name])}${['x', 'y', 'z'].includes(name) ? 'mm' : '°'}`;
      }
      localStorage.setItem(storageKey, JSON.stringify({ ...pose, poseVersion: 2 }));
      return changed;
    },
  };
}

/** Keep pose choices when the mannequin or the bed is hidden. */
export function setupMannequinControls(
  container: HTMLDetailsElement, change: (pose: MannequinPose) => void,
  save: (settings: MannequinSettings) => void,
) {
  let loaded = false, restoring = false;
  let publishedSource: string | null = null;
  const snapshotKey = cadViewKey('mannequin.snapshot');
  const summary = document.createElement('summary');
  summary.textContent = 'Mannequin';
  container.append(summary);
  const collapsedKey = 'campervan.parameter-group.["Mannequin"].collapsed';
  container.open = localStorage.getItem(collapsedKey) !== 'true';
  container.addEventListener('toggle', () => localStorage.setItem(collapsedKey, String(!container.open)));
  const saved = JSON.parse(localStorage.getItem('campervan.mannequin.seated') ?? '{}');
  let visible = localStorage.getItem('campervan.mannequin.visible') === null
    ? saved.visible !== false : localStorage.getItem('campervan.mannequin.visible') !== 'false';
  const poses = new Map<string, MannequinPose>();
  let bedVisible = true;
  function displayPose(pose: MannequinPose) {
    change({ ...pose, visible: bedVisible && visible && pose.visible });
  }
  const eye = createVisibilityButton('Mannequin', () => {
    visible = !visible;
    updateVisibilityButton(eye, 'Mannequin', visible ? 'shown' : 'hidden');
    localStorage.setItem('campervan.mannequin.visible', String(visible));
    for (const pose of poses.values()) displayPose(pose);
    persist();
  });
  updateVisibilityButton(eye, 'Mannequin', visible ? 'shown' : 'hidden');
  function configuration(): MannequinSettings {
    return { version: 1, visible, poses: Object.fromEntries([...poses].map(([mode, pose]) =>
      [mode, { ...pose, poseVersion: 2 }])) as MannequinSettings['poses'] };
  }
  function persist() {
    if (!loaded || restoring) return;
    const settings = configuration();
    if (isStaticSite) {
      localStorage.setItem(snapshotKey, JSON.stringify({ source: publishedSource, settings }));
    } else save(settings);
  }
  const groups = [seatedPose, lyingPose, secondLyingPose].map(defaults => {
    const group = document.createElement('details');
    group.className = 'parameter-group';
    container.append(group);
    return setupPoseControls(group, defaults, pose => {
      poses.set(pose.mode, pose);
      displayPose(pose);
      persist();
    });
  });
  return {
    eye,
    setBedVisible(enabled: boolean) {
      if (bedVisible === enabled) return;
      bedVisible = enabled;
      for (const pose of poses.values()) displayPose(pose);
    },
    restore(settings: MannequinSettings | null) {
      restoring = true;
      let selected = settings;
      if (isStaticSite) {
        publishedSource = JSON.stringify(settings);
        const saved = JSON.parse(localStorage.getItem(snapshotKey) ?? 'null');
        if (saved?.source === publishedSource) selected = saved.settings;
      }
      if (selected) {
        visible = selected.visible;
        updateVisibilityButton(eye, 'Mannequin', visible ? 'shown' : 'hidden');
        for (const [index, mode] of ['seated', 'lying', 'lying-second'].entries()) {
          groups[index].restore(selected.poses[mode as MannequinPose['mode']]);
        }
        localStorage.setItem('campervan.mannequin.visible', String(visible));
      }
      restoring = false;
      loaded = true;
      // Bring a pre-project browser configuration into the saved project once.
      if (!settings && !isStaticSite) persist();
    },
    fitted(values: Pick<MannequinPose, 'x' | 'y' | 'z' | 'facing' | 'hip' | 'knee'>) {
      if (groups[0].fitted(values)) persist();
    },
  };
}
