(() => {
  'use strict';

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const mobileViewport = window.matchMedia('(max-width: 899px)');
  let dock = null;
  let indicator = null;
  let currentRoute = '';
  let shiftTimer = 0;
  let keyboardTimer = 0;

  function isEditable(element) {
    return Boolean(element?.matches?.('input, textarea, select, [contenteditable="true"]'));
  }

  function isKeyboardOpen() {
    if (!mobileViewport.matches) return false;
    if (isEditable(document.activeElement) && !document.activeElement.matches('input[type=checkbox],input[type=radio],input[type=range]')) return true;
    const viewport = window.visualViewport;
    if (!viewport) return false;
    const layoutHeight = Math.max(window.innerHeight, document.documentElement.clientHeight || 0);
    return layoutHeight - viewport.height > 120 || viewport.offsetTop > 40;
  }

  function syncKeyboardState() {
    window.clearTimeout(keyboardTimer);
    keyboardTimer = window.setTimeout(() => {
      const open = isKeyboardOpen();
      const viewport = window.visualViewport;
      document.body.classList.toggle('app-keyboard-open', open);
      if (open && viewport && viewport.scale === 1) {
        document.body.style.setProperty('--keyboard-height', Math.round(viewport.height) + 'px');
        document.body.style.setProperty('--viewport-top', Math.round(viewport.offsetTop) + 'px');
      } else {
        document.body.style.removeProperty('--keyboard-height');
        document.body.style.removeProperty('--viewport-top');
      }
    }, 70);
  }

  function clearPressed() {
    dock?.querySelectorAll('.is-pressed').forEach((link) => link.classList.remove('is-pressed'));
  }

  function bindDock(nextDock) {
    if (!dock || dock !== nextDock) {
      dock = nextDock;
      indicator = dock.querySelector('.app-dock-indicator');
      dock.addEventListener('pointerdown', (event) => {
        const link = event.target.closest('a[data-app-route]');
        if (!link) return;
        clearPressed();
        link.classList.add('is-pressed');
      }, { passive: true });
      dock.addEventListener('keydown', (event) => {
        const link = event.target.closest('a[data-app-route]');
        if (!link || event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
        clearPressed();
        link.classList.add('is-pressed');
      });
      dock.addEventListener('keyup', clearPressed);
      window.addEventListener('pointerup', clearPressed, { passive: true });
      window.addEventListener('pointercancel', clearPressed, { passive: true });
      window.addEventListener('blur', clearPressed);

    }
  }

  function positionDock(route = currentRoute, { immediate = false } = {}) {
    if (!dock || !indicator || !route) return;
    const links = Array.from(dock.querySelectorAll('[data-app-route]'));
    const index = links.findIndex(link => link.dataset.appRoute === route);
    if (index < 0) return;
    // Each tab fills an equal track, so the pill moves in its own coordinate space.
    indicator.style.setProperty('--dock-x', (index * 100) + '%');
    const firstPosition = !dock.classList.contains('is-ready');
    const instant = firstPosition || immediate || reducedMotion.matches;

    window.clearTimeout(shiftTimer);
    if (instant) {
      dock.classList.remove('is-shifting');
    } else {
      dock.classList.add('is-shifting');
      shiftTimer = window.setTimeout(() => dock.classList.remove('is-shifting'), 430);
    }

    dock.classList.add('is-ready');
  }

  function sync(nextDock, route, options = {}) {
    bindDock(nextDock);
    currentRoute = route || currentRoute;
    positionDock(currentRoute, options);
  }

  function refresh(options = {}) {
    positionDock(currentRoute, { immediate: true, ...options });
  }

  document.addEventListener('focusin', syncKeyboardState);
  document.addEventListener('focusout', syncKeyboardState);
  window.visualViewport?.addEventListener('resize', syncKeyboardState, { passive: true });
  window.visualViewport?.addEventListener('scroll', syncKeyboardState, { passive: true });
  window.addEventListener('resize', syncKeyboardState, { passive: true });
  reducedMotion.addEventListener?.('change', () => refresh());
  mobileViewport.addEventListener?.('change', syncKeyboardState);

  window.OURS_LIQUID_DOCK = {
    sync,
    refresh,
    currentRoute: () => currentRoute,
  };
})();
