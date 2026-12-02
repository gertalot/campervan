import { mountPositionSlider } from './position-slider';
import * as api from './api';
import { createController } from './controller';
import { setupFieldOfView } from './viewer-camera';
import { setupSidebarResize, setupSidebarToggle } from './sidebar';
import { setupVisibility, createVisibilityButton, updateVisibilityButton } from './visibility';
import { createCadViewer } from './viewer';
import { setupMannequinControls } from './mannequin-controls';
import { setupMaterials } from './materials';
import { PlanningClient } from './planning-api';
import { setupJigPages } from './jig-page';
import { setupTabs, showTab, onTab } from './tabs';
import { setupCutting } from './cutting';
import { cabinetGrainFrames } from './cut-grain';
import { setupFabric } from './fabric';
import { defaultFloorPattern, measuredStripeWidth, type FloorPatternSettings } from './floor-pattern';
import { setupFloorDrawing } from './floor-drawing';
import { setupInspiration } from './inspiration';
import { setupAprilTags } from './apriltags';
import { setupCadScanReference } from './cad-scan-reference';
import { cadViewKey, isStaticSite, readSnapshotPart } from './site-runtime';
import './style.css';

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element: ${id}`);
  return found as T;
}
const form = element<HTMLFormElement>('parameters');
const fields = element('fields');
const liveControls = element('live-controls');
const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>();
const tableGroups: Record<number, string> = { 0: 'Bench mount', 2: 'Stowed' };
const tableEyes = new Map<number, HTMLButtonElement>();
function refreshTableEyes() {
  const selected = Number(inputs.get('table_mount')?.value ?? 0);
  for (const [index, button] of tableEyes) {
    button.disabled = !(inputs.get('table_included') as HTMLInputElement | undefined)?.checked;
    updateVisibilityButton(button, tableGroups[index], selected === index ? 'shown' : 'hidden');
  }
}
const status = element('status');
const error = element('error');
if (isStaticSite) {
  form.querySelector<HTMLElement>('.actions')!.hidden = true;
  const badge = document.createElement('span');
  badge.className = 'snapshot-label';
  badge.textContent = 'Read-only snapshot';
  badge.title = 'Explore the model, materials and saved layouts. Edit the project in the local application.';
  status.before(badge);
  void readSnapshotPart<string>('exported_at').then(date => {
    badge.textContent = `Snapshot · ${new Date(date).toLocaleDateString()}`;
  }).catch(message => { error.textContent = String(message); error.hidden = false; });
}
const viewer = createCadViewer(element('viewer'), () => visibility.restore(), message => {
  error.textContent = message;
  error.hidden = false;
}, message => {
  for (const mode of ['seated', 'lying', 'lying-second']) element(`mannequin-${mode}-status`).textContent = message;
}, pose => mannequinControls.fitted(pose));
setupFieldOfView(element('camera-controls'), viewer);
let scanComparison: ReturnType<typeof setupCadScanReference> | undefined;
let scanCentreline: number | undefined;
const seeInside = element<HTMLInputElement>('see-inside');
seeInside.checked = localStorage.getItem(cadViewKey('see-inside')) !== 'false';
viewer.setSeeInside(seeInside.checked);
seeInside.addEventListener('change', () => {
  localStorage.setItem(cadViewKey('see-inside'), String(seeInside.checked));
  viewer.setSeeInside(seeInside.checked);
});
const seatedMannequin = element<HTMLDetailsElement>('mannequin');
let mannequinSaveTimer: number;
let mannequinSave = Promise.resolve();
const mannequinControls = setupMannequinControls(
  seatedMannequin, pose => viewer.setMannequinPose(pose),
  settings => {
    window.clearTimeout(mannequinSaveTimer);
    mannequinSaveTimer = window.setTimeout(() => {
      mannequinSave = mannequinSave.then(() => api.saveMannequins(settings)).then(() => {}, reason => {
        error.textContent = `Could not save mannequin settings: ${String(reason)}`;
        error.hidden = false;
      });
    }, 300);
  },
);
const visibility = setupVisibility(element('visibility'), viewer, mannequinControls);
let dirty = false;
const planning = new PlanningClient();
const jigPages = setupJigPages(document.querySelector<HTMLTemplateElement>('#jig-page')!);
setupTabs();
setupFabric(element('fabric-panel'));
setupInspiration(element('inspiration-panel'));
setupAprilTags(element('apriltags-panel'));
if (!isStaticSite) {
  const { setupPlanner } = await import('./planner');
  setupPlanner(element('plan-panel'), planning);
}
const materials = setupMaterials(planning);
const floorDrawing = setupFloorDrawing(element('floor-pattern-panel'));
const floorSettings = { ...defaultFloorPattern };
const cadFloorControls = [element('cad-floor-rotation'), element('cad-floor-stripeWidth'), element('cad-floor-angle')];
function mountFloorControl(key: keyof FloorPatternSettings, title: string, min: number, max: number,
                          unit: string, spokenUnit: string, step = 1) {
  const storageKey = cadViewKey(`floor-pattern-${key}`);
  const stored = localStorage.getItem(storageKey);
  const value = Number(stored);
  if (stored !== null && Number.isInteger(value * (1 / step)) && value >= min && value <= max) floorSettings[key] = value;
  const controls = ['cad', 'drawing'].map(prefix => {
    const row = element(`${prefix}-floor-${key}`);
    const label = document.createElement('label');
    label.textContent = title;
    const input = document.createElement('input');
    input.id = `${row.id}-input`;
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    const output = mountPositionSlider(row, label, input);
    input.oninput = () => {
      floorSettings[key] = input.valueAsNumber;
      localStorage.setItem(storageKey, input.value);
      syncControls();
      applyFloorPattern();
    };
    return { input, output };
  });
  function syncControls() {
    for (const { input, output } of controls) {
      input.value = String(floorSettings[key]);
      output.value = input.value + unit;
      input.setAttribute('aria-valuetext', `${input.value} ${spokenUnit}`);
    }
  }
  syncControls();
}
function applyFloorPattern() {
  viewer.setFloorPattern(floorSettings);
  floorDrawing.setPattern(floorSettings);
}
mountFloorControl('rotation', 'Floor pattern rotation', 0, 360, '°', 'degrees clockwise');
mountFloorControl('angle', 'Chevron tip angle', 45, 135, '°', 'degrees', 0.5);
if (localStorage.getItem(cadViewKey('floor-pattern-stripeWidth')) === null) {
  // Older layouts stored the stripe spacing along the pattern axis.
  const oldSpacing = Number(localStorage.getItem(cadViewKey('floor-pattern-stripe')));
  if (Number.isInteger(oldSpacing) && oldSpacing >= 20 && oldSpacing <= 200) {
    const width = measuredStripeWidth(oldSpacing, floorSettings.angle);
    localStorage.setItem(cadViewKey('floor-pattern-stripeWidth'), String(width));
  }
}
mountFloorControl('stripeWidth', 'Stripe width', 5, 200, ' mm', 'millimetres', 0.1);
applyFloorPattern();
const cutting = setupCutting(element('cuts-panel'), path => {
  showTab('cad');
  if (path.startsWith('Laptop table / ')) {
    void controller.savePosition('table_mount', 0);
  }
  if (!viewer.focusPiece(path)) {
    error.textContent = 'This piece is not in the displayed CAD model yet.'; error.hidden = false;
  }
}, floorDrawing.setGroups, data => viewer.setCutGrain(cabinetGrainFrames(data)));
viewer.setPieceLink({ has: cutting.hasPart, show: path => { void cutting.showPart(path); } });
const cabinetSideControl = element('cabinet-side-control');
const cabinetSideInputs = [...cabinetSideControl.querySelectorAll<HTMLInputElement>('input[name="cabinet-side"]')];
function setCabinetSide(side: string) {
  const right = side === 'right';
  for (const input of cabinetSideInputs) input.checked = input.value === (right ? 'right' : 'left');
  localStorage.setItem(cadViewKey('cabinet-side'), right ? 'right' : 'left');
  viewer.setMirrored(right);
  cutting.setMirrored(right);
}
for (const input of cabinetSideInputs) input.addEventListener('change', () => {
  if (input.checked) setCabinetSide(input.value);
});
setCabinetSide(localStorage.getItem(cadViewKey('cabinet-side'))
  ?? (localStorage.getItem(cadViewKey('mirror-layout')) === 'false' ? 'left' : 'right'));
localStorage.removeItem(cadViewKey('mirror-layout'));
if (!isStaticSite) void planning.read();
setupSidebarResize(document.querySelectorAll<HTMLElement>('.sidebar-resizer'));
setupSidebarToggle(element<HTMLButtonElement>('sidebar-toggle'));

const controller = createController(api, {
  setMannequins: settings => mannequinControls.restore(settings),
  setMetadata(metadata) {
    visibility.resetGroups();
    fields.replaceChildren();
    liveControls.replaceChildren(cabinetSideControl);
    inputs.clear();
    tableEyes.clear();
    const buildFields = element('build-component-fields');
    buildFields.replaceChildren();
    const groups = new Map<string, HTMLDetailsElement>();
    function groupFor(groupPath: string[], parent: HTMLElement, cadVisibility = true): HTMLElement {
      for (let depth = 0; depth < groupPath.length; depth++) {
        const title = groupPath[depth];
        const path = JSON.stringify(groupPath.slice(0, depth + 1));
        let group = groups.get(path);
        if (!group) {
          group = document.createElement('details');
          group.dataset.group = path;
          const storageKey = `campervan.parameter-group.${path}.collapsed`;
          const oldTitles: Record<string, string> = {
            'Vehicle references': 'Vehicle', 'Fixed frame': 'Plywood',
            'Internal drawer-support frame': 'Drawer support', 'Sliding assembly': 'Bed', 'Angle brackets': 'Bed brackets',
          };
          const previousKey = `campervan.parameter-group.${oldTitles[title] ?? title}.collapsed`;
          group.open = (localStorage.getItem(storageKey) ?? localStorage.getItem(previousKey)) !== 'true';
          group.addEventListener('toggle', event => {
            localStorage.setItem(storageKey, String(!(event.currentTarget as HTMLDetailsElement).open));
          });
          const heading = document.createElement('summary');
          heading.textContent = title;
          const tableIndex = groupPath[0] === 'Laptop table' && depth === 1
            ? Number(Object.entries(tableGroups).find(([, name]) => name === title)?.[0] ?? -1) : -1;
          if (tableIndex >= 0) {
            const eye = createVisibilityButton(title, () => {
              const current = Number(inputs.get('table_mount')?.value ?? 0);
              void controller.savePosition('table_mount', current === tableIndex ? (tableIndex === 0 ? 2 : 0) : tableIndex);
            });
            tableEyes.set(tableIndex, eye);
            heading.append(eye);
          } else if (cadVisibility && !(groupPath[0] === 'Cabinet' && groupPath[1] === 'Doors' && depth >= 2)) {
            visibility.addGroup(heading, `/Campervan/${groupPath.slice(0, depth + 1).join('/')}`, title);
          }
          group.append(heading);
          parent.append(group);
          groups.set(path, group);
        }
        parent = group;
      }
      return parent;
    }
    for (const [name, field] of Object.entries(metadata)) {
      if (field.control === 'build') {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox'; input.id = name; input.name = name;
        input.disabled = isStaticSite;
        input.addEventListener('change', () => { void saveBuildOptions(); });
        label.title = field.description ?? '';
        label.append(input, ` ${field.title}`);
        buildFields.append(label);
        inputs.set(name, input);
        continue;
      }
      const topLevelControl = field.control === 'position'
        && (name === 'table_fold_open_percent' || !['Stored gear', 'Laptop table', 'Cabinet'].includes(field.group[0]));
      const parent = groupFor(topLevelControl ? [] : field.group, topLevelControl ? liveControls : fields);
      const row = document.createElement('div');
      row.className = 'parameter-row';
      const label = document.createElement('label');
      label.htmlFor = name;
      label.textContent = field.title;
      const input = field.options ? document.createElement('select') : document.createElement('input');
      input.id = name;
      input.name = name;
      if (input instanceof HTMLInputElement) {
        input.type = field.control === 'position' ? 'range' : 'number';
        input.step = field.control === 'position' ? (field.unit === '%' ? '0.1' : '1') : 'any';
        input.autocomplete = 'off';
        input.placeholder = String(field.default);
      } else {
        for (const option of field.options!) input.add(new Option(option.label, String(option.value)));
        row.classList.add('choice-row');
      }
      if (field.material && input instanceof HTMLInputElement) {
        input.readOnly = true;
        input.addEventListener('click', () => materials.show(field.material));
        label.title = isStaticSite ? 'View stock details in Bill of materials' : 'Edit stock dimensions in Bill of materials';
        const link = document.createElement('button');
        link.type = 'button'; link.className = 'material-link'; link.textContent = field.title;
        link.addEventListener('click', () => materials.show(field.material));
        label.replaceChildren(link);
      }
      const bounds: string[] = [];
      if (field.exclusiveMinimum !== undefined) bounds.push(`greater than ${field.exclusiveMinimum}`);
      else if (field.minimum !== undefined) bounds.push(`at least ${field.minimum}`);
      if (field.exclusiveMaximum !== undefined) bounds.push(`less than ${field.exclusiveMaximum}`);
      else if (field.maximum !== undefined) bounds.push(`at most ${field.maximum}`);
      const minimum = field.minimum ?? field.exclusiveMinimum;
      const maximum = field.maximum ?? field.exclusiveMaximum;
      if (input instanceof HTMLInputElement) {
        if (minimum !== undefined) input.min = String(minimum);
        if (maximum !== undefined) input.max = String(maximum);
      }
      const tooltip = [field.description, `Default: ${field.default} ${field.unit}.`,
        bounds.length ? `${bounds.join(', ')} ${field.unit}.` : ''].filter(Boolean).join(' ');
      label.title = `${field.title}. ${tooltip}`;
      input.title = label.title;
      if (field.control === 'position') {
        input.dataset.livePosition = 'true';
        if (input instanceof HTMLSelectElement) {
          row.classList.add('choice-row');
          row.append(label, input);
        } else {
          mountPositionSlider(row, label, input);
        }
        input.addEventListener('input', () => viewer.previewPositions({ [name]: Number(input.value) }));
        input.addEventListener('change', () => { void viewer.savePositions(); });
      } else {
        if (isStaticSite) {
          if (input instanceof HTMLInputElement) input.readOnly = true;
          else input.disabled = true;
        }
        const hint = document.createElement('small');
        hint.id = `${name}-constraint`;
        hint.className = 'parameter-constraint';
        hint.hidden = true;
        input.setAttribute('aria-describedby', hint.id);
        row.append(label, input, hint);
      }
      parent.append(row);
      inputs.set(name, input);
    }
    liveControls.append(...cadFloorControls);
    const stored = groupFor(['Laptop table', 'Stowed'], fields);
    const hint = document.createElement('p');
    hint.id = 'table-stowed-summary';
    hint.className = 'dimension-hint';
    stored.append(hint);
    // Reattach the same live controls after metadata refreshes, preserving pose and listeners.
    fields.append(seatedMannequin);
  },
  setConstraints(metadata, errors, adjustments, parameters) {
    for (const [name, input] of inputs) {
      if (!(input instanceof HTMLInputElement) || metadata[name].control) continue;
      const field = metadata[name];
      const minimum = field.minimum ?? field.exclusiveMinimum;
      const maximum = field.maximum ?? field.exclusiveMaximum;
      input.min = minimum === undefined ? '' : String(minimum);
      input.max = maximum === undefined ? '' : String(maximum);
      if (field.reason) {
        input.title = `${field.title}. ${field.reason}`;
        if (input.labels?.[0]) input.labels[0].title = input.title;
      }
      input.setCustomValidity(errors[name] ?? '');
      input.setAttribute('aria-invalid', String(Boolean(errors[name])));
      if (adjustments[name]) input.value = String(parameters[name]);
      const hint = element(`${name}-constraint`);
      hint.textContent = errors[name] ?? adjustments[name] ?? field.reason ?? '';
      hint.hidden = !hint.textContent;
      hint.classList.toggle('invalid', Boolean(errors[name]));
    }
    form.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled = Object.keys(errors).length > 0;
  },
  setParameters(parameters, reset) {
    viewer.setLayoutWidth(parameters.cargo_width_mm);
    scanCentreline = parameters.cargo_width_mm / 2;
    scanComparison?.setCentreline?.(scanCentreline);
    const stack = 2 * parameters.table_ply_thickness_mm;
    element('table-stowed-summary').textContent = `Folded top with upright and arm stored underneath. `
      + `Approx. ${stack + 77}mm thick including the ${stack}mm timber stack. `
      + 'Preview location is adjustable; final storage location and actual handle clearance remain unconfirmed.';
    for (const [name, input] of inputs) {
      if (dirty && !reset && !(input instanceof HTMLInputElement && input.readOnly)) continue;
      input.value = String(parameters[name]);
      if (input instanceof HTMLInputElement && input.type === 'checkbox') {
        input.checked = parameters[name] === 1;
      }
      const output = document.getElementById(`${name}-value`);
      if (output) output.textContent = input.value;
    }
    refreshBuildVisibility();
    if (reset) dirty = false;
  },
  setViewerUrl(url) {
    scanComparison ??= setupCadScanReference(element('scan-reference'), viewer);
    if (scanCentreline !== undefined) scanComparison.setCentreline?.(scanCentreline);
    return viewer.connect(url);
  },
  setPosition(name, percent) {
    const input = inputs.get(name);
    if (input) input.value = String(percent);
    if (input instanceof HTMLInputElement && input.type === 'checkbox') {
      input.checked = percent === 1;
    }
    const output = document.getElementById(`${name}-value`);
    if (output) output.textContent = String(percent);
    viewer.setPosition(name, percent);
    if (name === 'table_mount') refreshTableEyes();
  },
  setStatus(model) {
    jigPages.setSession(model.session_id);
    materials.onStatus(model);
    cutting.onStatus(model);
    const previous = model.published_revision !== null && model.published_revision !== model.requested_revision;
    const labels = {
      idle: 'Loading model…',
      regenerating: 'Regenerating…',
      ready: 'Ready',
      failed: 'Model update failed',
    };
    status.textContent = labels[model.state] + (previous ? ' · Previous model' : '');
    status.dataset.state = model.state;
  },
  setError(message) {
    error.textContent = message;
    error.hidden = message === null;
  },
}, {
  setTimeout: (callback, delay) => window.setTimeout(callback, delay),
  clearTimeout: handle => window.clearTimeout(handle as number),
}, window.localStorage);
viewer.setMotionController(controller);
onTab(tab => {
  viewer.setCadActive(tab === 'cad');
  controller.setCadActive(tab === 'cad');
});

const draftValues = () => Object.fromEntries([...inputs].map(([name, input]) => [name,
  input instanceof HTMLInputElement && input.type === 'checkbox'
    ? String(Number(input.checked))
    : input.value]));

function refreshBuildVisibility() {
  visibility.setBuildInclusion({
    table: (inputs.get('table_included') as HTMLInputElement | undefined)?.checked ?? true,
  });
  refreshTableEyes();
}

async function saveBuildOptions() {
  const group = element<HTMLFieldSetElement>('build-components');
  const feedback = element('build-components-status');
  const switches = [...group.querySelectorAll<HTMLInputElement>('input')];
  refreshBuildVisibility();
  group.disabled = true;
  feedback.textContent = 'Saving build choices…';
  try {
    const saved = await api.request<Record<string, number>>('build-options', 'PATCH',
      Object.fromEntries(switches.map(input => [input.name, Number(input.checked)])));
    for (const input of switches) {
      input.value = String(saved[input.name]);
      input.checked = saved[input.name] === 1;
    }
    refreshBuildVisibility();
    materials.invalidate();
    await cutting.refresh();
    feedback.textContent = '';
  } catch (reason) {
    for (const input of switches) input.checked = input.value === '1';
    refreshBuildVisibility();
    feedback.textContent = `Build choices were not saved: ${reason instanceof Error ? reason.message : String(reason)}`;
  } finally {
    group.disabled = false;
  }
}
let previewTimer: number;
form.addEventListener('input', event => {
  if (isStaticSite) return;
  const target = event.target as HTMLElement;
  if (target.dataset.livePosition === 'true') return;
  dirty = true;
  window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => { void controller.preview(draftValues()); }, 180);
});
form.addEventListener('submit', event => {
  event.preventDefault();
  if (isStaticSite) return;
  window.clearTimeout(previewTimer);
  void controller.apply(draftValues());
});
element('regenerate').addEventListener('click', () => { void controller.regenerate(); });
window.addEventListener('pagehide', () => controller.stop());
window.addEventListener('pageshow', event => { if (event.persisted) void controller.start(); });
void controller.start();
