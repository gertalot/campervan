/// <reference types="vite/client" />
/** Our host for the installed OCP renderer. No second viewer or playback timeline. */
import { createModelViewport, type ModelViewer } from './model-viewport';
import { loadMannequin, seatedPose, lyingPose, secondLyingPose, type MannequinPose } from './mannequin';
import { createDuvet } from './duvet';
import { applyModelVisibility, categories, modelVisibility } from './visibility';
import { createPillows } from './pillows';
import { createCushionFoam } from './cushion-foam';
import { defaultFloorPattern, type FloorPatternSettings } from './floor-pattern';
import { applyFloorFinish } from './floor-finish';
import { createVehicleFade } from './vehicle-fade';
import { paintHitDistance, type ScanDisplay } from './scan-panels';
import { createMotionTransforms, type Motion } from './viewer-motion';
import { createViewerDrag, type DragSnapshot } from './viewer-drag';
import { createViewerPaint } from './viewer-paint';
import { createLayoutMirror } from './layout-mirror';
import { Box3, type Matrix4, type Object3D } from 'three';
import { assetUrl, cadViewKey, isStaticSite } from './site-runtime';

interface MotionController {
  snapshotPositions(): DragSnapshot;
  previewPositions(patch: Record<string, number>): void;
  restorePositions(snapshot: DragSnapshot): void;
  savePositions(patch?: Record<string, number>): Promise<void>;
}
const cutPath = (path: string) => path
  .replace('/Laptop table/Stowed/Facing/Packed tabletop/Offset tabletop/',
    '/Laptop table/Bench mount/Height adjustment/Arm orientation/Swivel arm/Tabletop rotation/Offset tabletop/')
  .replace(/^\/Campervan\//, '').split('/').join(' / ');
const cadPath = (path: string) => '/Campervan/' + path.split(' / ').join('/');

export function createCadViewer(container: HTMLElement, onModel: () => void, onError: (message: string) => void,
  onMannequinStatus: (message: string) => void = () => {},
  onMannequinFit: (pose: Pick<MannequinPose, 'x' | 'y' | 'z' | 'facing' | 'hip' | 'knee'>) => void = () => {}) {
  let viewer: ModelViewer | undefined;
  let excludedComponents: string[] = [];
  let visibilityRules: Record<string, boolean> = {};
  let socket: WebSocket | undefined;
  let cadActive = false;
  let pendingFocus: string | undefined;
  let motions: Record<string, Motion> = {};
  const positions: Record<string, number> = {};
  const transforms = createMotionTransforms();
  const pendingMotions = new Set<string>();
  let mannequinPending = false;
  let motionFrame: number | null = null;
  let motionController: MotionController | undefined;
  const mannequins: Partial<Record<MannequinPose['mode'], Awaited<ReturnType<typeof loadMannequin>>>> = {};
  let mannequinLoading: Promise<void> | undefined;
  const mannequinPoses = { seated: { ...seatedPose }, lying: { ...lyingPose }, 'lying-second': { ...secondLyingPose } };
  let seatCushion: ReturnType<typeof createCushionFoam> | undefined;
  const vehicleFade = createVehicleFade();
  const layoutMirror = createLayoutMirror();
  let floorSettings = defaultFloorPattern;
  let updateFloorFinish: ReturnType<typeof applyFloorFinish>;
  let scanDisplay: ScanDisplay | undefined;
  let scanVehicleOpacity: number | null = null;
  let crossSections: Object3D | undefined;
  const viewport = createModelViewport(container, {
    cameraKey: cadViewKey('camera'),
    defaultCamera: {
      position: [1891.8471674980858, 2253.8438162641723, 1789.753955467878],
      quaternion: [0.17007862714112143, 0.351970501548821, 0.8287448340216192, 0.40046476338342357],
      target: [479.8604928851999, 1133.9695436348475, 50.76322201879717],
      zoom: 4.873521157405326, ortho: false, fov: 81,
    },
    measurement: isStaticSite ? 'off' : 'server',
    resetPaths: ['/Campervan/Vehicle references/Floor outline', '/Campervan/Vehicle references/Roof'],
    created(instance) { viewer = instance; },
    beforeDraw() {
      if (seeInside) vehicleFade.update(viewer!.getCameraQuaternion(),
        viewer!.getOrtho() ? undefined : viewer!.getCameraPosition());
      else vehicleFade.setExteriorOpacity();
    },
    beforeReplace() {
      scanDisplay?.root.removeFromParent();
      crossSections?.removeFromParent();
      drag.cancel();
      paint.detach();
      vehicleFade.clear();
      layoutMirror.clear();
      duvet?.dispose();
      duvet = undefined;
      duvetFitted = false;
      Object.values(mannequins).forEach(model => model.root.removeFromParent());
      seatCushion?.dispose();
      seatCushion = undefined;
    },
    cancelTools() { paint.cancel(); drag.cancel(); },
    cancelDrag() { drag.cancel(); },
    painting: (): boolean => paint.isActive(),
    toolChanged(measuring) { paint.toolChanged(measuring); drag.toolChanged(); },
  });
  const { pieces, human, camera } = viewport;
  const drag = createViewerDrag(container, {
    viewer: () => viewer,
    motions: () => motions,
    pose: () => motionController?.snapshotPositions().positions ?? { ...positions },
    pick: pieces.pickPoint,
    painting: () => paint.isActive(),
    preview: previewPose,
    save: () => { void saveAcceptedPositions(); },
    snapshot: () => motionController?.snapshotPositions() ?? { positions: { ...positions } },
    restore: snapshot => motionController?.restorePositions(snapshot),
  });
  const paint = createViewerPaint(container, {
    pick(event, sample = false) {
      const scan = scanDisplay?.root.visible ? scanDisplay : undefined;
      const cloth = duvet?.mesh;
      if (!scan && !cloth?.visible) {
        if (sample) return pieces.pickPoint(event);
        const path = pieces.pickPath(event);
        return path ? { path } : null;
      }
      const opacity = scan ? scanVehicleOpacity ?? 1 : 1;
      return pieces.pickPoint(event, (ray, cad) => {
        let nearest = cad;
        if (cloth?.visible) {
          const hit = ray.intersectObject(cloth, false)[0];
          if (hit && hit.distance < paintHitDistance(ray, cad, opacity)) {
            nearest = { path: cloth.name, point: hit.point, hit };
          }
        }
        return scan ? scan.pickPaint(ray, nearest, opacity, sample) : nearest;
      });
    },
    modeChanged(active) {
      if (active) { camera.cancelCameraAnimation(); human.cancel(); }
      drag.toolChanged();
      pieces.toolChanged();
    },
    redraw() { if (viewer?.ready) viewer.update(true, false); },
    error: onError,
  });
  pieces.setCommands(() => [...human.commands(), ...drag.commands(), ...paint.commands()]);

  function previewPose(patch: Record<string, number>) {
    motionController?.previewPositions(patch);
    return motionController?.snapshotPositions().positions ?? { ...positions };
  }
  async function saveAcceptedPositions() {
    const pose = motionController?.snapshotPositions().positions;
    const normalised: Record<string, number> = {};
    for (const name of ['table_arm_swivel_deg', 'table_top_rotation_deg']) {
      if (pose && (pose[name] < 0 || pose[name] > 360)) normalised[name] = ((pose[name] % 360) + 360) % 360;
    }
    await motionController?.savePositions(normalised);
  }
  let duvet: ReturnType<typeof createDuvet> | undefined;
  let duvetFitted = false;
  function updateDuvetVisibility() {
    if (!duvet) return;
    const visible = duvetFitted && categories.cushions.every(path =>
      !Object.entries(visibilityRules).some(([root, shown]) => !shown && (path === root || path.startsWith(`${root}/`))));
    if (duvet.mesh.visible && !visible) paint.clearPointer();
    duvet.mesh.visible = visible;
  }

  let pillows = createPillows();
  if (import.meta.hot) import.meta.hot.accept('./pillows', module => {
    if (!module || !viewer?.ready) return;
    pillows = module.createPillows();
    layoutMirror.inOriginalCoordinates(() => {
      pillows.attach(viewer!.rendered.nestedGroup.groups);
      const lid = positions.bed_lid_open_percent ?? motions.bed_lid_open_percent?.position ?? 0;
      const bed = positions.bed_extension_percent ?? motions.bed_extension_percent?.position ?? 0;
      pillows.pose(bed, lid);
      pillows.squash(bed);
    });
    viewer.update(true, true);
  });
  let seeInside = false;

  function updateScanVisibility() {
    const vehicleVisible = visibilityRules['/Campervan/Vehicle references'] !== false;
    if (scanDisplay) scanDisplay.root.visible = vehicleVisible;
    vehicleFade.setComparisonOpacity(scanDisplay && vehicleVisible ? scanVehicleOpacity : null);
  }

  function showMannequin(render = true) {
    if (!viewer?.ready) return;
    layoutMirror.inOriginalCoordinates(() => {
      const lid = positions.bed_lid_open_percent ?? motions.bed_lid_open_percent?.position ?? 0;
      const bed = positions.bed_extension_percent ?? motions.bed_extension_percent?.position ?? 0;
      pillows.pose(bed, lid);
      duvetFitted = false;
      fitMannequin();
      updateDuvetVisibility();
      pillows.squash(bed);
      for (const model of Object.values(mannequins)) layoutMirror.add(model.root);
    });
    if (render) viewer.update(true, false);
  }

  function renderFoam() {
    if (!viewer?.ready) return;
    viewer.idPicker?.setDirty();
    viewer.update(true, false);
  }

  function fitMannequin() {
    if (!viewer?.ready) return;
    const bed = positions.bed_extension_percent ?? motions.bed_extension_percent?.position ?? 0;
    for (const model of Object.values(mannequins)) model.root.visible = false;
    const groups = viewer.rendered.nestedGroup.groups;
    const seat = groups['/Campervan/Long bench/Cushions/Long seat/Foam/Core'];
    const back = groups['/Campervan/Long bench/Cushions/Wall backrest/Foam/Core'];
    const crossSeat = groups['/Campervan/Cross bench/Cushions/Cross seat/Foam/Core'];
    const doorBack = groups['/Campervan/Cross bench/Cushions/Sliding door backrest/Foam/Core'];
    if (!seat || !back || !crossSeat) return;
    seatCushion ??= createCushionFoam(seat, back, crossSeat, doorBack, renderFoam,
      operation => layoutMirror.inOriginalCoordinates(operation));
    if ((positions.bed_lid_open_percent ?? motions.bed_lid_open_percent?.position ?? 0) > 0) {
      seatCushion.deform(null, positions.bed_lid_open_percent ?? motions.bed_lid_open_percent?.position ?? 0);
      pillows.supportHead(null); pillows.supportHead(null, false);
      onMannequinStatus('Close the storage lid to show the seated preview.');
      return;
    }
    pillows.supportHead(null);
    pillows.supportHead(null, false);
    if (bed === 100) {
      seatCushion.deform(null);
      const mattress = seatCushion.mattressBounds();
      const sleepers: Object3D[] = [];
      let pillowEdge = mattress.max.y;
      let feetOutside = false;
      for (const id of ['lying', 'lying-second'] as const) {
        const model = mannequins[id];
        const pose = mannequinPoses[id];
        const first = id === 'lying';
        const path = first ? '/Campervan/Cross bench/Cushions/Front pillow/Pillow'
          : '/Campervan/Long bench/Cushions/Rear pillow/Pillow';
        const pillow = groups[path];
        if (!pillow) continue;
        const bounds = new Box3().setFromObject(pillow);
        pillowEdge = Math.min(pillowEdge, bounds.min.y);
        if (!model || !pose.visible) continue;
        const fitted = model.lie(pose, mattress, bounds);
        model.attach(viewer.rendered.scene);
        sleepers.push(model.root);
        pillows.supportHead(fitted.head, first);
        feetOutside ||= fitted.feet.min.y < mattress.min.y;
      }
      duvetFitted = duvet?.fit(mattress, pillowEdge, sleepers) ?? false;
      onMannequinStatus(feetOutside ? 'Feet extend beyond the mattress.' : '');
      return;
    }
    const mannequin = mannequins.seated;
    if (!mannequin) { seatCushion.deform(null); return; }
    const mannequinPose = mannequinPoses.seated;
    const visible = mannequinPose.visible && bed === 0;
    const floor = groups['/Campervan/Finished floor plywood'];
    if (!floor) return;
    const floorZ = new Box3().setFromObject(floor).max.z;
    const fitted = mannequin.seat({ ...mannequinPose, visible }, seatCushion.bounds(),
      new Box3().setFromObject(back).min.x, floorZ);
    const { x, y, z, facing, hip, knee } = fitted.pose;
    Object.assign(mannequinPose, { x, y, z, facing, hip, knee });
    mannequinPose.fitSeat = false;
    onMannequinFit({ x, y, z, facing, hip, knee });
    mannequin.attach(viewer.rendered.scene);
    seatCushion.deform(visible ? mannequin.root : null);
    const cabinet = groups['/Campervan/Cabinet'];
    const cabinetBounds = cabinet ? new Box3().setFromObject(cabinet) : null;
    onMannequinStatus(bed > 0 ? 'Retract the bed to show the seated preview.'
      : cabinetBounds?.intersectsBox(fitted.feet) ? 'Feet overlap the cabinet: this layout needs more legroom.'
      : fitted.compression < -5 ? 'This leg pose lifts the hips off the seat.'
      : fitted.compression > (seatCushion.bounds().max.z - seatCushion.bounds().min.z) * 0.55
        ? 'This leg pose needs more compression than the cushion allows.' : '');
  }

  function showTables(pose: Record<string, number> = positions) {
    if (!viewer?.ready) return;
    const selected = pose.table_mount ?? motions.table_mount?.position ?? 0;
    for (const [name, value] of [['Bench mount', 0], ['Stowed', 2]] as const) {
      const path = `/Campervan/Laptop table/${name}`;
      const group = viewer.rendered.nestedGroup.groups[path];
      const hidden = Object.entries(visibilityRules).some(([root, visible]) =>
        !visible && (path === root || path.startsWith(`${root}/`)));
      const excluded = excludedComponents.some(root => path === root || path.startsWith(`${root}/`));
      if (group) group.visible = selected === value && !hidden && !excluded;
    }
    viewer.idPicker?.setDirty();
  }

  function scheduleMove(name?: string) {
    if (!viewer?.ready) return; // Latest values are replayed when geometry arrives.
    if (name) pendingMotions.add(name);
    else mannequinPending = true;
    if (motionFrame !== null) return;
    motionFrame = requestAnimationFrame(() => {
      motionFrame = null;
      const changed = new Set(pendingMotions);
      const mannequinChanged = mannequinPending;
      pendingMotions.clear();
      mannequinPending = false;
      move(changed, mannequinChanged);
    });
  }

  function move(changed?: ReadonlySet<string>, mannequinChanged = false) {
    if (!viewer?.ready) return;
    if (!changed) {
      // A new motion payload replays all latest values and replaces queued work.
      if (motionFrame !== null) cancelAnimationFrame(motionFrame);
      motionFrame = null;
      pendingMotions.clear();
      mannequinPending = false;
    }
    transforms.apply(viewer, motions, positions, changed);
    const bedChanged = !changed || changed.has('bed_extension_percent');
    const lidChanged = !changed || changed.has('bed_lid_open_percent');
    const foamChanged = bedChanged || lidChanged || mannequinChanged;
    if (!changed || changed.has('table_mount')) showTables();
    if (foamChanged) showMannequin(false);
    viewer.idPicker?.setDirty();
    viewer.update(true, true);
  }


  return {
    setCutGrain(frames: Map<string, Matrix4>) {
      paint.setGrainFrames(new Map(Array.from(frames, ([path, frame]) => [cadPath(path), frame])));
    },
    async connect(url: string) {
      void paint.load();
      const display = await viewport.connect((command, message) => {
        if (cadActive && socket?.readyState === WebSocket.OPEN) socket.send(`U:${JSON.stringify({ command, text: message })}`);
      });
      function receive(message: any) {
        if (message.type === 'campervan_motion') {
          motions = message.motions;
          transforms.capture(viewer, motions);
          move();
        } else {
          display(message);
          if (message.type === 'data' && viewer?.ready) {
            updateFloorFinish = applyFloorFinish(viewer.rendered.nestedGroup.groups);
            updateFloorFinish?.(floorSettings);
            vehicleFade.attach(viewer.rendered.nestedGroup.groups);
            const picker = viewer.idPicker;
            if (picker) {
              layoutMirror.attachPicker(picker);
              const pick = picker.pickAt.bind(picker);
              let pickingVersion = -1;
              picker.pickAt = (x, y, options) => {
                if (pickingVersion !== vehicleFade.pickingVersion) {
                  picker.setDirty(); pickingVersion = vehicleFade.pickingVersion;
                }
                return vehicleFade.withPicking(() => pick(x, y, options));
              };
            }
            pillows.attach(viewer.rendered.nestedGroup.groups);
            pillows.pose(positions.bed_extension_percent ?? 0);
            const frame = viewer.rendered.nestedGroup.groups['/Campervan/Cabinet/Lower module/Frames'];
            const cabinetBounds = new Box3();
            if (frame) cabinetBounds.setFromObject(frame);
            duvet = createDuvet(cabinetBounds);
            viewer.rendered.scene.add(duvet.mesh);
            layoutMirror.add(duvet.mesh);
            layoutMirror.attach(viewer.rendered.nestedGroup.groups);
            if (scanDisplay) viewer.rendered.scene.add(scanDisplay.root);
            if (crossSections) viewer.rendered.scene.add(crossSections);
            motions = {};
            drag.attach();
            onModel();
            if (pendingFocus) {
              if (!pieces.focus(pendingFocus)) onError('This piece is not in the displayed CAD model yet.');
              pendingFocus = undefined;
            }
            showTables();
            showMannequin();
            paint.attach(viewer.rendered.nestedGroup.groups, message.stockTextures ?? {}, duvet.mesh);
            viewer.update(true, false);
          }
        }
      }
      if (isStaticSite) {
        const response = await fetch(assetUrl('viewer-frames.json'));
        if (!response.ok) throw new Error(`Could not load the exported model (${response.status}).`);
        const messages = await response.json() as unknown[];
        for (const message of messages) receive(message);
        if (!viewer?.ready) throw new Error('The exported model did not load. Run make site again.');
        return;
      }
      const endpoint = import.meta.env.DEV ? new URL('/viewer-socket', window.location.href) : new URL('/', url);
      endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(endpoint);
      socket.onmessage = event => {
        try { receive(JSON.parse(event.data)); }
        catch (error) { onError(error instanceof Error ? error.message : String(error)); }
      };
      await new Promise<void>((resolve, reject) => {
        socket!.onopen = () => { if (cadActive) socket!.send('L:{}'); resolve(); };
        socket!.onerror = () => {
          const error = new Error('CAD viewer connection failed. Check make viewer.');
          onError(error.message);
          reject(error);
        };
      });
      socket.onclose = () => onError('CAD viewer connection closed. Refresh after restarting make viewer.');
    },
    setPosition(name: string, percent: number) {
      if (positions[name] === percent) return;
      if (name === 'table_mount' && positions[name] !== percent) pieces.clear();
      positions[name] = percent;
      scheduleMove(name);
    },
    setCadActive(active: boolean) {
      if (active === cadActive) return;
      cadActive = active;
      if (socket?.readyState === WebSocket.OPEN) socket.send(active ? 'L:{}' : 'X:{}');
      if (!active) {
        pendingFocus = undefined;
        viewport.deactivate(); drag.cancel(); paint.cancel();
      }
    },
    setMotionController(controller: MotionController) { motionController = controller; },
    getFieldOfView: viewport.getFieldOfView,
    setFloorPattern(settings: FloorPatternSettings) {
      floorSettings = settings;
      updateFloorFinish?.(settings);
      viewer?.update(true, false);
    },
    setFieldOfView: viewport.setFieldOfView,
    setScanReference(scan?: ScanDisplay, vehicleOpacity?: number, scanOpacity = 1) {
      paint.clearPointer();
      if (scanDisplay !== scan) {
        scanDisplay?.root.removeFromParent();
        scanDisplay = scan;
        paint.setScanPaintPanels(scan?.paintPanels ?? []);
        if (scanDisplay && viewer?.ready) viewer.rendered.scene.add(scanDisplay.root);
      }
      vehicleFade.setScanPanels(scan?.panels ?? [], scanOpacity);
      scanVehicleOpacity = vehicleOpacity ?? null;
      updateScanVisibility();
      viewer?.update(true, false);
    },
    setCrossSections(root: Object3D) {
      if (crossSections !== root) crossSections?.removeFromParent();
      crossSections = root;
      if (viewer?.ready && root.parent !== viewer.rendered.scene) viewer.rendered.scene.add(root);
      viewer?.update(true, false);
    },
    setLayoutWidth(width: number) { layoutMirror.setWidth(width); },
    setMirrored(enabled: boolean) {
      drag.cancel();
      layoutMirror.setEnabled(enabled);
      viewer?.idPicker?.setDirty();
      viewer?.update(true, false);
    },
    previewPositions: previewPose,
    savePositions: saveAcceptedPositions,
    setPieceLink(link: { has(path: string): boolean; show(path: string): void }) {
      pieces.setLink({ has: path => link.has(cutPath(path)), show: path => link.show(cutPath(path)) });
    },
    focusPiece(path: string) {
      if (viewer?.ready) return pieces.focus(cadPath(path));
      pendingFocus = cadPath(path);
      return true;
    },
    setSeeInside(enabled: boolean) {
      seeInside = enabled;
      viewer?.update(true, false);
    },
    setMannequinPose(pose: MannequinPose) {
      mannequinPoses[pose.mode] = { ...pose };
      if (mannequins.seated && mannequins.lying && mannequins['lying-second']) scheduleMove();
      else if (pose.visible) mannequinLoading ??= Promise.all([loadMannequin(), loadMannequin(), loadMannequin()]).then(([seated, lying, second]) => {
        mannequins.seated = seated;
        mannequins.lying = lying;
        mannequins['lying-second'] = second;
        scheduleMove();
      }).catch(error => onError(`Mannequin: ${error instanceof Error ? error.message : String(error)}`));
    },
    setExcludedComponents(paths: string[]) {
      const affected = new Set([...excludedComponents, ...paths]);
      excludedComponents = [...paths];
      if (!viewer?.ready) return;
      for (const path of affected) {
        const group = viewer.rendered.nestedGroup.groups[path];
        if (group) group.visible = !excludedComponents.includes(path);
      }
      viewer.idPicker?.setDirty();
      viewer.update(true, true);
    },
    getVisibility(paths: string[]): 'shown' | 'hidden' | 'mixed' {
      return modelVisibility(viewer, paths);
    },
    setVisibility(rules: Record<string, boolean>) {
      visibilityRules = { ...rules };
      updateDuvetVisibility();
      updateScanVisibility();
      if (!viewer?.ready) return;
      applyModelVisibility(viewer, rules);
      showTables();
      viewer.update(true, true);
    },
  };
}
