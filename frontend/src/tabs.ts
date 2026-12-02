import { createPlanDropdown } from './plan-dropdown';
import { isStaticSite } from './site-runtime';

export const jigs = [
  { slug: 't-square-track', tab: 'jigs/t-square-track', title: 'T-Square Track', prefix: 'sled', storage: 'track-saw' },
  { slug: 'track-saw', tab: 'jigs/track-saw', title: 'Track Saw', prefix: 'long-saw', storage: 'track-saw-long' },
  { slug: 'parallel-guide', tab: 'jigs/parallel-guide', title: 'Parallel Guide', prefix: 'parallel', storage: 'parallel-guide' },
  { slug: 'bench', tab: 'jigs/bench', title: 'Bench', prefix: 'bench', storage: 'bench' },
] as const;
export type Jig = typeof jigs[number];
export type Tab = Jig['tab'] | 'cad' | 'scan' | 'bom' | 'plan' | 'cuts' | 'fabric' | 'apriltags' | 'floor-pattern' | 'inspiration';
const projectTabs: readonly Tab[] = ['cad', 'bom', 'plan', 'cuts', 'fabric', 'apriltags', 'floor-pattern', 'inspiration'];
const tabs = projectTabs.filter(tab => tab !== 'plan' || !isStaticSite);
type Listener = (tab: Tab, role?: string) => void;
let current: Tab = 'cad';
let currentRole: string | undefined;
const listeners = new Set<Listener>();
export function onTab(listener: Listener) {
  listeners.add(listener); listener(current, currentRole);
  return () => { listeners.delete(listener); };
}
export function showTab(tab: Tab, role?: string, history = true) {
  const jig = jigs.find(item => item.tab === tab);
  if (!jig && !tabs.includes(tab)) { tab = 'cad'; role = undefined; }
  current = tab; currentRole = role;
  for (const name of tabs) {
    const panel = document.getElementById(`${name}-panel`)!;
    if (name === 'cad') { panel.style.visibility = tab === 'cad' ? '' : 'hidden'; panel.inert = tab !== 'cad'; }
    else panel.hidden = name !== tab;
    document.getElementById(`${name}-tab`)!.setAttribute('aria-pressed', String(name === tab));
    document.getElementById(`${name}-tab`)!.setAttribute('aria-selected', String(name === tab));
    document.getElementById(`${name}-tab`)!.tabIndex = name === tab || (jig && name === 'cad') ? 0 : -1;
  }
  for (const item of jigs) document.getElementById(`${item.slug}-panel`)!.hidden = item !== jig;
  document.getElementById('jigs-menu')!.classList.toggle('active-view', !!jig);
  document.getElementById('workspace')!.classList.toggle('show-bom', tab !== 'cad');
  if (history) {
    const path = tab === 'bom' && role ? `/bom/${encodeURIComponent(role)}` : `/${tab}`;
    if (isStaticSite) {
      if (`#${path}` !== location.hash) window.history.pushState(null, '', `#${path}`);
    } else if (path !== location.pathname) window.history.pushState(null, '', path);
  }
  listeners.forEach(fn => fn(tab, role));
}
export function setupTabs() {
  const trigger = document.getElementById('jigs-menu')!;
  const menu = createPlanDropdown();
  const openJigs = (initial: 'first' | 'last' = 'first') => menu.open({
    label: 'Jigs', trigger, initial, className: 'plan-file-dropdown',
    items: jigs.map(jig => ({ label: jig.title, group: 'Jigs', run: () => showTab(jig.tab) })),
  });
  trigger.onclick = () => openJigs();
  trigger.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); openJigs(event.key === 'ArrowUp' ? 'last' : 'first');
    }
  });
  for (const tab of tabs) {
    const button = document.getElementById(`${tab}-tab`)!;
    button.setAttribute('role', 'tab');
    button.onclick = () => showTab(tab);
    const panel = document.getElementById(`${tab}-panel`)!;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', `${tab}-tab`);
    button.addEventListener('keydown', event => {
      let index = tabs.indexOf(tab);
      if (event.key === 'ArrowRight') index = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') index = (index + tabs.length - 1) % tabs.length;
      else if (event.key === 'Home') index = 0;
      else if (event.key === 'End') index = tabs.length - 1;
      else return;
      event.preventDefault(); showTab(tabs[index]); document.getElementById(`${tabs[index]}-tab`)!.focus();
    });
  }
  const restore = () => {
    const path = isStaticSite ? location.hash.slice(1) : location.pathname;
    menu.close();
    const jig = jigs.find(item => path.replace(/\/$/, '') === `/${item.tab}`);
    if (jig) { showTab(jig.tab, undefined, false); return; }
    const match = path.match(/^\/(cad|scan|bom|plan|cuts|fabric|apriltags|floor-pattern|inspiration)(?:\/([^/]+))?\/?$/);
    const requested = (match?.[1] as Tab) ?? 'cad';
    showTab(requested, match?.[2] ? decodeURIComponent(match[2]) : undefined, false);
    if (isStaticSite && (!location.hash || !tabs.includes(requested))) history.replaceState(null, '', '#/cad');
    else if (!isStaticSite && (location.pathname === '/' || !tabs.includes(requested))) {
      history.replaceState(null, '', '/cad');
    }
  };
  window.addEventListener('popstate', restore);
  if (isStaticSite) window.addEventListener('hashchange', restore);
  restore();
}
