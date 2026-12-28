(() => {
  'use strict';
  const pendingKey = 'ours-pending-invite';
  const $ = (selector) => document.querySelector(selector);
  const lifeIntro = $('.app-view--life .app-page-intro');
  const orderButton = $('#orderFab');
  const table = document.createElement('div');
  table.className = 'our-table';
  $('#todayWeek').prepend(table);
  let previousView;

  function parseInvite(value) {
    const input = String(value || '').trim();
    if (/^[a-f0-9]{48}$/i.test(input)) return input.toLowerCase();
    try {
      const url = new URL(input);
      if (url.origin === location.origin && url.pathname === location.pathname) {
        return url.hash.match(/^#\/join\/([a-f0-9]{48})$/i)?.[1].toLowerCase() || '';
      }
    } catch {}
    return '';
  }

  function inviteUrl(token) {
    const url = new URL(location.href);
    url.search = '';
    url.hash = '/join/' + token;
    return url.href;
  }

  function drawCode(element, token) {
    const qr = qrcode(0, 'M');
    qr.addData(inviteUrl(token));
    qr.make();
    // Four blank modules around the code keep the edges clear for phone cameras.
    element.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 20, scalable: true });
  }

  function timeLabel(value) {
    if (!value) return '尚未同步';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '时间未知';
    const today = new Date();
    const day = today.toDateString() === date.toDateString() ? '今天'
      : date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' });
    return day + ' ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  const orderKey = 'ours-supper-last-order-v2';
  function stageText(stage) {
    if (stage==='sent') return window.OURS_CLOUD?.getAuth()?.paired ? '等回应' : '已选好';
    return stage==='cooking'?'正在做菜':'开饭啦';
  }
  const icon = window.OURS_APP_SHELL.icon;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const dayKey = date => new Date(date).toDateString();
  const getOrder = () => window.OURS_STORE.getJSON(orderKey, null);
  const dishList = () => window.OURS_FEATURES_API.allDishes();
  let nextPick = 0;
  let lastArgs;

  function deliveryLabel() {
    const cloud = window.OURS_CLOUD;
    const auth = cloud?.getAuth();
    if (!auth?.couple || !auth.authenticated) return '仅保存在这台设备';
    if (!auth.syncEnabled) return '已存本机 · 同步暂停';
    if (cloud.isOrderSynced()) return '已同步到双人空间';
    const status = cloud.getStatus();
    if (!navigator.onLine) return '已存本机 · 等待联网';
    if (status.conflicts) return '有冲突 · 去双人空间处理';
    return status.syncing ? '正在同步点菜单' : status.lastError ? '已存本机 · 同步待重试' : '点菜单已存本机 · 待同步';
  }

  function renderTable({chef, guest, waiting, pending, hasAccount}, order, items, stage, dishes) {
    const now = new Date();
    const active = items.length && (dayKey(order.createdAt) === now.toDateString() || stage !== 'ready');
    const index = Math.floor(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()) / 86400000);
    const pick = active ? dishes.find(d=>d.id===items[0].id) : dishes[(index + nextPick) % dishes.length];
    const title = active ? (items.length>1 ? items[0].name + ' 等 ' + items.length + ' 道菜' : items[0].name) : pick?.name;
    const detail = active ? [order.mealTime,order.note || items.map(item=>item.name+' × '+item.quantity).join('、')].filter(Boolean).join(' · ')
      : pick ? [window.OURS_APP?.prepTime(pick.time) || pick.time,pick.flavor].filter(Boolean).join(' · ') : '';
    const action = active ? '看这顿饭' : pick ? '看做法' : '去选菜';
    const link = active ? 'data-table-action="ticket"' : pick ? `data-recipe="${escape(pick.id)}"` : 'data-app-action="menu"';
    const invite = !guest && (!chef || waiting || pending);
    table.innerHTML = `
      <div class="meal-cover">
        ${pick ? `<button class="meal-picture" data-recipe="${escape(pick.id)}" aria-label="查看${escape(pick.name)}的菜谱"><img decoding="async" src="${escape(pick.image)}" alt=""></button>` : ''}
        <div class="meal-copy">
          <span>${icon('fork')} ${active ? stageText(stage) : '今日推荐'}</span>
          <strong>${escape(title)}</strong><small>${escape(detail)}</small>
          <button type="button" id="openOurTable" ${link}>${action} ${icon('arrow')}</button>
        </div>
        ${active ? '' : `<button type="button" class="meal-next" data-table-action="next" aria-label="换一道推荐">${icon('shuffle')}</button>`}
      </div>
      ${invite ? `<button type="button" class="meal-invite" data-app-action="cloud">${icon('us')} ${pending ? '查看双人邀请' : waiting ? '邀请对方选菜' : hasAccount ? '继续配对' : '连接双人空间'} ${icon('chevron')}</button>` : ''}`;
  }

  function updateViews(role, joined, hasAccount, pending) {
    lastArgs = [role, joined, hasAccount, pending];
    const order = getOrder();
    const items = Array.isArray(order?.items) ? order.items.filter(item => item?.name) : [];
    const stage = ['cooking','ready'].includes(order?.stage) ? order.stage : 'sent';
    const cook=order?.cook==='member' && window.OURS_CLOUD?.getAuth()?.paired ? 'member':'owner';
    const chef = role === (items.length ? cook : 'owner');
    const guest = Boolean(role) && !chef;
    const dishes = dishList();
    const waiting = role==='owner' && joined === false;
    const key = JSON.stringify([role,joined,hasAccount,Boolean(pending),window.OURS_NAMES.other(role),order,dishes.length,dayKey(Date.now()),Boolean(window.OURS_APP)]);
    document.querySelectorAll('#orderDelivery, [data-order-sync]').forEach(el => {
      const label = deliveryLabel();
      if (el.textContent !== label) el.textContent = label;
    });
    if (previousView === key) return;
    previousView = key;
    document.body.dataset.tableRole = chef ? 'chef' : guest ? 'guest' : 'local';
    const quickRecipe = $('[data-app-quick-action="recipe"]');
    if (quickRecipe) {
      quickRecipe.querySelector('strong').textContent = guest ? '去点菜' : '添加菜谱';
      quickRecipe.querySelector('small').textContent = guest ? '从菜单里挑喜欢的菜' : '记住想一起做的味道';
    }
    renderTable({chef,guest,waiting,pending,hasAccount}, order, items, stage, dishes);
    const partner=escape(window.OURS_NAMES.other(role));
    const title = items.length ? (stage==='ready'?'开饭啦':stage==='cooking' ? (guest?partner+'正在做饭':'正在做饭') : chef && window.OURS_CLOUD?.getAuth()?.paired && order.requestedBy!==role?partner+'想吃这些':guest?'等'+partner+'回应':'这次点的菜') : guest?'今天想吃什么？':'今天吃什么？';
    const paired = window.OURS_CLOUD?.getAuth()?.paired;
    const prompt = !paired && !waiting ? '点菜品旁的＋，选好后保存菜单' : waiting ? '邀请'+partner+'一起选菜' : chef ? partner+'选好菜后，在这里看菜单' : guest ? '选好菜，给'+partner+'留句话' : '选几道喜欢的菜，安排下一餐';
    const ticket = items.length > 0;
    const details = items.map(item => escape(item.name)+' × '+escape(item.quantity)).join('、');
    const recipeButtons = items.map(item => `<button type="button" data-recipe="${escape(item.id)}">${escape(item.name)} · 看做法</button>`).join('');
    const status = ticket && stage==='sent' && !guest ? `<span class="meal-stage" data-stage="${stage}">${stageText(stage)}</span>` : '';
    const time = ticket ? [timeLabel(order.createdAt) + ' 点单', order.mealTime && order.mealTime + ' 用餐'].filter(Boolean).join(' · ') : '';
    const prep = ticket && !guest && stage !== 'ready';
    const action = prep ? `<button type="button" data-table-action="advance" class="is-primary">${stage === 'sent' ? (paired?'我来做':'开始做饭') : '可以开饭了'}</button>`
      : ticket && stage === 'ready' ? '<button type="button" class="is-primary" data-table-action="remember">记下这顿饭</button>' : '';
    lifeIntro.classList.toggle('has-ticket', ticket);
    lifeIntro.innerHTML = `<div class="app-page-intro-copy">
      <div class="menu-caption"><h2 id="appViewTitle-life">${title}</h2>${status}</div>
      ${ticket ? `<small>${escape(time)}</small>` : ''}
      <span class="table-order">${ticket ? details : prompt}${ticket && order.note ? `<em>备注　${escape(order.note)}</em>` : ''}</span>
      ${ticket && !guest ? `<div class="table-recipes">${recipeButtons}</div>` : ''}
      ${ticket ? `<button class="ticket-sync" type="button" data-app-action="cloud" data-order-sync>${deliveryLabel()}</button>` : ''}
      </div>
      <div class="app-page-intro-actions">
      ${action}
      <span data-order-position></span>
      ${!guest ? `<button type="button" data-app-action="shopping" class="shopping-link">买菜清单</button>` : ''}
      ${!guest ? '<button type="button" data-app-action="add-dish">添加菜谱</button>' : ''}
      ${ticket && stage === 'ready' ? '<button type="button" data-table-action="again">再点一次</button>' : ''}

      ${waiting ? '<button type="button" data-app-action="cloud">去邀请</button>' : ''}
      </div>`;
    orderButton.classList.toggle('is-primary', !action);
    lifeIntro.querySelector('[data-order-position]').replaceWith(orderButton);
    lifeIntro.dataset.ticket = order?.createdAt || '';
    lifeIntro.dataset.stage = stage;
  }

  function refresh() {
    previousView = '';
    if (lastArgs) updateViews(...lastArgs);
  }
  function onMealAction(event) {
    const button = event.target.closest('button');
    if (!button) return;
    const action = button.dataset.tableAction;
    const app = window.OURS_APP;
    if (button.hasAttribute('data-recipe')) {
      const id = button.dataset.recipe;
      if (dishList().some(dish => dish.id === id)) app.openDish(id);
      else app.showToast('菜单里暂时找不到这道菜，请检查同步状态。');
      return;
    }
    if (!action) return;
    if (action === 'next') {
      nextPick++;
      refresh();
      $('.meal-next')?.focus({preventScroll:true});
      return;
    }
    if (action === 'ticket') return window.OURS_APP_SHELL.navigate('life','menu');
    if (action === 'pick') return $('#chefPick').click();
    const order = getOrder();
    if (!order?.items?.length || lifeIntro.dataset.ticket !== (order.createdAt || '') ||
        (order.stage || 'sent') !== lifeIntro.dataset.stage) {
      refresh();
      return app.showToast('点菜单有变化，已刷新，请再看一眼。');
    }
    if (action === 'again') return app.repeatOrder(order);
    if (action === 'remember' && order.stage === 'ready') {
      return window.OURS_TIME.edit(null, {
        type:'food', dishId:order.items[0].id, title:'两个人的晚餐',
        text:order.items.map(item=>item.name).join('、'), album:'一起吃饭',
      });
    }
    if (action !== 'advance' || document.body.dataset.tableRole === 'guest' || order.stage === 'ready') return;
    const stage = order.stage === 'cooking' ? 'ready' : 'cooking';
    if (!window.OURS_STORE.setJSON(orderKey, {...order, stage, updatedAt:new Date().toISOString()})) {
      return app.showToast('保存失败，请检查设备空间。');
    }
    document.dispatchEvent(new CustomEvent('ours:data-changed',{detail:{source:'order'}}));
    app.showToast(stage === 'ready' ? '开饭啦，可以把这顿饭记进时光。' : '开始做饭了，点菜名看做法。');
  }
  table.addEventListener('click', onMealAction);
  lifeIntro.addEventListener('click', onMealAction);
  document.addEventListener('ours:ready',refresh);
  document.addEventListener('ours:data-changed', event => {
    if (['dish','order','cloud','profile'].includes(event.detail?.source)) refresh();
  });
  window.addEventListener('storage', event => {
    if (event.key === window.OURS_DEVICE.keyFor(orderKey)) refresh();
  });

  window.OURS_PAIR = {
    pending: () => sessionStorage.getItem(pendingKey) || '',
    forget: () => sessionStorage.removeItem(pendingKey),
    parseInvite, inviteUrl, drawCode, timeLabel, updateViews,
  };
})();
