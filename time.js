(() => {
  'use strict';
  const store = window.OURS_STORE;
  const key = 'ours-memories-v1';
  const $ = selector => document.querySelector(selector);
  const types = { daily: '日常', date: '约会', food: '美食', travel: '旅行', first: '第一次', special: '特别', fight: '吵架', repair: '和好' };
  const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const dateText = d => `${Number(d.slice(5,7))} 月 ${Number(d.slice(8,10))} 日`;
  const role = () => window.OURS_CLOUD?.getAuth()?.couple?.role || 'local';
  const author = who => ['owner','member'].includes(who) ? window.OURS_NAMES.name(who) : '我们';
  const ids = m => [m.photoId, ...list(m.photoIds)].filter(Boolean);
  const list = rows => Array.isArray(rows) ? rows : [];
  const raw = () => list(store.getJSON(key, []));
  const stamp = () => new Date().toISOString();
  const option = (v,t) => `<option value="${esc(v)}">${esc(t)}</option>`;
  const options = obj => Object.entries(obj).map(([k,v]) => option(k,v)).join('');
  const dialog = $('#storyDialog');
  const viewer = $('#photoViewer');
  const toast = message => window.OURS_APP?.showToast(message);
  let view = 'feed', filter = '', year = '', day = today(), recycle = false, ready = false;
  let draft = null, detailId = '', fullUrl = '', gallery = [], current = 0;
  let syncing = '', lastSignature = '', homeSignature = '', coverUrl = '';
  const urls = new Map();
  const coverKey = 'ours-time-cover';

  // An edited legacy entry shadows the original. No destructive migration on startup.
  function all() {
    const records = new Map();
    for (const entry of window.OURS_RELATIONSHIP_LOG?.getEntries() || []) {
      records.set('log-' + entry.id, {...entry, id: 'log-' + entry.id, text: entry.details});
    }
    for (const m of raw()) {
      if (!m?.id) continue;
      if (m.deleted) records.delete(m.id);
      else if (m.date && (!m.seed || m.updatedAt)) records.set(m.id, {...m, date:String(m.date).replaceAll('.','-')});
    }
    return [...records.values()].sort((a,b) => b.date.localeCompare(a.date) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  const find = id => all().find(m => m.id === id);
  function write(record) {
    const next = raw().filter(m => m?.id !== record.id);
    next.push({...record, updatedAt:stamp()});
    if (!store.setJSON(key,next)) throw new Error('设备空间不足，记录未保存。请先备份。');
    document.dispatchEvent(new CustomEvent('ours:data-changed', {detail:{source:'time'}}));
  }

  function cloudLabel() {
    const cloud = window.OURS_CLOUD;
    const auth = cloud?.getAuth();
    if (!auth?.authenticated || !auth.couple || !auth.syncEnabled) return '仅存本机';
    const status = cloud.getStatus();
    if (!navigator.onLine) return '离线 · 已存本机';
    if (status.lastError) return '同步失败 · 重试';
    if (status.conflicts) return '有冲突 · 去处理';
    if (status.syncing) return syncing || '正在同步';
    if (status.queue || !cloud.isTimeSynced()) return '本机已存 · 待同步';
    return '已同步到双人空间';
  }
  function syncLabels() {
    document.querySelectorAll('[data-sync-label]').forEach(el => { el.textContent = cloudLabel(); });
  }

  const image = (id, alt = '') => `<img data-time-photo="${esc(id)}" alt="${esc(alt)}" decoding="async" loading="lazy">`;
  function scaled(blob, max, quality) {
    return new Promise((resolve,reject) => {
      const src = URL.createObjectURL(blob), img = new Image();
      img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('照片无法预览，请换成 JPEG、PNG 或 WebP。')); };
      img.onload = () => {
        URL.revokeObjectURL(src);
        try {
          const scale = Math.min(1, max / Math.max(img.width,img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fffaf5';
          ctx.fillRect(0,0,canvas.width,canvas.height);
          ctx.drawImage(img,0,0,canvas.width,canvas.height);
          canvas.toBlob(out => out ? resolve(out) : reject(new Error('照片处理失败')), 'image/jpeg', quality);
        } catch (error) { reject(error); }
      };
      img.src = src;
    });
  }
  // Only compressed thumbnails stay in memory. Never put private photos in the PWA cache.
  const thumbs = new Map();
  const waiting = new Set();
  const pending = new Map();
  let retained = 0;
  let decodes = 0;
  const budget = 8 * 1024 * 1024;

  function dropThumb(key) {
    retained -= thumbs.get(key)?.size || 0;
    thumbs.delete(key);
  }
  function thumbnail(id,size) {
    const key = size + ':' + id;
    const hit = thumbs.get(key);
    if (hit) {
      thumbs.delete(key);
      thumbs.set(key,hit);
      return hit;
    }
    if (pending.has(key)) return pending.get(key);
    const request = store.getPhoto(id).then(blob=>blob && scaled(blob,size,.83)).then(result=>{
      if (!result || pending.get(key)!==request) return null;
      thumbs.set(key,result);
      retained += result.size;
      while (retained > budget || thumbs.size > 96) dropThumb(thumbs.keys().next().value);
      return result;
    }).finally(()=>{ if (pending.get(key)===request) pending.delete(key); });
    pending.set(key,request);
    return request;
  }
  async function hydrate() {
    if (decodes >= 2 || !waiting.size) return;
    const el = waiting.values().next().value;
    waiting.delete(el);
    const pass = el.inRange;
    decodes++;
    try {
      const size = el.closest('#todayCover,#usPortrait') ? 1280 : el.closest('.story-pics') ? 720 : 400;
      const thumb = await thumbnail(el.dataset.timePhoto,size);
      if (!el.isConnected || el.inRange !== pass) return;
      if (!thumb) { el.alt = '等待同步'; return; }
      const url = URL.createObjectURL(thumb);
      urls.set(el,url);
      el.alt = el.dataset.originalAlt || '';
      el.src = url;
    } catch { if (el.inRange===pass) el.alt = '暂时无法预览'; }
    finally { decodes--; hydrate(); }
  }
  function queuePhoto(el) {
    if (!el.isConnected || el.inRange) return;
    el.dataset.originalAlt ??= el.alt;
    el.inRange = Symbol();
    waiting.add(el);
    hydrate();
  }
  function release(el) {
    el.inRange = null;
    waiting.delete(el);
    if (urls.has(el)) URL.revokeObjectURL(urls.get(el));
    urls.delete(el);
    el.removeAttribute('src');
  }
  document.addEventListener('ours:photo-changed', event => {
    const id = event.detail?.id;
    for (const key of [...thumbs.keys(),...pending.keys()]) {
      if (id && key.slice(key.indexOf(':')+1)!==id) continue;
      dropThumb(key);
      pending.delete(key);
    }
    document.querySelectorAll('[data-time-photo]').forEach(el => {
      if (!el.inRange || (id && el.dataset.timePhoto!==id)) return;
      release(el);
      queuePhoto(el);
    });
  });
  const observer = new IntersectionObserver(entries => {
    for (const {target:el,isIntersecting} of entries) {
      if (!isIntersecting) release(el);
      else queuePhoto(el);
    }
  }, {rootMargin:'320px'});
  function replace(el, html) {
    el.querySelectorAll('[data-time-photo]').forEach(img => {observer.unobserve(img); release(img);});
    el.innerHTML = html;
    el.querySelectorAll('[data-time-photo]').forEach(img => observer.observe(img));
  }
  async function cover(m) {
    if (coverUrl) URL.revokeObjectURL(coverUrl);
    const blob = m.photoId && await store.getPhoto(m.photoId);
    coverUrl = blob ? URL.createObjectURL(blob) : '';
    return coverUrl;
  }

  function coverPhoto(rows) {
    const photos = rows.filter(m => m.photoId);
    const pinned = window.OURS_DEVICE.getItem(coverKey);
    if (pinned === 'shore') return '';
    if (pinned === 'shuffle') return photos[Math.floor(Date.now()/86400000) % photos.length]?.photoId;
    if (photos.some(m => ids(m).includes(pinned))) return pinned;
    const profile = store.getJSON('ours-profile-v1', {});
    return profile?.photoId || photos.find(m => m.date < today() && m.date.slice(5) === today().slice(5))?.photoId || photos[0]?.photoId;
  }
  function home(rows) {
    if (!window.OURS_APP_SHELL) return;
    const photo = coverPhoto(rows);
    const entry = photo && rows.find(m => ids(m).includes(photo));
    const days = $('#daysNumber').textContent;
    const profile = store.getJSON('ours-profile-v1', {}) || {};
    const signature = JSON.stringify([photo, entry?.title, entry?.date, rows.slice(0,3), rows.length, rows.reduce((n,r)=>n+ids(r).length,0),profile.heroCaption,profile.favoriteColor,profile.myName, profile.herName,window.OURS_NAMES.role(), days, today()]);
    if (signature === homeSignature) return;
    homeSignature = signature;
    const icon = window.OURS_APP_SHELL.icon;
    const date = new Intl.DateTimeFormat('zh-CN', {month:'long',day:'numeric',weekday:'long'}).format(new Date());
    const shore = '<picture class="shore"><source media="(min-width: 690px)" srcset="assets/shore.webp"><img src="assets/shore-small.webp" fetchpriority="high" loading="lazy" decoding="async" alt=""></picture>';
    const cover = photo ? image(photo,'我们的封面') : shore;
    replace($('#todayCover'),`<div class="time-cover ${photo ? 'has-cover' : ''}">
      ${cover.replace('loading="lazy"', 'loading="eager"')}
      <button class="cover-open" ${days==='—'?'data-app-action="profile"':entry ? `data-story="${esc(entry.id)}"` : 'data-cover-settings'}>
        <small>${esc(date)}</small>
        ${days==='—'?'<strong>设置我们的纪念日 ›</strong>':`<strong>在一起 <em>${esc(days)}</em> 天</strong>`}
        ${entry ? `<span>${esc(entry.title || dateText(entry.date))} ${icon('chevron')}</span>` : ''}
      </button>
      <button class="cover-change" data-cover-settings aria-label="选择首页照片">${icon('memories')}<span>换封面</span></button>
      </div>
      <div class="time-primary">
        <button data-new>${icon('camera')}记时光</button>
        <button data-app-action="new-event">${icon('plans')}约个会</button>
        <button data-app-action="new-note">${icon('letter')}写心里话</button>
      </div>`);
    if (!portrait.isConnected) $('.app-view--us .app-page-intro')?.prepend(portrait);
    const us = portrait;
    if (us) {
      const count = rows.reduce((sum,m) => sum + ids(m).length,0);
      const names = [window.OURS_NAMES.name('owner'),window.OURS_NAMES.name('member')];
      replace(us,`${cover}<div class="us-names"><small>${days==='—'?'我们的日子':'在一起的第 '+esc(days)+' 天'}</small>
        <strong><span>${esc(names[0])}</span> ${icon('us')} <span>${esc(names[1])}</span></strong>
        ${profile.heroCaption?`<span class="us-caption">${esc(profile.heroCaption)}</span>`:''}</div>
        <button data-portrait-cover aria-label="更换封面">${icon('camera')}</button>
        <button class="us-archive" data-time-all>${rows.length} 条时光　·　${count} 张照片 ${icon('chevron')}</button>`);
    }
    replace($('#recentStories'),`<div class="time-row"><h3>最近的时光</h3><button data-time-all>全部时光 ${icon('chevron')}</button></div>${rows.length ?
      `<div class="story-recent">${rows.slice(0,3).map(m=>`<button data-story="${esc(m.id)}">${m.photoId ? image(m.photoId) : `<b>${esc(m.text || m.title)}</b>`}<span>${esc(m.title || dateText(m.date))}</span><small>${esc(dateText(m.date))}</small></button>`).join('')}${rows.length===1?`<button class="story-add" data-new>${icon('plus')}记录今天</button>`:''}</div>` :
      `<button class="time-start" data-new><i>${icon('camera')}</i><span><strong>存下第一张合照</strong><small>也可以只写一句今天的心情</small></span>${icon('chevron')}</button>`}`);
  }

  function pictures(m,full=false) {
    const photos=ids(m);
    if (!photos.length) return '';
    const max = full ? photos.length : Math.min(4,photos.length);
    return `<div class="story-pics pics-${max}">${photos.slice(0,max).map((id,i) =>
      `<button data-zoom="${i}" data-parent="${esc(m.id)}" aria-label="查看第 ${i+1} 张照片">${image(id)}
      ${i===max-1 && photos.length>max ? `<span>+${photos.length-max}</span>` : ''}</button>`).join('')}</div>`;
  }
  function card(m) {
    return `<article class="story">
      <div class="time-row"><time>${esc(dateText(m.date))} · ${esc(types[m.type] || '日常')}</time><small>${esc(author(m.by))}${m.favorite?'　★':''}</small></div>
      ${pictures(m)}
      <button class="story-open" data-story="${esc(m.id)}"><strong>${esc(m.title)}</strong>
        ${m.text && m.title!==m.text ? `<span>${esc(m.text)}</span>` : ''}
        <small>${esc([m.location,m.album,list(m.comments).length ? m.comments.length + ' 条留言' : '留言'].filter(Boolean).join(' · '))} ↗</small></button></article>`;
  }
  function group(rows, wall) {
    const groups = new Map();
    for (const m of rows) {
      const label = wall ? m.date.slice(0,7).replace('-',' 年 ') + ' 月' : m.date.slice(0,4) + ' 年';
      const content = wall ? ids(m).map((id,i)=>`<button data-parent="${esc(m.id)}" data-zoom="${i}" aria-label="${esc(m.title)} 第 ${i+1} 张">${image(id)}</button>`).join('') : card(m);
      if (content) groups.set(label,(groups.get(label)||'') + content);
    }
    return Array.from(groups,([label,html])=>`<h3 class="time-group">${esc(label)}</h3><div class="${wall?'photo-wall':'story-feed'}">${html}</div>`).join('');
  }
  function month(rows) {
    const [y,m] = day.split('-').map(Number);
    const start = (new Date(y,m-1,1).getDay()+6)%7;
    const days = new Date(y,m,0).getDate();
    const byDate = new Map();
    for (const row of rows) {
      if (!byDate.has(row.date)) byDate.set(row.date,[]);
      byDate.get(row.date).push(row);
    }
    const cells = Array.from({length:days},(_,i)=>{
      const date=day.slice(0,8)+pad(i+1);
      const matches=byDate.get(date)||[];
      const pic=matches.find(row=>row.photoId)?.photoId;
      return `<button data-day="${date}" aria-label="${date}，${matches.length} 条" aria-pressed="${day===date}" class="${matches.length?'marked':''}">${pic?image(pic):''}<span>${i+1}</span></button>`;
    }).join('');
    return `<div class="time-row month-row"><button data-step="-1" aria-label="上个月">‹</button><strong>${y} 年 ${m} 月</strong><button data-step="1" aria-label="下个月">›</button></div>
      <div class="story-calendar">${[...'一二三四五六日'].map(t=>`<small>${t}</small>`).join('')}${'<i></i>'.repeat(start)}${cells}</div>
      <div class="time-row"><h3>${dateText(day)}</h3><button data-new="${day}">＋ 记录这一天</button></div>
      ${(byDate.get(day)||[]).map(card).join('')||'<p class="time-hint">这天还没有符合条件的记录。</p>'}`;
  }
  function render(route) {
    if (!ready) return;
    const rows = all();
    home(rows);
    draftSummary();
    if ((route || window.OURS_APP_SHELL?.currentRoute()) !== 'memories') return;
    const albums = [...new Set(rows.map(m=>m.album).filter(Boolean))];
    const years = [...new Set(rows.map(m=>m.date.slice(0,4)))];
    $('#timeCounts').innerHTML = `${rows.length} 条记录 · ${rows.reduce((n,m)=>n+ids(m).length,0)} 张照片 <button data-sync-label>${cloudLabel()}</button>`;
    $('#timeFilter').innerHTML = option('','全部时光') + option('star','我的收藏') + options(types) + albums.map(a=>option('@'+a,'相册 · '+a)).join('');
    $('#timeYear').innerHTML = option('','全部年份') + years.map(y=>option(y,y+' 年')).join('');
    if (filter.startsWith('@')&&!albums.includes(filter.slice(1))) filter='';
    if (!years.includes(year)) year='';
    $('#timeYear').value=year;
    $('#timeYear').hidden=view==='month';
    $('#timeFilter').value=filter;
    document.querySelectorAll('[data-view]').forEach(b=> b.setAttribute('aria-pressed',String(b.dataset.view===view && !recycle)));
    $('[data-recycle]').textContent = recycle?'返回时光':'最近删除';
    const visible=rows.filter(m=>(view==='month'||!year||m.date.startsWith(year)) &&
      (!filter || (filter==='star' ? m.favorite : filter.startsWith('@') ? m.album===filter.slice(1) : (m.type||'daily')===filter)));
    const trash=raw().filter(m=>m?.deleted && m.deletedAt);
    const empty = !rows.length;
    $('.time-views').hidden = empty || recycle;
    $('.time-filters').hidden = empty && !trash.length && !recycle;
    $('.time-footer').hidden = empty && !trash.length;
    $('#timeFilter').hidden = empty || recycle;
    $('#timeYear').hidden = empty || recycle || view==='month' || years.length < 2;
    $('[data-recycle]').hidden = !trash.length && !recycle;
    let html;
    if (recycle) html=`<p class="time-hint">移入这里的记录和照片仍占用空间，可随时恢复。</p>${trash.map(m=>`<div class="time-row"><span>${esc(m.title)} · ${ids(m).length} 张</span><button data-restore="${esc(m.id)}">恢复</button></div>`).join('')||'<p>最近没有删除记录。</p>'}`;
    else html = view==='month' ? month(visible) : group(visible,view==='wall');
    if(view==='wall' && html && !recycle) html=`<div class="time-row"><small>${visible.reduce((n,m)=>n+ids(m).length,0)} 张照片</small><button data-pick>选择</button><button data-pack>全部下载 ↓</button></div>`+html;
    if (!html) html=`<div class="time-blank"><div class="time-print"></div><h3>${filter||year?'没有符合条件的时光':view==='wall'?'把喜欢的照片放在一起':'今天有什么想留下的？'}</h3>
      <p>${filter||year?'可换一个分类或年份。':'可以只选照片，也可以只写一句话。'}</p>${filter||year?'<button class="wine-btn" data-clear>查看全部</button>':''}</div>`;
    if (html !== lastSignature) { replace($('#timeBody'),html); lastSignature=html; }
    store.photoBytes().then(bytes=>{
      $('#timeSpace').textContent=`本机照片占用 ${(bytes/1048576).toFixed(1)} MB`;
    }).catch(()=>{ $('#timeSpace').textContent='暂时无法读取照片空间'; });
  }

  const head = title => `<header class="time-row"><h2 id="storyTitle">${esc(title)}</h2><button data-close aria-label="关闭">×</button></header>`;
  function open(html) {
    replace(dialog,html);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop=0;
  }
  function chooseCover() {
    const photos=all().flatMap(ids);
    open(head('首页照片') + `<p class="time-hint">只更改这台设备的展示。也可以在小档案里单独上传一张封面。</p>
      <button class="cover-choice" data-cover="shore"><img src="assets/shore-small.webp" alt="">海边日落</button>
      <div class="time-tools"><button data-cover="">自动选择</button>${photos.length?'<button data-cover="shuffle">每天轮换</button>':''}
      <button data-profile>打开小档案</button></div><div class="photo-wall">${photos.map(id=>`<button data-cover="${esc(id)}" aria-label="设为首页照片">${image(id)}</button>`).join('')}</div>`);
  }

  function show(id) {
    const m=find(id);
    if(!m) { toast('这段记录已移走，请查看最近删除。'); return; }
    detailId=id;
    open(head('时光详情')+`<article class="story-full"><small>${esc([m.date,m.location,types[m.type]||'日常',author(m.by)].filter(Boolean).join(' · '))}</small>
      <h3>${esc(m.title)}</h3>${pictures(m,true)}
      ${m.text && m.text!==m.title?`<p>${esc(m.text)}</p>`:''}
      ${m.repair?`<h4>后来</h4><p>${esc(m.repair)}</p>`:''}
      <small>${esc([m.album,...list(m.tags).map(tag=>'#'+tag)].filter(Boolean).join('　'))}</small>
      <div class="time-tools">
      ${m.dishId?'<button data-dish>查看菜谱</button>':''}
      ${m.eventId?'<button data-event>查看约会</button>':''}
      ${m.wishId?'<button data-wish>查看愿望</button>':''}
      <button data-star>${m.favorite?'★ 已收藏':'☆ 收藏'}</button><button data-edit>编辑</button><button data-trash>移到最近删除</button>
      </div>
      <h4>我们的留言</h4><div class="time-comments">${list(m.comments).map(c=>`<p><small>${esc(author(c.by))} · ${esc(c.at?.slice(0,10))}</small>${esc(c.text)}</p>`).join('')}</div>
      <form id="timeComment"><input aria-label="留言" required maxlength="500" placeholder="写下你记得的细节"><button class="wine-btn" type="submit">留言</button></form></article>`);
  }

  // The manifest is local to the current device/account. Pending images use
  // reserved IDs and never appear in a shared record, even after ZIP restore.
  const draftKey='ours-time-drafts-v1';
  const readDrafts=()=>store.getJSON(draftKey,{}) || {};
  const temporary=id=>typeof id==='string' && /^draft-photo-[a-f0-9-]{36}$/.test(id);
  const draftSlot=(id,m)=>id?'edit:'+id:m.cookingLogId?'cook:'+m.cookingLogId
    :m.eventId?'event:'+m.eventId:m.wishId?'wish:'+m.wishId:m.orderKey?'order:'+m.orderKey
    :m.draftDay?'day:'+m.draftDay:m.title?'source:'+m.title.slice(0,80):'new';
  const fieldsToSave=['text','date','type','repair','title','location','album','tags','event','dish','favorite','original'];
  function discardPhotos(idsToRemove) {
    const used = new Set(Object.values(readDrafts()).flatMap(row=>list(row?.photos)));
    for(const id of idsToRemove) if (temporary(id) && !used.has(id)) {
      store.deletePhoto(id).catch(()=>toast('有一张临时图片未清理，请检查本机空间。'));
    }
  }
  function forgetDraft(d) {
    const records=readDrafts(), previous=records[d.slot];
    if(!previous) return true;
    if(previous.revision!==d.revision) return false;
    delete records[d.slot];
    if (!store.setJSON(draftKey,records)) return false;
    discardPhotos(list(previous.photos));
    return true;
  }
  function draftStatus(message,failed=false) {
    $('#timeDraft').hidden=false;
    $('#timeDraftLabel').textContent=message;
    $('#timeDraft').classList.toggle('has-warning',failed);
    $('#discardTimeDraft').disabled=!!draft?.busy;
  }
  function rememberDraft() {
    const form=$('#timeForm');
    if(!draft || !form || !draft.changed || draft.committed) return;
    const records=readDrafts(), previous=records[draft.slot];
    if((previous?.revision || '')!==draft.revision) {
      draft.blocked=true;
      draft.safe=false;
      return draftStatus('另一页已更新草稿。请先复制文字，再重新打开。',true);
    }
    const fields={};
    for(const k of fieldsToSave) {
      const input=form.elements.namedItem(k);
      fields[k]=input.type==='checkbox'?input.checked:input.value;
    }
    const photos=draft.items.map(item=>item.id || item.pendingId).filter(Boolean);
    const revision=crypto.randomUUID();
    const record={fields,photos,revision,id:draft.id,updated:stamp(),base:draft.original.updatedAt || '',
      orderKey:draft.original.orderKey || '',wishId:draft.original.wishId || '',cookingLogId:draft.original.cookingLogId || ''};
    if (!store.setJSON(draftKey,{...records,[draft.slot]:record})) {
      draft.safe=false;
      return draftStatus('草稿未能保存，请先复制文字或释放设备空间。',true);
    }
    draft.revision=revision;
    draft.safe=photos.length===draft.items.length;
    draftStatus(draft.safe?'草稿已保存在本机':'文字已存，部分图片请重新选择。',!draft.safe);
    draftSummary();
    discardPhotos(list(previous?.photos).filter(id=>!photos.includes(id)));
  }
  async function stagePhoto(item) {
    const id='draft-photo-'+crypto.randomUUID();
    try {
      await store.putPhoto(id,item.blob);
      item.pendingId=id;
      return true;
    } catch { return false; }
  }
  function draftSummary() {
    const entry=$('#timeDraftEntry');
    if (!entry) return;
    const count=Object.keys(readDrafts()).length;
    entry.hidden=!count;
    entry.textContent=count?'继续写草稿 · '+count:'';
  }
  function showDrafts() {
    const drafts=Object.entries(readDrafts()).sort((a,b)=>String(b[1].updated).localeCompare(String(a[1].updated)));
    if (drafts.length===1) return resumeDraft(drafts[0][0]);
    open(head('本机草稿')+'<div class="draft-list">'+drafts.map(([slot,d])=>`<button type="button" data-resume="${esc(slot)}">
      <strong>${esc((d.fields.title||d.fields.text||'未命名时光').slice(0,42))}</strong>
      <small>${esc(d.fields.date)} · ${d.photos.length} 张照片</small></button>`).join('')+'</div>');
  }
  function resumeDraft(slot) {
    const d=readDrafts()[slot];
    if (!d) return render();
    edit(d.id || null,{orderKey:d.orderKey,wishId:d.wishId,cookingLogId:d.cookingLogId},slot);
  }

  function previewDraft() {
    const html=draft.items.map((item,i)=>`<div>
      ${item.url?`<img src="${esc(item.url)}" alt="">`:image(item.id||item.pendingId)}
      <button data-remove="${i}" aria-label="移除第 ${i+1} 张" type="button">×</button>
      <button data-first="${i}" type="button">${i===0?'封面':'设为封面'}</button></div>`).join('');
    replace($('#timePreview'),html);
    $('#timeAddLabel').textContent=draft.items.length?`＋ 添加照片（已选 ${draft.items.length} 张）`:'＋ 从相册选择照片';
  }

  function edit(id=null, prefill={}, slot=draftSlot(id,prefill||{})) {
    const saved=readDrafts()[slot];
    let m=id?find(id):prefill||{};
    const stale=id && saved && (!m || (m.updatedAt||'')!==saved.base);
    if (stale) { id=null; m={}; }
    if (!m) return;
    const tags=list(m.tags);
    draft={id,slot,original:m,busy:false,revision:saved?.revision||'',safe:!!saved,changed:!!saved,
      items:saved?saved.photos.map(id=>temporary(id)?{pendingId:id}:{id}):ids(m).map(id=>({id}))};
    if (!saved && m.photoBlob) draft.items.push({blob:m.photoBlob,url:URL.createObjectURL(m.photoBlob)});
    detailId='';
    const albums=[...new Set(all().map(r=>r.album).filter(Boolean))];
    const events=list(store.getJSON('ours-events-v1',[]));
    const dishes=window.OURS_FEATURES_API.allDishes();
    open(head(id?'编辑时光':m.cookingLogId?'把这顿饭收进时光':'记录今天')+
      `<form id="timeForm">
        <div id="timeDraft" hidden><span id="timeDraftLabel" role="status"></span><button type="button" id="discardTimeDraft">丢弃草稿</button></div>
        <textarea name="text" aria-label="发生了什么" maxlength="2400" rows="3" placeholder="今天发生了什么？也可以只放照片。">${esc(m.text)}</textarea>
        <div id="timePreview"></div>
        <label class="time-add"><span id="timeAddLabel"></span><input type="file" id="timeFiles" accept="image/*" multiple></label>
        <label class="time-check"><input type="checkbox" name="original">接下来选择的照片保留原图</label>
        <small>默认压缩。原图每张最多 12 MB，可能含拍摄位置。</small>
        <div class="time-inputs"><label>日期<input name="date" type="date" required value="${esc(m.date||today())}"></label>
          <label>分类<select name="type">${options(types)}</select></label></div>
        <label id="repairField">后来发生了什么<textarea name="repair" rows="3" maxlength="1200" placeholder="还没有后续可以先空着">${esc(m.repair)}</textarea></label>
        <details ${id?'open':''}><summary>标题、地点、相册与关联</summary>
          <label>标题<input name="title" maxlength="80" placeholder="留空自动生成" value="${esc(m.title)}"></label>
          <label>地点<input name="location" maxlength="80" value="${esc(m.location)}"></label>
          <label>相册<input name="album" maxlength="40" list="albumNames" placeholder="新建或选择已有相册" value="${esc(m.album)}"></label>
          <datalist id="albumNames">${albums.map(a=>option(a,a)).join('')}</datalist>
          <label>标签<input name="tags" maxlength="180" placeholder="用逗号分开" value="${esc(tags.join('，'))}"></label>
          <label>关联约会<select name="event">${option('','不关联')+events.map(e=>option(e.id,e.date+' · '+e.title)).join('')}</select></label>
          <label>关联菜谱<select name="dish">${option('','不关联')+dishes.map(d=>option(d.id,d.name)).join('')}</select></label>
          <label class="time-check"><input name="favorite" type="checkbox" ${m.favorite?'checked':''}>收藏这段时光</label>
        </details>
        <div class="save-line"><span role="status" id="timeMessage">${window.OURS_CLOUD?.getAuth()?.syncEnabled?'保存后同步到双人空间':'仅保存到这台设备'}</span>
        <button type="submit" class="wine-btn">保存</button></div>
      </form>`);
    const form=$('#timeForm');
    const fields=form.elements;
    fields.type.value=types[m.type] ? m.type : m.dishId?'food':m.eventId?'date':'daily';
    fields.event.value=m.eventId||'';
    fields.dish.value=m.dishId||'';
    fields.type.onchange=()=>{ $('#repairField').hidden=!['fight','repair'].includes(fields.type.value) && !fields.repair.value; };
    if (saved) {
      for (const key of fieldsToSave) {
        const field=fields.namedItem(key), value=saved.fields[key];
        if (field.type==='checkbox') field.checked=!!value;
        else if (typeof value==='string') field.value=value;
      }
      if (saved.fields.title || saved.fields.location || saved.fields.album) form.querySelector('details').open=true;
      draftStatus(stale?'原记录已变化，草稿将另存为一条新时光。':'已恢复本机草稿',!!stale);
    }
    fields.type.onchange();
    previewDraft();
    if (!saved && m.photoBlob) {
      busy(true);
      draft.changed=true;
      stagePhoto(draft.items.at(-1)).then(()=>{ rememberDraft(); busy(false); });
    }
    $('#timeFiles').onchange=pickFiles;
  }

  function busy(value) {
    draft.busy=value;
    dialog.querySelectorAll('button,input,textarea,select').forEach(el=>{el.disabled=value;});
  }
  async function pickFiles(e) {
    const incoming=Array.from(e.target.files);
    const keep=$('#timeForm').elements.original.checked;
    e.target.value='';
    const msg=$('#timeMessage');
    const skipped=[];
    busy(true);
    try {
      for (const [i,file] of incoming.entries()) {
        msg.textContent=`正在处理 ${i+1} / ${incoming.length}`;
        try {
          if (keep && (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(file.type) || file.size>12*1024*1024)) throw new Error('不支持该原图格式或超过 12 MB');
          if (!file.type.startsWith('image/') || file.size>40*1024*1024) throw new Error('请选择 40 MB 内的图片');
          const preview=await scaled(file,keep?400:1920,.88);
          const item={blob:keep?file:preview,url:URL.createObjectURL(preview)};
          await stagePhoto(item);
          draft.items.push(item);
          draft.changed=true;
          rememberDraft();
        } catch (err) { skipped.push(file.name+'（'+err.message+'）'); }
      }
      previewDraft();
      msg.textContent=skipped.length?`${skipped.length} 张未添加：${skipped.slice(0,2).join('、')}`:`已选 ${draft.items.length} 张，第一张为封面`;
    } finally { busy(false); }
  }

  function newMemoryId(source) {
    // Concurrent saves for the same meal must enter the existing conflict flow.
    // A deleted entry keeps its own identity so the recycle bin still works.
    const meal=source.orderKey ? 'order-'+source.orderKey :
      source.cookingLogId ? 'cook-'+source.cookingLogId : '';
    if (meal) {
      const id='memory-'+meal.replace(/[^a-z0-9-]/gi,c=>'_'+c.charCodeAt(0).toString(16)+'_');
      if (!raw().some(m=>m?.id===id)) return id;
    }
    return 'memory-'+crypto.randomUUID();
  }

  async function save(form) {
    const fields=form.elements;
    const get=name=>fields.namedItem(name).value.trim();
    const type=get('type'), date=get('date'), text=get('text'), title=get('title'), repair=get('repair');
    const msg=$('#timeMessage');
    if (!text && !title && !draft.items.length && !repair) { msg.textContent='先选照片或写点内容吧。'; return; }
    const changedElsewhere=()=>draft.blocked || (readDrafts()[draft.slot]?.revision||'')!==draft.revision;
    if (changedElsewhere()) { msg.textContent='另一页已更新，请先复制文字再重新打开。';return; }
    const previous=draft.original;
    const linked=()=>!draft.id && (previous.orderKey || previous.cookingLogId) && all().find(m=>
      (previous.orderKey && m.orderKey===previous.orderKey) ||
      (previous.cookingLogId && m.cookingLogId===previous.cookingLogId));
    if (linked()) { msg.textContent='这顿饭已收进时光，当前草稿仍在本机。';return; }
    const latest=draft.id && find(draft.id);
    if (draft.id && (!latest || latest.updatedAt!==previous.updatedAt)) {msg.textContent='这条记录有更新，请重新打开再编辑。';return;}
    let committed=false;
    const uploaded=[];
    busy(true);
    try {
      const photos=[];
      for (const item of draft.items) {
        if(item.id) photos.push(item.id);
        else {
          const id='photo-'+crypto.randomUUID();
          const blob=item.blob || await store.getPhoto(item.pendingId);
          if (!blob) throw Error('有一张草稿图片无法读取，请移除后重新选择。');
          // A Blob read from IndexedDB can still point to its original record
          // in WebKit. Detach its bytes before the temporary ID is removed.
          const permanent=item.blob || new Blob([await blob.arrayBuffer()],{type:blob.type});
          await store.putPhoto(id,permanent);
          uploaded.push(id);
          photos.push(id);
        }
      }
      const record={
        ...previous, id:draft.id||newMemoryId(previous), by:previous.by||role(), text,type,date,repair,
        title:title||text.split('\n')[0].slice(0,36)||dateText(date)+'的'+types[type],
        photoId:photos[0]||'', photoIds:photos.slice(1), location:get('location'), album:get('album'),
        tags:get('tags').split(/[,，]/).map(t=>t.trim()).filter(Boolean),
        favorite:fields.favorite.checked, eventId:get('event'), dishId:get('dish'),
        createdAt:previous.createdAt||stamp(), seed:false,
      };
      delete record.photoBlob;
      delete record.draftDay;
      if (changedElsewhere()) throw Error('另一页已更新，请先复制文字再重新打开。');
      delete record.src;
      delete record.details;
      if (draft.id && find(draft.id)?.updatedAt!==previous.updatedAt) throw new Error('这条记录有更新，请重新打开再编辑。');
      if (linked()) throw Error('这顿饭已收进时光，当前草稿仍在本机。');
      const old=raw();
      write(record);
      committed=true;
      if(record.wishId) {
        const api=window.OURS_FEATURES_API;
        const wish=api.getWishes().find(w=>w.id===record.wishId);
        if(wish) {
          wish.memoryId=record.id;
          if(!api.saveWishes()) {
            if (store.setJSON(key,old)) committed=false;
            document.dispatchEvent(new CustomEvent('ours:data-changed'));
            throw new Error('愿望关联失败，请检查设备空间。');
          }
        }
      }
      draft.committed=true;
      draft.changed=false;
      const removed=forgetDraft(draft);
      filter=year=''; recycle=false; day=date; view='feed';
      dialog.close();
      render();
      if (!removed) toast('记录已保存，另一个版本的草稿已保留。');
      else if (window.OURS_FEEDBACK) {
        const button=$('[data-app-view]:not([hidden]) :is([data-head-action=remember],[data-table-action=remember],#addMemory,[data-new])');
        if (button?.getClientRects().length) window.OURS_FEEDBACK.saved(button,'已保存');
        else toast('已存到时光');
      }
      else toast('已存到这台设备');
    } catch(error) {
      if (committed) {
        toast('记录已保存，请刷新后查看。');
        if (dialog.open) dialog.close();
        return;
      }
      await Promise.allSettled(uploaded.map(id=>store.deletePhoto(id)));
      msg.textContent=error.message || '保存失败，请检查设备空间。';
      busy(false);
    }
  }
  let zoomSeq=0;
  async function zoom(index) {
    current=(index+gallery.length)%gallery.length;
    const token=++zoomSeq;
    const {m,id}=gallery[current];
    viewer.innerHTML=`<header class="time-row"><button data-exit aria-label="关闭大图">×</button>${current+1} / ${gallery.length}<button data-download>下载</button></header>
      <div class="photo-stage"><span>读取照片…</span></div><footer class="time-row"><button aria-label="上一张" data-move="-1">‹</button><button data-story="${esc(m.id)}">${esc(m.title)} ↗</button><button aria-label="下一张" data-move="1">›</button></footer>`;
    if (!viewer.open) viewer.showModal();
    if (fullUrl) URL.revokeObjectURL(fullUrl);
    fullUrl='';
    const blob=await store.getPhoto(id).catch(()=>null);
    if (token!==zoomSeq || !viewer.open) return;
    if (!blob) { $('.photo-stage span').textContent='照片尚未下载，请返回时光重试同步。'; return; }
    fullUrl=URL.createObjectURL(blob);
    const img=new Image();
    img.loading='eager';
    img.onerror=()=>{
      if (token!==zoomSeq || !viewer.open) return;
      const hint=document.createElement('span');
      hint.textContent='暂时无法读取这张原图，请检查同步或换一张照片。';
      $('.photo-stage').replaceChildren(hint);
    };
    img.src=fullUrl;
    img.alt=m.title;
    $('.photo-stage').replaceChildren(img);
    $('[data-download]').onclick=()=>{
      const a=document.createElement('a');
      a.href=fullUrl; a.download=`OURS-${m.date}-${current+1}.${blob.type.split('/')[1]||'jpg'}`;a.click();
    };
  }
  function bindZoom() {
    let img,scale=1,x=0,y=0,start,pinch,tap,axis='',drag=0;
    const bound=(v,limit)=>Math.max(-limit,Math.min(v,limit));
    const distance=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
    const center=(t,r)=>({
      x:(t[0].clientX+(t[1]||t[0]).clientX)/2-r.left-r.width/2,
      y:(t[0].clientY+(t[1]||t[0]).clientY)/2-r.top-r.height/2
    });
    function apply(ease=false) {
      if (!img?.isConnected || !img.naturalWidth) return;
      const w=img.clientWidth,h=img.clientHeight;
      // With object-fit: contain, letterbox space is not part of the photo.
      const ratio=Math.min(w/img.naturalWidth,h/img.naturalHeight)*scale;
      x=bound(x,Math.max(0,(img.naturalWidth*ratio-w)/2));
      y=bound(y,Math.max(0,(img.naturalHeight*ratio-h)/2));
      img.classList.toggle('is-settling',ease);
      img.style.transform=`translate3d(${x}px,${y+drag}px,0) scale(${scale-Math.min(.15,drag/h*.36)})`;
      img.style.opacity=String(1-Math.min(.55,drag/h));
    }
    function reset(){
      scale=1;x=y=drag=0;start=pinch=tap=null;axis='';
    }
    function origin(t) {
      start={...center(t,img.parentElement.getBoundingClientRect()),ox:x,oy:y,base:scale,at:performance.now()};
      pinch=t.length===2?Math.max(distance(t),1):0;
      axis=pinch || scale>1?'pan':'';
      drag=0;
    }
    viewer.addEventListener('touchstart',e=>{
      if (!e.target.closest('.photo-stage')) return;
      const next=viewer.querySelector('.photo-stage img');
      if(!next?.naturalWidth) return;
      if(img!==next) { reset(); img=next; }
      if(e.touches.length>2) { start=null; tap=null; return; }
      origin(e.touches);
      if(pinch) tap=null;
    },{passive:true});
    viewer.addEventListener('touchmove',e=>{
      if (!start || !img?.isConnected || !e.target.closest('.photo-stage')) return;
      if (e.cancelable) e.preventDefault();
      const p=center(e.touches,img.parentElement.getBoundingClientRect());
      const dx=p.x-start.x,dy=p.y-start.y;
      if (pinch && e.touches.length===2) {
        scale=Math.max(1,Math.min(5,start.base*distance(e.touches)/pinch));
        x=p.x-(start.x-start.ox)*scale/start.base;
        y=p.y-(start.y-start.oy)*scale/start.base;
      } else if (scale>1) {
        x=start.ox+dx;y=start.oy+dy;
      } else {
        if(!axis && Math.hypot(dx,dy)>10) axis=Math.abs(dx)>Math.abs(dy)?'horizontal':'vertical';
        if(axis==='vertical') drag=Math.max(0,dy);
      }
      apply();
    },{passive:false});
    viewer.addEventListener('touchend',e=>{
      if (!start || !img?.isConnected || !e.target.closest('.photo-stage')) return;
      if(e.touches.length) {origin(e.touches);axis='pan';return;}
      const p=center(e.changedTouches,img.parentElement.getBoundingClientRect());
      const dx=p.x-start.x,dy=p.y-start.y,now=performance.now();
      const elapsed=now-start.at;
      start=null;
      if(axis==='pan' || pinch || scale>1) {
        if (!pinch && Math.hypot(dx,dy)<12 && elapsed<300) {
          if (tap && now-tap.at<310 && Math.hypot(p.x-tap.x,p.y-tap.y)<36) {reset();apply(true);}
          else tap={...p,at:now};
        }
        return;
      }
      drag=0;
      if (axis==='vertical' && (dy>95 || (dy>48 && elapsed<230))) {
        viewer.close(); return;
      }
      if (axis==='horizontal' && Math.abs(dx)>50 && gallery.length>1) {
        zoom(current+(dx<0?1:-1));return;
      }
      if (!axis && elapsed<300) {
        if(tap && now-tap.at<310 && Math.hypot(p.x-tap.x,p.y-tap.y)<36) {
          scale=2.5; x=p.x*(1-scale);y=p.y*(1-scale);tap=null;
        } else tap={...p,at:now};
      }
      apply(true);
    });
    viewer.addEventListener('touchcancel',()=>{start=tap=null;drag=0;apply(true);});
    window.addEventListener('resize',()=>{if (viewer.open) apply();});
    viewer.addEventListener('keydown',e=>{
      if (['ArrowLeft','ArrowRight'].includes(e.key)) zoom(current+(e.key==='ArrowRight'?1:-1));
    });
    viewer.onclose=()=>{reset();img=null;zoomSeq++; if(fullUrl) URL.revokeObjectURL(fullUrl); fullUrl=''; viewer.replaceChildren();};
  }

  function click(e) {
    const button=e.target.closest('button');
    if (!button) return;
    const d=button.dataset;
    if (button.id==='timeDraftEntry') return showDrafts();
    if ('resume' in d) return resumeDraft(d.resume);
    if (button.id==='discardTimeDraft' && draft && !draft.busy) {
      if (!confirm('丢弃这份本机草稿和其中未发布的图片？')) return;
      if (!forgetDraft(draft)) return draftStatus('草稿已在另一页修改，请重新打开。',true);
      draft.changed=false;
      dialog.close();
      return;
    }
    if ('new' in d || button.id==='addMemory') return edit(null,{date:d.new||today(),draftDay:d.new||''});
    if ('timeAll' in d) { view='feed'; recycle=false; filter=year=''; return window.OURS_APP_SHELL.navigate('memories'); }
    if ('kitchen' in d) return window.OURS_APP_SHELL.navigate('life');
    if ('coverSettings' in d || 'portraitCover' in d) return chooseCover();
    if ('cover' in d) { window.OURS_DEVICE.setItem(coverKey,d.cover); dialog.close(); homeSignature=''; return render(); }
    if ('profile' in d) { dialog.close(); return $('#openProfile').click(); }
    if ('syncLabel' in d) {
      const cloud=window.OURS_CLOUD;
      if (cloud?.getAuth()?.syncEnabled && !cloud.getStatus().conflicts) return cloud.syncNow({manual:true});
      return window.OURS_APP_SHELL.navigate('us','cloudSync');
    }
    const pick=$('#timeBody [data-pick]');
    const picking=pick?.getAttribute('aria-pressed')==='true';
    if ('pick' in d || (picking && button.closest('#timeBody .photo-wall'))) {
      const selecting='pick' in d ? !picking : picking;
      if ('pick' in d) {
        pick.setAttribute('aria-pressed',String(selecting));
        pick.textContent=selecting?'取消':'选择';
        document.querySelectorAll('#timeBody .photo-wall button').forEach(b=>{
          if(selecting) b.setAttribute('aria-pressed','false'); else b.removeAttribute('aria-pressed');
        });
      } else button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
      const pack=$('#timeBody [data-pack]');
      const count=document.querySelectorAll('#timeBody .photo-wall [aria-pressed=true]').length;
      pack.disabled=selecting && !count;
      pack.textContent=selecting?`下载 ${count} 张 ↓`:'全部下载 ↓';
      return;
    }
    if ('pack' in d) {
      const selected=[...document.querySelectorAll(picking?'#timeBody .photo-wall [aria-pressed=true] img':'#timeBody .photo-wall img')].map(el=>el.dataset.timePhoto);
      const label=button.textContent;
      pick.disabled=true;
      const wallButtons=document.querySelectorAll('#timeBody .photo-wall button');
      wallButtons.forEach(b=>b.disabled=true);
      button.disabled=true;
      store.archive(selected,(i,n)=>{button.textContent=`打包中 ${i}/${n}`;}).then(({blob})=>{
        const link=document.createElement('a');
        link.href=URL.createObjectURL(blob);
        link.download=`OURS-照片-${today()}.zip`;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      }).catch(err=>toast(err.message)).finally(()=>{button.disabled=pick.disabled=false;button.textContent=label;wallButtons.forEach(b=>b.disabled=false);});
      return;
    }
    if ('exit' in d) return viewer.close();
    if ('move' in d) return zoom(current+Number(d.move));
    if ('zoom' in d) {
      const m=find(d.parent);
      if(!m) return;
      const flatten=item=>ids(item).map(id=>({id,m:item}));
      gallery=flatten(m);
      if (button.closest('.photo-wall') && !dialog.open) {
        const rows=new Map(all().map(item=>[item.id,item]));
        gallery=[...document.querySelectorAll('#timeBody [data-zoom]')].map(b=>{
          const m=rows.get(b.dataset.parent); return {m,id:ids(m)[Number(b.dataset.zoom)]};
        });
      }
      return zoom(Math.max(0,gallery.findIndex(p=>p.m.id===m.id&&p.id===ids(m)[Number(d.zoom)])));
    }
    if ('story' in d) { if(viewer.open) viewer.close(); return show(d.story); }
    if ('close' in d) { if (allowClose()) dialog.close(); return; }
    if ('remove' in d) { draft.changed=true;
      const [item]=draft.items.splice(Number(d.remove),1);
      if(item.url) URL.revokeObjectURL(item.url);
      rememberDraft();
      return previewDraft();
    }
    if ('first' in d) { draft.changed=true; draft.items.unshift(...draft.items.splice(Number(d.first),1));rememberDraft();return previewDraft(); }
    if ('restore' in d) {
      const m=raw().find(m=>m.id===d.restore && m.deletedAt);
      if(m) {write({...m,deleted:false,deletedAt:null}); toast('已恢复到时光');}
      return;
    }
    if (d.view || d.step || d.day || 'recycle' in d || 'clear' in d) {
      recycle='recycle' in d ? !recycle : false;
      if (d.view) view=d.view;
      if ('clear' in d) filter=year='';
      if (d.step) {const [y,m]=day.split('-').map(Number);day=iso(new Date(y,m-1+Number(d.step),1));}
      if (d.day) day=d.day;
      return render();
    }
    if (!dialog.open || !detailId) return;
    const m=find(detailId);
    if (!m) return;
    if ('star' in d) {write({...m,favorite:!m.favorite});show(m.id);}
    if ('edit' in d) edit(m.id);
    if ('trash' in d && confirm('移到最近删除？同步后双方都可在最近删除里恢复。')) {
      write({...m,deleted:true,deletedAt:stamp()});dialog.close();
    }
    if ('dish' in d) {dialog.close();window.OURS_APP.openDish(m.dishId);}
    if ('event' in d) {dialog.close();document.dispatchEvent(new CustomEvent('ours:open-event',{detail:{id:m.eventId}}));}
    if ('wish' in d) {dialog.close();document.dispatchEvent(new CustomEvent('ours:focus-wish',{detail:{id:m.wishId}}));}
  }
  const portrait = document.createElement('div');
  function allowClose(){
    return !draft || (!draft.busy && (!draft.changed || draft.safe || confirm('有内容未能保存在本机，仍要退出编辑吗？')));
  }
  function init() {
    if(ready) return;
    ready=true;
    portrait.id='usPortrait';
    $('.app-view--us .app-page-intro')?.prepend(portrait);
    for(const el of [portrait,$('#todayCover'),$('#recentStories'),$('#memories'),dialog,viewer]) el.addEventListener('click', e=>{
      try {click(e);} catch(error) { alert(error.message); }
    });
    $('#timeFilter').onchange=e=>{filter=e.target.value;recycle=false;render();};
    $('#timeYear').onchange=e=>{year=e.target.value;recycle=false;render();};
    const dirty=e=>{
      if (draft && !draft.busy && e.target.type!=='file') {
        draft.changed=true;
        rememberDraft();
      }
    };
    dialog.addEventListener('input',dirty);
    dialog.addEventListener('change',dirty);
    dialog.oncancel=e=>{if(!allowClose())e.preventDefault();};
    window.addEventListener('beforeunload',e=>{
      if(dialog.open && draft && (draft.busy || (draft.changed && !draft.safe))){e.preventDefault();e.returnValue='';}
    });
    dialog.onclose=()=>{
      if(dialog.open) return;
      draft?.items.forEach(item=>{if(item.url)URL.revokeObjectURL(item.url);});
      draft=null; detailId=''; replace(dialog,'');draftSummary();
    };
    dialog.onsubmit=e=>{
      e.preventDefault();
      if(e.target.id==='timeForm' && !draft.busy) return save(e.target);
      if(e.target.id==='timeComment') {
        const text=e.target.querySelector('input').value.trim(), m=find(detailId);
        if (!text || !m) return;
        try {
          write({...m,comments:[...list(m.comments),{id:crypto.randomUUID(),text,by:role(),at:stamp()}]});
          show(m.id); dialog.scrollTop=dialog.scrollHeight;
        } catch(error) {alert(error.message);}
      }
    };
    bindZoom();
    window.addEventListener('ours:cloud-session-changed',()=>render());
    document.addEventListener('ours:sync-progress',e=>{syncing=e.detail||'';syncLabels();});
    document.addEventListener('ours:data-changed',e=>{
      if(e.detail?.source==='cloud') {
        render();
        if(dialog.open && detailId && !$('#timeComment input')?.value) {
          if(find(detailId)) show(detailId); else dialog.close();
        }
      }
      syncLabels();
    });
  }
  window.OURS_TIME={init,all,cover,render,edit,show};
})();
