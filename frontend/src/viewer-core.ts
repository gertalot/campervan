import { assetUrl } from './site-runtime';

async function load() {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = assetUrl('viewer-assets/css/three-cad-viewer.css');
  const styles = new Promise<void>((resolve, reject) => {
    css.onload = () => resolve();
    css.onerror = () => { css.remove(); reject(new Error('Could not load CAD viewer styles.')); };
  });
  document.head.append(css);
  const url = assetUrl('viewer-assets/js/ocp-viewer-core/index.js');
  const [core] = await Promise.all([import(/* @vite-ignore */ url), styles]);
  return core;
}

let loading: ReturnType<typeof load> | undefined;
export function loadViewerCore() {
  loading ??= load().catch(error => { loading = undefined; throw error; });
  return loading;
}
