(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const pairLabel = [window.OURS_CONFIG?.myName, window.OURS_CONFIG?.herName].filter(Boolean).join(' × ') || '我们';

  const ROUTES = {
    today: {
      label: '今天',
      eyebrow: 'Today, together',
      title: '今天',
      subtitle: '今天的留言、菜单和见面计划',
    },
    life: {
      label: '吃饭',
      eyebrow: 'What we eat',
      title: '吃饭',
      subtitle: '选菜、采购和做饭',
    },
    memories: {
      label: '时光', title: '时光', eyebrow: 'Our days',
      subtitle: '照片和心里话',
    },
    plans: {
      label: '期待', eyebrow: 'Dates for us', title: '期待',
      subtitle: '约会、待办和愿望',
    },
    us: {
      label: '我们',
      eyebrow: 'Just the two of us',
      title: '我们',
      subtitle: '喜好、礼物和双人空间',
    },
  };

  const ICONS = {
    camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9a2 2 0 0 1 2-2h2l2-3h6l2 3h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.8"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3c4 0 6 10 10 10h4m-3-3 3 3-3 3M4 17h3c1.1 0 2-.7 3.2-2.2m3.7-5.6C15 8 15.9 7 17 7h4m-3-3 3 3-3 3"/></svg>',
    todo: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12 3 3 5-6"/></svg>',
    letter: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="m3.5 7 7.2 5.5a2 2 0 0 0 2.6 0L20.5 7"/></svg>',
    clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 6.5V12l3.5 2.1"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>',
    fork: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 18.5h20M4 15.5a8 8 0 0 1 16 0H4Zm8-8v-2m-1.4 0h2.8"/></svg>',
    today: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2v2.1M12 18.7v2.1M20.8 12h-2.1M5.3 12H3.2M18.2 5.8l-1.5 1.5M7.3 16.7l-1.5 1.5M18.2 18.2l-1.5-1.5M7.3 7.3 5.8 5.8"/><circle cx="12" cy="12" r="4.1"/></svg>',
    plans: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.4" width="16" height="14.4" rx="3"/><path d="M8 3.6v3.4M16 3.6v3.4M4 9.6h16M8.2 13.3h2.1M13.7 13.3h2.1M8.2 16.5h2.1"/></svg>',
    memories: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m5.7 16 3.7-3.5 3 2.7 2.1-1.9 3.8 3.2"/></svg>',
    life: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.2 3.8v5.1a2.4 2.4 0 0 0 4.8 0V3.8M9.6 3.8v16.4M16.4 3.8v16.4M16.4 3.8c2.2 1.4 3.2 3.6 3.2 6.3 0 1.5-.9 2.5-3.2 2.5"/></svg>',
    us: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.2s-7.4-4.2-7.4-10A4.1 4.1 0 0 1 12 7.4a4.1 4.1 0 0 1 7.4 2.8c0 5.8-7.4 10-7.4 10Z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.7" cy="10.7" r="6.1"/><path d="m15.3 15.3 4.1 4.1"/></svg>',
    bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.7 9.7a5.3 5.3 0 0 1 10.6 0c0 6 2.1 6.4 2.1 7.6H4.6c0-1.2 2.1-1.6 2.1-7.6Z"/><path d="M9.6 19.1a2.8 2.8 0 0 0 4.8 0M12 3.1V2"/></svg>',
    settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.1 13.4a7.8 7.8 0 0 0 0-2.8l1.5-1.1-1.8-3.1-1.8.7a8 8 0 0 0-2.4-1.4L14.3 3h-4.6l-.3 2.7a8 8 0 0 0-2.4 1.4l-1.8-.7-1.8 3.1 1.5 1.1a7.8 7.8 0 0 0 0 2.8L3.4 14.5l1.8 3.1 1.8-.7a8 8 0 0 0 2.4 1.4l.3 2.7h4.6l.3-2.7a8 8 0 0 0 2.4-1.4l1.8.7 1.8-3.1-1.5-1.1Z"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
    gift: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8C2 9 5 0 9 4q2 1 3 4c10 1 7-8 3-4q-2 1-3 4"/></svg>',
    pair: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 15 6-6m-5-2 2-2a5 5 0 1 1 7 7l-2 2m-3 3-2 2a5 5 0 1 1-7-7l2-2"/></svg>',
    backup: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8m-9 4h4"/></svg>',
    plusCircle: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2"/><path d="M12 8v8M8 12h8"/></svg>',
  };

  const QUICK_ACTIONS = [
    { id: 'memory', label: '记录今天', detail: '存照片，或只写一句话', icon: ICONS.memories },
    { id: 'event', label: '安排约会', detail: '把下一次见面写进日历', icon: ICONS.plans },
    { id: 'todo', label: '添加待办', detail: '列出要准备的事', icon: ICONS.todo },
    { id: 'wish', label: '添加愿望', detail: '想一起完成的一件小事', icon: ICONS.us },
    { id: 'recipe', label: '添加菜谱', detail: '记住想一起做的味道', icon: ICONS.life },
    { id: 'note', label: '写心里话', detail: '把想说的话留给对方', icon: ICONS.letter },
  ];

  const LEGACY_ALIASES = {
    home: ['today', 'home'],
    recent: ['today', 'recent'],
    todayWeek: ['today', 'todayWeek'],
    schedule: ['plans', 'schedule'],
    wishes: ['plans', 'wishes'],
    memories: ['memories', 'memories'],
    daily: ['memories', 'daily'],
    menu: ['life', 'menu'],
    cooking: ['life', 'cooking'],
    weeklyMenuCard: ['life', 'weeklyMenuCard'],
    dates: ['plans', 'schedule'],
    timeline: ['memories', 'relationshipLog'],
    order: ['life', 'menu'],
    relationship: ['memories', 'relationshipLog'],
    play: ['memories', 'relationshipLog'],
    'play-more': ['memories', 'relationshipLog'],
    vault: ['us', ''],
  };

  const INTRO_SPECS = {
    plans: {
      kicker: 'Dates for us',
      title: '下一次约会',
      copy: '选个日子，一起出门吧。',
      actions: [
        { label: '安排约会', action: 'new-event', primary: true },
        { label: '提醒', action: 'reminders' },
        { label: '共同待办', action: 'todos' },
      ],
    },
    life: {
      kicker: 'What we eat',
      title: '今天想吃<span class="mobile-line-break"><br></span>什么，就一起点。',
      copy: '菜谱、点菜、采购和做饭记录不再只是工具，而是我们一起生活的味道。',
      actions: [
        { label: '开始点菜', action: 'order', primary: true },
        { label: '买菜清单', action: 'shopping' },
        { label: '礼物与喜好', action: 'gifts' },
      ],
    },
    us: {
      kicker: 'Just the two of us',
      title: '我们的日子',
      copy: '',
      actions: [
        { label: '编辑小档案', action: 'profile', primary: true },
        { label: '导出备份', action: 'backup' },
        { label: '检查更新', action: 'check-update' },
      ],
    },
  };

  const main = $('body > main');
  if (!main) return;

  const originalHeroTitle = $('.hero-title', main);
  if (originalHeroTitle?.tagName === 'H1') {
    const heroTitle = document.createElement('h2');
    [...originalHeroTitle.attributes].forEach((attribute) => heroTitle.setAttribute(attribute.name, attribute.value));
    heroTitle.innerHTML = originalHeroTitle.innerHTML;
    originalHeroTitle.replaceWith(heroTitle);
  }

  const footer = $('body > .site-footer');
  const shell = document.createElement('div');
  shell.className = 'ours-app-shell';
  shell.innerHTML = `
    <aside class="app-sidebar" aria-label="应用侧边导航">
      <a class="app-sidebar-brand" href="#/today" aria-label="OURS 今天">
        <span class="app-brand-mark">Ours</span>

      </a>
      <div class="app-sidebar-date"><span id="appSidebarDate">今天</span><i></i></div>
      <nav class="app-rail-nav"></nav>
      <div class="app-sidebar-foot">
        <span class="app-mode-dot"></span>
        <div><strong>${escapeHTML(pairLabel)}</strong><small>本地优先 · 可开启双人云同步</small></div>
      </div>
    </aside>
    <div class="app-workspace">
      <header class="app-topbar">
        <a class="app-mobile-brand" href="#/today" aria-label="OURS 今天"><span>Ours</span></a>
        <div class="app-topbar-heading">
          <span id="appRouteEyebrow">Today, together</span>
          <h1 id="appPageTitle" class="app-page-title" tabindex="-1">今天</h1>
        </div>
        <div class="app-topbar-actions">
          <button class="app-round-action app-quick-trigger" id="appQuickAdd" type="button" aria-label="快捷添加" aria-haspopup="dialog">${ICONS.plus}</button>
          <button class="app-round-action" id="appSearchButton" type="button" aria-label="全局搜索">${ICONS.search}</button>
          <button class="app-round-action app-notification-trigger" id="appNotificationsButton" type="button" aria-label="通知" aria-haspopup="dialog">${ICONS.bell}<span class="app-notification-badge" id="appNotificationUnreadBadge" hidden></span></button>
          <button class="app-round-action" id="appSettingsButton" type="button" aria-label="显示与触感">${ICONS.settings}</button>
        </div>
      </header>
      <div class="app-content-scroll"></div>
    </div>
    <nav class="app-liquid-dock" aria-label="五大主页面">
      <span class="app-dock-indicator" aria-hidden="true"></span>
      ${Object.entries(ROUTES).map(([route, meta]) => `
        <a href="#/${route}" data-app-route="${route}" aria-label="${meta.label}">
          <span class="app-dock-icon">${ICONS[route]}</span>
          <span class="app-dock-label">${meta.label}</span>
        </a>`).join('')}
    </nav>
    <div class="app-quick-layer" id="appQuickLayer" hidden>
      <button class="app-quick-backdrop" id="appQuickBackdrop" type="button" aria-label="关闭快捷添加"></button>
      <section class="app-quick-sheet" role="dialog" aria-modal="true" aria-labelledby="appQuickTitle">
        <div class="app-sheet-grab" aria-hidden="true"></div>
        <header><div><h2 id="appQuickTitle">快捷添加</h2></div><button class="app-sheet-close" id="appQuickClose" type="button" aria-label="关闭">×</button></header>
        <div class="app-quick-grid">
          ${QUICK_ACTIONS.map((item) => `
            <button type="button" data-app-quick-action="${item.id}">
              <span class="app-quick-icon">${item.icon}</span>
              <strong>${item.label}</strong>
              <small>${item.detail}</small>
              <span class="app-quick-chevron">${ICONS.chevron}</span>
            </button>`).join('')}
        </div>
      </section>
    </div>
    <div class="app-update-toast" id="appUpdateToast" hidden role="status" aria-live="polite">
      <div><strong>OURS 有新版本</strong><small>先保存编辑中的内容，再重新打开。</small></div>
      <button type="button" id="appUpdateNow">立即更新</button>
      <button type="button" id="appUpdateLater" aria-label="稍后更新">×</button>
    </div>
    <div class="app-route-announcer" id="appRouteAnnouncer" aria-live="polite" aria-atomic="true"></div>
  `;
  document.body.insertBefore(shell, main);

  const contentScroll = $('.app-content-scroll', shell);
  contentScroll.append(main);
  main.className = 'app-main-content';
  main.id = 'appMainContent';

  const routeViews = {};
  Object.entries(ROUTES).forEach(([route, meta]) => {
    const view = document.createElement('section');
    view.className = `app-view app-view--${route}`;
    view.dataset.appView = route;
    view.setAttribute('aria-labelledby', `appViewTitle-${route}`);
    view.hidden = true;
    const intro = INTRO_SPECS[route] ? `
      <header class="app-page-intro">
        <div class="app-page-intro-copy">
          <p>${INTRO_SPECS[route].kicker}</p>
          <h2 id="appViewTitle-${route}">${INTRO_SPECS[route].title}</h2>
          <span>${INTRO_SPECS[route].copy}</span>
        </div>
        <div class="app-page-intro-actions">
          ${INTRO_SPECS[route].actions.map((action) => `<button type="button" data-app-action="${action.action}" class="${action.primary ? 'is-primary' : ''}">${action.label}${action.primary ? ICONS.chevron : ''}</button>`).join('')}
        </div>
      </header>` : '';
    view.innerHTML = intro;
    main.append(view);
    routeViews[route] = view;
  });

  const routeSections = {
    today: ['#recent', '#home'],
    plans: ['#schedule', '#wishes'],
    memories: ['#memories', '#daily'],
    life: ['#menu'],
    us: [],
  };

  Object.entries(routeSections).forEach(([route, selectors]) => {
    const view = routeViews[route];
    selectors.forEach((selector) => {
      const node = $(selector, main);
      if (node) view.append(node);
    });
  });

  const ticker = $('.ticker', main);
  ticker?.remove();

  if (footer) {
    if (!footer.id) footer.id = 'appSiteFooter';
    footer.classList.add('app-site-footer');
    routeViews.us.append(footer);
  }

  const dock = $('.app-liquid-dock', shell);
  const routeAnnouncer = $('#appRouteAnnouncer', shell);
  const pageTitle = $('#appPageTitle', shell);
  const routeEyebrow = $('#appRouteEyebrow', shell);
  const quickLayer = $('#appQuickLayer', shell);
  const quickSheet = $('.app-quick-sheet', shell);
  const quickTrigger = $('#appQuickAdd', shell);
  const topbar = $('.app-topbar', shell);
  const sidebar = $('.app-sidebar', shell);

  let currentRoute = null;
  let currentAnchor = '';
  let quickTriggerElement = null;
  let quickOpen = false;
  let scrollFrame = 0;
  let quickCloseTimer = 0;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const scrollPositions = new Map();
  const initialController = Boolean(navigator.serviceWorker?.controller);

  const railNav = $('.app-rail-nav', shell);
  railNav.innerHTML = Object.entries(ROUTES).map(([route, meta]) => `
    <a href="#/${route}" data-app-route="${route}" aria-label="${meta.label}：${meta.subtitle}">
      <span class="app-rail-icon">${ICONS[route]}</span>
      <span><strong>${meta.label}</strong><small>${meta.subtitle}</small></span>
    </a>`).join('');

  function setDateLabels() {
    const now = new Date();
    const dateLabel = new Intl.DateTimeFormat('zh-CN', {
      month: 'long', day: 'numeric', weekday: 'long',
    }).format(now);
    const sidebarDate = $('#appSidebarDate', shell);
    if (sidebarDate) sidebarDate.textContent = dateLabel;
    shell.style.setProperty('--app-today-label', `"${dateLabel}"`);
  }

  function routeFromHash(rawHash = location.hash) {
    // Keep one-use invitations out of query strings, request logs and canonical URLs.
    if (rawHash.startsWith('#/join/')) {
      const token = rawHash.slice(7);
      const code = /^[a-f0-9]{48}$/i.test(token) ? token.toLowerCase() : 'invalid';
      sessionStorage.setItem('ours-pending-invite', code);
      document.dispatchEvent(new CustomEvent('ours:invite-received'));
      return { route: 'us', anchor: 'cloudSync' };
    }
    let raw = String(rawHash || '').replace(/^#\/?/, '');
    try { raw = decodeURIComponent(raw); } catch { return { route: 'today', anchor: '' }; }
    if (!raw) return { route: 'today', anchor: '' };
    const [routeToken, ...anchorParts] = raw.split('/');
    if (Object.prototype.hasOwnProperty.call(ROUTES, routeToken)) {
      const anchor = anchorParts.join('/');
      if (routeToken === 'us' && anchor === 'vault') return {route:'us',anchor:''};
      if(['preferenceShelf','giftShelf'].includes(anchor)) return {route:'us',anchor};
      return { route: routeToken, anchor };
    }
    if (LEGACY_ALIASES[raw]) {
      const [route, anchor] = LEGACY_ALIASES[raw];
      return { route, anchor };
    }
    const element = document.getElementById(routeToken);
    const owner = element?.closest('[data-app-view]');
    if (owner && ROUTES[owner.dataset.appView]) {
      return { route: owner.dataset.appView, anchor: routeToken };
    }
    return { route: 'today', anchor: '' };
  }

  function canonicalHash(route, anchor = '') {
    return `#/${route}${anchor ? `/${anchor}` : ''}`;
  }

  function setNavigationState(route) {
    $$('[data-app-route]', shell).forEach((link) => {
      const active = link.dataset.appRoute === route;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    document.body.dataset.appRoute = route;
    document.documentElement.dataset.appRoute = route;
    window.OURS_LIQUID_DOCK?.sync(dock, route);
  }

  function updateTopbar(route) {
    const meta = ROUTES[route];
    if (!meta) return;
    pageTitle.textContent = meta.title;
    routeEyebrow.textContent = meta.eyebrow;
    document.title = `${meta.label} · OURS`;
    routeAnnouncer.textContent = `已打开${meta.label}页面。${meta.subtitle}`;
  }

  const phone = matchMedia('(max-width:899px)');
  const workspace = $('.app-workspace', shell);
  const scrollRoot = () => phone.matches ? workspace : window;
  function scrollToAnchor(anchor, behavior = 'auto') {
    if (!anchor) return false;
    if(window.OURS_SECTIONS?.isRoot(anchor)){scrollRoot().scrollTo({top:0,behavior:'instant'});return true;}
    const target = document.getElementById(anchor);
    if (!target) return false;
    target.scrollIntoView({ behavior, block: 'start' });
    return true;
  }

  function renderRoute({ focus = false, animate = true } = {}) {
    const { route, anchor } = routeFromHash();
    if (!ROUTES[route]) return;
    const expectedHash = canonicalHash(route, anchor);
    if (location.hash !== expectedHash) history.replaceState(null, '', expectedHash);
    const routeChanged = route !== currentRoute;
    const previousRoute = currentRoute;
    window.cancelAnimationFrame(scrollFrame);
    if (routeChanged) {
      if (previousRoute) {
        // A subpage's offset is unrelated to its parent tab.
        if (!currentAnchor || currentAnchor === routeViews[previousRoute].querySelector('.section-switch [data-panel]')?.dataset.panel) {
          scrollPositions.set(previousRoute, Math.max(0, phone.matches ? workspace.scrollTop : window.scrollY));
        }
        const oldView = routeViews[previousRoute];
        oldView.classList.remove('is-active', 'is-entering');
        oldView.hidden = true;
        oldView.setAttribute('aria-hidden', 'true');
      }
      const nextView = routeViews[route];
      nextView.hidden = false;
      nextView.setAttribute('aria-hidden', 'false');
      nextView.classList.toggle('is-entering', Boolean(animate && !anchor && !reducedMotion.matches));
      nextView.classList.add('is-active');
      currentRoute = route;
      setNavigationState(route);
      updateTopbar(route);
      document.dispatchEvent(new CustomEvent('ours:route-changed', { detail: { route, anchor, previousRoute } }));
    }

    currentAnchor = anchor;
    document.dispatchEvent(new CustomEvent('ours:section',{detail:{route,anchor}}));
    // Restore after the destination has rendered. Never override a subsequent gesture.
    scrollFrame = window.requestAnimationFrame(() => {
      const smooth = !routeChanged && !reducedMotion.matches;
      if (!anchor || !scrollToAnchor(anchor, smooth ? 'smooth' : 'instant')) {
        const top = routeChanged ? scrollPositions.get(route) || 0 : 0;
        scrollRoot().scrollTo({ top, behavior: 'instant' });
      }
      if (focus && !quickOpen && !document.body.classList.contains('modal-open')) {
        pageTitle.focus({ preventScroll: true });
      }
    });
  }

  main.addEventListener('animationend', event => {
    if (event.animationName === 'app-page-enter') event.target.classList.remove('is-entering');
  });

  function navigate(route, anchor = '', { focus = true, replace = false } = {}) {
    if (!ROUTES[route]) return;
    const nextHash = canonicalHash(route, anchor);
    if (route === currentRoute && !anchor) {
      window.cancelAnimationFrame(scrollFrame);
      if (currentAnchor) history.replaceState(null, '', nextHash);
      currentAnchor = '';
      document.dispatchEvent(new CustomEvent('ours:section',{detail:{route,anchor:''}}));
      scrollRoot().scrollTo({ top: 0, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
      if (focus) pageTitle.focus({ preventScroll: true });
      return;
    }
    if (location.hash !== nextHash) {
      if (replace || history.state?.oursLayer) history.replaceState(null, '', nextHash);
      else history.pushState(null, '', nextHash);
    }
    renderRoute({ focus, animate: true });
  }

  function resolveNavigation(rawHash) {
    if (!rawHash) return null;
    if (rawHash.startsWith('#/') && Object.prototype.hasOwnProperty.call(ROUTES, rawHash.slice(2).split('/')[0])) return routeFromHash(rawHash);
    const clean = rawHash.replace(/^#/, '');
    if (!clean) return null;
    if (ROUTES[clean]) return { route: clean, anchor: '' };
    if (LEGACY_ALIASES[clean]) {
      const [route, anchor] = LEGACY_ALIASES[clean];
      return { route, anchor };
    }
    const element = document.getElementById(clean);
    const owner = element?.closest('[data-app-view]');
    if (owner) return { route: owner.dataset.appView, anchor: clean };
    return null;
  }

  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || link.target === '_blank' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
    const destination = resolveNavigation(link.getAttribute('href'));
    if (!destination) return;
    event.preventDefault();
    navigate(destination.route, destination.anchor, { focus: true });
  }, true);

  function openQuickAdd(trigger) {
    quickTriggerElement = trigger || document.activeElement;
    window.clearTimeout(quickCloseTimer);
    quickOpen = true;
    quickLayer.hidden = false;
    document.body.classList.add('app-quick-open');
    window.requestAnimationFrame(() => {
      if (!quickOpen) return;
      quickLayer.classList.add('is-open');
      $('[data-app-quick-action]', quickLayer)?.focus({ preventScroll: true });
    });
  }

  function closeQuickAdd({ restoreFocus = true } = {}) {
    if (!quickOpen) return;
    quickOpen = false;
    quickLayer.classList.remove('is-open');
    document.body.classList.remove('app-quick-open');
    quickCloseTimer = window.setTimeout(() => { quickLayer.hidden = true; }, reducedMotion.matches ? 0 : 180);
    if (restoreFocus) quickTriggerElement?.focus?.({ preventScroll: true });
  }

  function triggerExisting(selector) {
    const element = $(selector);
    if (!element) return false;
    element.click();
    return true;
  }

  function triggerAction(action) {
    const writeIn = (route,panel,field) => {
      navigate(route,panel,{focus:false});
      if (panel==='sharedTodos') $('#todoWriter').open=true;
      if (panel==='wishes' && $('#wishForm').hidden) $('#writeWish').click();
      $(field).focus({preventScroll:true});
    };
    const actions = {
      'new-event': () => triggerExisting('#addEvent'),
      'new-todo': () => writeIn('plans','sharedTodos','#todoTitle'),
      reminders: () => triggerExisting('#openReminders'),
      todos: () => navigate('plans', 'sharedTodos'),
      gifts: () => navigate('us', 'giftShelf'),
      'new-memory': () => triggerExisting('#addMemory'),
      'new-relationship': () => triggerExisting('#addMemory'),
      'new-note': () => writeIn('memories','daily','#dailyNoteInput'),
      'new-wish': () => writeIn('plans','wishes','#wishInput'),
      shopping: () => triggerExisting('#openShopping'),
      menu: () => navigate('life', 'menu'),
      'add-dish': () => triggerExisting('#addCustomDish'),
      order: () => triggerExisting('#orderFab'),
      cooking: () => triggerExisting('#openTodayCooking'),
      profile: () => triggerExisting('#openProfile'),
      backup: () => {
        navigate('us', 'appSiteFooter');
        window.setTimeout(() => $('#exportData')?.click(), 240);
      },
      'check-update': () => checkForUpdate(),
      cloud: () => navigate('us', 'cloudSync'),
    };
    actions[action]?.();
  }

  document.addEventListener('click', (event) => {
    const actionButton = event.target.closest('[data-app-action]');
    if (actionButton) {
      if (actionButton.id === 'orderFab') return;
      triggerAction(actionButton.dataset.appAction);
      return;
    }
    const quickAction = event.target.closest('[data-app-quick-action]');
    if (quickAction) {
      const action = quickAction.dataset.appQuickAction;
      const targetRoute = action === 'event' || action === 'wish' || action === 'todo' ? 'plans' : action === 'recipe' ? 'life' : 'memories';
      closeQuickAdd({ restoreFocus: false });
      if (['note','todo','wish'].includes(action)) return triggerAction('new-'+action);
      navigate(targetRoute, '', { focus:false });
      window.requestAnimationFrame(() => {
        if (targetRoute !== currentRoute || quickOpen) return;
        if (action === 'recipe') {
          triggerAction(document.body.dataset.tableRole === 'guest' ? 'menu' : 'add-dish');
          return;
        }
        const button = $(`[data-quick-add="${action}"]`);
        if (button) button.click();
        else triggerAction(action === 'memory' ? 'new-memory' : action === 'event' ? 'new-event' : action === 'relationship' ? 'new-relationship' : 'shopping');
      });
    }
  });

  quickTrigger.addEventListener('click', () => openQuickAdd(quickTrigger));
  $('#appQuickBackdrop', shell).addEventListener('click', () => closeQuickAdd());
  $('#appQuickClose', shell).addEventListener('click', () => closeQuickAdd());
  $('#appSearchButton', shell).addEventListener('click', () => triggerExisting('#openSearch', 0));
  $('#appSettingsButton', shell).addEventListener('click', () => document.dispatchEvent(new CustomEvent('ours:open-display')));

  document.addEventListener('keydown', (event) => {
    if (!quickOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeQuickAdd();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = $$('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])', quickSheet).filter((item) => item.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  function syncChromeInert() {
    const blocked = document.body.classList.contains('modal-open') || quickOpen;
    [topbar, dock, sidebar].forEach((element) => { if (element) element.inert = blocked; });
    topbar?.classList.toggle('is-behind-overlay', blocked);
  }
  new MutationObserver(syncChromeInert).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  syncChromeInert();


  function showUpdateToast() {
    const toast = $('#appUpdateToast', shell);
    if (!toast || !toast.hidden) return;
    toast.hidden = false;
    window.requestAnimationFrame(() => toast.classList.add('is-visible'));
  }

  async function checkForUpdate() {
    if (!('serviceWorker' in navigator)) {
      window.OURS_APP?.showToast?.('当前浏览器不支持 PWA 更新检查。');
      return;
    }
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        window.OURS_APP?.showToast?.('刷新页面后会重新检查应用版本。');
        return;
      }
      if (registration.waiting) {
        showUpdateToast();
        return;
      }
      await registration.update();
      window.OURS_APP?.showToast?.('已检查更新，有新版时会提示你重新打开。');
    } catch {
      window.OURS_APP?.showToast?.('暂时无法检查更新，请稍后再试。');
    }
  }

  let applyingUpdate = false;
  document.addEventListener('ours:update-ready', showUpdateToast);
  $('#appUpdateNow', shell).addEventListener('click', async () => {
    if (applyingUpdate) return;
    if (layerStack.length || window.OURS_CLOUD?.getStatus?.().syncing || !$('#backupProgress').hidden) {
      window.OURS_APP?.showToast('请先完成编辑、备份或同步。');
      return;
    }
    if (!window.confirm('将重新打开 OURS，请先保存正在输入的内容。现在更新吗？')) return;
    const registration = await navigator.serviceWorker?.getRegistration?.();
    if (!registration?.waiting) return location.reload();
    applyingUpdate = true;
    registration.waiting.postMessage({type:'OURS_ACTIVATE'});
    setTimeout(() => {
      applyingUpdate = false;
      window.OURS_APP?.showToast('更新仍在准备中，请稍后重试。');
    }, 12000);
  });
  $('#appUpdateLater', shell).addEventListener('click', () => {
    const toast = $('#appUpdateToast', shell);
    toast.classList.remove('is-visible');
    window.setTimeout(() => { toast.hidden = true; }, 240);
  });

  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (applyingUpdate) return location.reload();
    if (initialController) showUpdateToast();
  });
  navigator.serviceWorker?.getRegistration?.().then((registration) => {
    if (registration?.waiting) showUpdateToast();
  }).catch(() => {});


  // A single temporary history entry protects the underlying route. Keep using
  // each editor's own cancel path, including its unsaved-changes confirmation.
  const layerStack=[];
  let retiring=false;
  function syncLayers(){
    const active=$$('dialog[open],:is(.drawer-layer,.modal-layer,.notification-layer,.install-layer,.app-quick-layer):is(.is-opening,.is-open)');
    for(let i=layerStack.length-1;i>=0;i--)if(!active.includes(layerStack[i]))layerStack.splice(i,1);
    for(const el of active)if(!layerStack.includes(el))layerStack.push(el);
    if(retiring)return;
    if(layerStack.length && !history.state?.oursLayer) {
      history.pushState({oursLayer:true},'',location.href);
    } else if(!layerStack.length && history.state?.oursLayer){
      retiring=true;
      history.back();
    }
  }
  const watchLayers=new MutationObserver(syncLayers);
  for(const layer of $$('dialog,.drawer-layer,.modal-layer,.notification-layer,.install-layer,.app-quick-layer')){
    watchLayers.observe(layer,{attributes:true,attributeFilter:['class','open']});
  }
  document.addEventListener('DOMContentLoaded',()=>{
    for(const layer of $$('.notification-layer'))watchLayers.observe(layer,{attributes:true,attributeFilter:['class']});
  });
  function dismissLayer(top) {
    if (top.tagName === 'DIALOG') {
      if (top.dispatchEvent(new Event('cancel', {cancelable:true}))) top.close();
    } else {
      top.querySelector('button[class*="backdrop"],.close-button')?.click();
    }
    syncLayers();
  }
  document.addEventListener('keydown', e => {
    const top = layerStack.at(-1);
    if (e.key !== 'Escape' || !top || e.isComposing) return;
    if (!top.matches('dialog') && !top.querySelector('button[class*="backdrop"],.close-button')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    dismissLayer(top);
  }, true);
  // Only the exposed title area can dismiss a sheet. The form and its scroll
  // container keep native vertical scrolling, selection and pull gestures.
  const sheetSelector=':is(.app-quick-sheet,.story-sheet,.event-editor,.profile-dialog,.weekly-slot-dialog,.order-drawer,.shopping-drawer,.notification-panel,.reminders-dialog,.cooking-result-dialog,.search-dialog,.dish-editor,.install-sheet)';
  let dragSheet;
  function releaseSheet(e) {
    const drag=dragSheet;
    if (!drag || (e.pointerId!=null && drag.id!==e.pointerId)) return;
    dragSheet=null;
    const {layer,panel,y,at}=drag;
    const commit=e.type==='pointerup' && layerStack.at(-1)===layer &&
      (y>Math.min(panel.offsetHeight*.24,104) || (y>46 && performance.now()-at<240));
    panel.style.removeProperty('translate');
    // Finish dispatching the original touch to its captured header before
    // removing the dialog. This also prevents a click on the view underneath.
    drag.handle.removeEventListener('touchmove',cancelSheetScroll);
    if (commit) requestAnimationFrame(()=>{
      if (layerStack.at(-1)===layer) dismissLayer(layer);
    });
    if (!commit && y && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      panel.animate([{translate:`0 ${y}px`},{translate:'0 0'}],{duration:180,easing:'ease-out'});
    }
  }
  document.addEventListener('pointerdown', e=>{
    if (!e.isPrimary || e.button!==0 || dragSheet || !matchMedia('(max-width: 760px)').matches) return;
    if (e.target.closest('button,a,input,textarea,select,summary,[contenteditable]')) return;
    const handle=e.target.closest(sheetSelector+' > header, .app-quick-sheet > .app-sheet-grab');
    const layer=layerStack.at(-1);
    if (!handle || !layer?.contains(handle)) return;
    if (!e.isTrusted) return;
    handle.setPointerCapture(e.pointerId);
    handle.addEventListener('touchmove',cancelSheetScroll,{passive:false});
    dragSheet={layer,handle,panel:handle.parentElement,id:e.pointerId,startY:e.clientY,startX:e.clientX,y:0,at:performance.now()};
  });
  document.addEventListener('pointermove', e=>{
    const d=dragSheet;
    if (d?.id!==e.pointerId) return;
    const dy=e.clientY-d.startY;
    if (!d.y && (dy<8 || dy<Math.abs(e.clientX-d.startX))) return;
    d.y=Math.max(0,dy);
    d.panel.style.translate=`0 ${d.y}px`;
  });
  function cancelSheetScroll(e) { if (dragSheet?.y && e.cancelable) e.preventDefault(); }
  for(const event of ['pointerup','pointercancel','lostpointercapture']) document.addEventListener(event,releaseSheet);
  window.addEventListener('blur',releaseSheet);
  function onHistoryChange(event) {
    if(event.type==='popstate'){
      if(retiring){retiring=false;syncLayers();return}
      const top=layerStack.at(-1);
      if(top && !history.state?.oursLayer && location.hash===canonicalHash(currentRoute,currentAnchor)){
        dismissLayer(top);
        return;
      }
      if(!top && history.state?.oursLayer)history.replaceState(null,'',location.href);
    }
    if (location.hash !== canonicalHash(currentRoute, currentAnchor)) renderRoute();
  }
  window.addEventListener('popstate', onHistoryChange);
  window.addEventListener('hashchange', onHistoryChange);

  setDateLabels();
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  document.documentElement.classList.add('app-shell-ready');
  document.body.classList.add('app-shell-ready');
  document.body.dataset.appShell = '3.0';

  const skipLink = $('.skip-link');
  if (skipLink) {
    skipLink.href = '#/today';
    skipLink.textContent = '跳到主要内容';
  }

  window.OURS_APP_SHELL = {
    navigate,
    icon: name => ICONS[name] || '',
    renderRoute,
    currentRoute: () => currentRoute,
    scrollRoot,
    checkForUpdate,
  };
  const initial = routeFromHash();
  const initialCanonical = canonicalHash(initial.route, initial.anchor);
  if (location.hash !== initialCanonical) history.replaceState(null, '', initialCanonical);
  renderRoute({ focus: false, animate: false });

  const shortcut = new URL(location.href).searchParams.get('shortcut');
  if (shortcut === 'memory' || shortcut === 'event') {
    const cleanUrl = new URL(location.href);
    cleanUrl.searchParams.delete('shortcut');
    history.replaceState(null, '', cleanUrl);
    window.setTimeout(() => {
      const quickButton = document.querySelector(`[data-quick-add="${shortcut}"]`);
      if (quickButton) quickButton.click();
      else triggerAction(shortcut === 'memory' ? 'new-memory' : 'new-event');
    }, 420);
  }


})();
