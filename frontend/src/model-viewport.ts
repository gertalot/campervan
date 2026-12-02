import { Box3, type Scene } from 'three';
import { Display, Timer, Viewer } from './renderer';
import { loadViewerCore } from './viewer-core';
import { createViewerCamera, type CameraState } from './viewer-camera';
import { createViewerHuman, type HumanViewer } from './viewer-human';
import { createViewerPieces, hasActiveTool, type PieceViewer } from './viewer-pieces';

export type ModelViewer = PieceViewer & HumanViewer & {
  display: { setTool(name: string, active: boolean): void };
  rendered: { scene: Scene; orientationMarker: { setVisible(value: boolean): void } };
};

interface ViewportOptions {
  cameraKey: string;
  defaultCamera?: CameraState;
  measurement: 'server' | 'mesh' | 'off';
  resetPaths?: string[];
  created?(viewer: ModelViewer): void;
  beforeDraw?(): void;
  beforeReplace?(): void;
  toolChanged?(measuring: boolean): void;
  cancelTools?(): void;
  cancelDrag?(): void;
  painting?(): boolean;
}

/** The camera, toolbar and selection belong to the viewport. Each model supplies its geometry and tools. */
export function createModelViewport(container: HTMLElement, options: ViewportOptions) {
  let viewer: ModelViewer | undefined;
  let rendering = false;
  let rootPath = '';
  const camera = createViewerCamera(container, () => viewer, options.cameraKey,
    () => rendering || human.isActive(), options.defaultCamera);
  const human = createViewerHuman(container, () => viewer, () => {
    camera.cancelCameraAnimation(); options.cancelTools?.();
  }, camera.saveCamera, () => pieces.orbitTarget());
  const pieces = createViewerPieces(container, () => viewer, () => {
    const box = new Box3();
    for (const path of options.resetPaths ?? [rootPath]) {
      const group = viewer?.rendered.nestedGroup.groups[path];
      if (group) { group.updateWorldMatrix(true, true); box.expandByObject(group); }
    }
    return box;
  }, () => {
    camera.cancelCameraAnimation(); human.cancel(); options.cancelDrag?.();
  }, camera.saveCamera, options.painting);
  pieces.setCommands(human.commands);

  async function connect(send?: (command: string, message: unknown) => void) {
    const core = await loadViewerCore();
    class HostedViewer extends Viewer {
      constructor(...args: any[]) {
        super(...args);
        viewer = this as unknown as ModelViewer;
        options.created?.(viewer);
        const nativeHover = this.pickingController.hoverPreselectActive.bind(this.pickingController);
        this.pickingController.hoverPreselectActive = () => hasActiveTool(viewer) && nativeHover();
        this.reset = this.display.resize = () => pieces.resetCommand().run();
        viewer.state.subscribe('activeTool', () => {
          const measuring = hasActiveTool(viewer);
          this.pickingController.clearHover();
          options.toolChanged?.(measuring);
          pieces.toolChanged(); human.toolChanged(measuring);
          if (measuring) this.display.shapeFilterDropDownMenu.setValue('All');
        });
        const update = this.update.bind(this);
        this.update = (...args: any[]) => {
          if (this.ready) options.beforeDraw?.();
          update(...args);
          if (this.ready) camera.updateCube();
        };
      }
    }

    const page = core.createPage({
      Viewer: HostedViewer, Display, Timer, container, listen: false, theme: 'dark',
      getSize: () => ({ width: container.clientWidth + 20, height: container.clientHeight }),
      overrides: {
        display: { tools: false, glass: false, theme: 'dark', externalMeasurementBackend: options.measurement === 'server' },
        viewer: { tools: false },
      },
      send(command: string, message: unknown) {
        if (command === 'status') camera.saveCamera();
        send?.(command, message);
      },
    });

    const controls = ['perspective', 'transparent', 'blackedges', 'reset'];
    if (options.measurement !== 'off') controls.push('distance');
    function attachControls() {
      for (const child of container.querySelectorAll<HTMLElement>('.tcv_cad_toolbar > *')) {
        const button = child.querySelector<HTMLInputElement>('input[class*="tcv_button_"]');
        if (!button || !controls.some(name => button.classList.contains(`tcv_button_${name}`))) continue;
        child.dataset.campervanControl = 'true';
        if (button.classList.contains('tcv_button_reset')) {
          const action = pieces.resetCommand();
          button.setAttribute('aria-label', action.label);
          button.setAttribute('aria-keyshortcuts', action.ariaShortcut!);
          button.title = `${action.label} · ${action.shortcut}`;
          button.onclick = action.run;
        }
      }
      viewer!.rendered.orientationMarker.setVisible(true);
      camera.attachCube(); pieces.attach(); human.attach();
    }

    new ResizeObserver(() => {
      if (viewer?.ready && container.clientHeight && container.clientWidth) page.resize();
    }).observe(container);

    return (message: any) => {
      const model = message.type === 'data';
      let saved: CameraState | null = null;
      if (model) {
        camera.cancelCameraAnimation(); human.cancel();
        saved = camera.cameraState() ?? camera.savedCamera();
      }
      if (message.config) {
        Object.assign(message.config, { tools: false, glass: false, control: 'orbit', up: 'Z' });
        if (model) Object.assign(message.config, saved ?? { zoom: 0.65 }, { resetCamera: 'keep' });
      }
      rendering = true;
      try {
        if (model) {
          pieces.clear();
          options.beforeReplace?.();
          rootPath = message.data.shapes.id;
        }
        page.handleMessage(message);
        if (model) {
          attachControls();
          page.resize();
          if (saved && viewer?.ready) {
            const projection = viewer.rendered.camera.camera;
            const zoom = saved.ortho
              ? saved.viewHeight ? (projection.top - projection.bottom) / saved.viewHeight : saved.zoom : null;
            viewer.setCameraLocationSettings(saved.position, saved.quaternion, saved.target, zoom, false);
          }
          camera.applyFieldOfView();
        }
      } finally { rendering = false; }
      if (model) camera.saveCamera();
    };
  }

  function deactivate() {
    human.cancel();
    camera.cancelCameraAnimation();
    pieces.closeMenu();
    const tool = viewer?.state.get('activeTool');
    if (typeof tool === 'string') viewer!.display.setTool(tool, false);
  }

  return { connect, deactivate, pieces, human, camera, get viewer() { return viewer; },
    getFieldOfView: camera.getFieldOfView,
    setFieldOfView(degrees: number) { camera.setFieldOfView(degrees); viewer?.update(true, false); },
  };
}
