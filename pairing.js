(() => {
  'use strict';
  const pendingKey = 'ours-pending-invite';
  const $ = (selector) => document.querySelector(selector);
  const lifeIntro = $('.app-view--life .app-page-intro');
  const originalIntro = lifeIntro.innerHTML;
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

  function updateViews(role, joined, hasAccount, pending) {
    const order = window.OURS_STORE.getJSON('ours-supper-last-order-v2', null);
    const items = Array.isArray(order?.items) ? order.items.filter(item => item?.name) : [];
    const chef = role === 'owner';
    const guest = role === 'member';
    const key = JSON.stringify([role, joined, hasAccount, Boolean(pending), order]);
    if (previousView === key) return;
    previousView = key;
    document.body.dataset.tableRole = chef ? 'chef' : guest ? 'guest' : 'local';
    const quickRecipe = $('[data-app-quick-action="recipe"]');
    if (quickRecipe) {
      quickRecipe.querySelector('strong').textContent = guest ? '去点菜' : '添加菜谱';
      quickRecipe.querySelector('small').textContent = guest ? '从菜单里挑喜欢的菜' : '记住想一起做的味道';
    }
    if (!chef && !guest) {
      lifeIntro.innerHTML = originalIntro;
      table.innerHTML = `<button type="button" data-app-action="cloud">
        <span>${pending ? '收到一份双人邀请' : '我们的双人空间'}</span>
        <b>${pending ? '查看邀请' : hasAccount ? '继续配对' : '登录与配对'} ↗</b></button>`;
      return;
    }

    const title = chef ? '我的厨房' : '我的菜单';
    const dishes = items.map(item => `${item.name} × ${item.quantity}`).join('、');
    const prompt = chef ? '等宝宝来点第一道菜' : '宝宝，今天想吃什么？';
    const summary = items.length ? '最近点了 ' + dishes : prompt;
    table.innerHTML = `<button type="button" id="openOurTable"><span>${title}</span>
      <b>${chef ? '去厨房' : '去点菜'} ↗</b><small></small></button>`;
    table.querySelector('small').textContent = chef && joined === false ? '还在等宝宝加入，点此查看邀请' : summary;
    table.querySelector('button').onclick = () => chef && joined === false
      ? window.OURS_APP_SHELL.navigate('us', 'cloudSync')
      : window.OURS_APP_SHELL.navigate('life');
    if (chef && joined === false) table.querySelector('b').textContent = '去邀请 ↗';

    lifeIntro.innerHTML = `<div class="app-page-intro-copy">
      <p>${chef ? '主厨' : '专属食客'}</p><h2 id="appViewTitle-life">${title}</h2>
      <span class="table-order"></span></div>
      <div class="app-page-intro-actions">${chef
        ? '<button type="button" data-app-action="shopping" class="is-primary">买菜清单</button><button type="button" data-app-action="add-dish">添加菜品</button>'
        : '<button type="button" data-app-action="menu" class="is-primary">挑一道菜</button><button type="button" data-app-action="order">查看点菜单</button>'}
      </div>`;
    const note = order?.note ? '\n备注　' + order.note : '';
    lifeIntro.querySelector('.table-order').textContent = items.length
      ? `最近一单　${timeLabel(order.createdAt)}\n${dishes}${note}` : prompt;
    if (chef && items.length) {
      const recipes = document.createElement('div');
      recipes.className = 'table-recipes';
      items.forEach(item => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = item.name + ' · 看做法';
        button.onclick = () => {
          const app = window.OURS_APP;
          if (app.getAllDishes().some(dish => dish.id === item.id)) app.openDish(item.id);
          else app.showToast('没有找到这道菜的菜谱，请确认菜单已同步。');
        };
        recipes.append(button);
      });
      lifeIntro.querySelector('.app-page-intro-copy').append(recipes);
    }
  }

  window.OURS_PAIR = {
    pending: () => sessionStorage.getItem(pendingKey) || '',
    forget: () => sessionStorage.removeItem(pendingKey),
    parseInvite, inviteUrl, drawCode, timeLabel, updateViews,
  };
})();
