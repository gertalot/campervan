import { onTab } from './tabs';

export function setupSidebarToggle(button: HTMLButtonElement) {
  let sidebar: HTMLElement | null = null;
  function setOpen(open: boolean) {
    sidebar?.classList.toggle('sidebar-open', open);
    button.setAttribute('aria-expanded', String(open));
  }
  onTab(() => {
    setOpen(false);
    sidebar = document.querySelector('.cad-workspace:not([hidden]):not([inert]) > aside');
    button.hidden = !sidebar;
    if (sidebar) button.setAttribute('aria-controls', sidebar.id);
    else button.removeAttribute('aria-controls');
  });
  button.onclick = () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    setOpen(open);
    if (open && sidebar) {
      sidebar.tabIndex = -1;
      sidebar.focus();
    }
  };
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.key !== 'Escape' || !sidebar?.classList.contains('sidebar-open')) return;
    setOpen(false);
    button.focus();
  });
  window.matchMedia('(max-width: 800px)').addEventListener('change', () => setOpen(false));
}

/** Both model pages use the same sidebar width. */
export function setupSidebarResize(handles: NodeListOf<HTMLElement>) {
  const storageKey = 'campervan.sidebar.width';
  const minimum = 220;
  let width = 280;
  const maximum = () => Math.max(minimum, Math.min(520, window.innerWidth - 160));

  function setWidth(requested: number) {
    const value = Math.round(Math.max(minimum, Math.min(maximum(), requested)));
    document.documentElement.style.setProperty('--sidebar-width', `${value}px`);
    width = value;
    for (const handle of handles) {
      handle.setAttribute('aria-valuemin', String(minimum));
      handle.setAttribute('aria-valuemax', String(maximum()));
      handle.setAttribute('aria-valuenow', String(value));
    }
  }

  const saved = Number(localStorage.getItem(storageKey));
  setWidth(Number.isFinite(saved) && saved > 0 ? saved : 280);
  for (const handle of handles) {
    let dragOffset = 0;
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      dragOffset = width - event.clientX;
      handle.setPointerCapture(event.pointerId);
      handle.focus();
      document.body.classList.add('resizing-sidebar');
    });
    handle.addEventListener('pointermove', event => {
      if (handle.hasPointerCapture(event.pointerId)) setWidth(event.clientX + dragOffset);
    });
    handle.addEventListener('lostpointercapture', () => {
      document.body.classList.remove('resizing-sidebar');
      localStorage.setItem(storageKey, String(width));
    });
    handle.addEventListener('keydown', event => {
      const step = event.shiftKey ? 40 : 10;
      const values: Record<string, number> = {
        ArrowLeft: width - step, ArrowRight: width + step, Home: minimum, End: maximum(),
      };
      if (!(event.key in values)) return;
      event.preventDefault();
      setWidth(values[event.key]);
      localStorage.setItem(storageKey, String(width));
    });
  }
  window.addEventListener('resize', () => setWidth(width));
}
