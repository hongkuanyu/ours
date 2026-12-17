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
  const author = who => who === 'owner' ? '主厨' : who === 'member' ? '专属食客' : '我们';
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
  // Revoke offscreen thumbnails and limit simultaneous full-resolution decodes.
  const waiting = new Set();
  let decodes = 0;
  async function hydrate() {
    if (decodes >= 2 || !waiting.size) return;
    const el = waiting.values().next().value;
    waiting.delete(el);
    decodes++;
    try {
      const blob = await store.getPhoto(el.dataset.timePhoto);
      if (!blob) { el.alt = '等待同步'; return; }
      const thumb = await scaled(blob,el.closest('#todayCover') ? 1280 : el.closest('.story-pics') ? 720 : 400,.83);
      if (!el.isConnected || !el.inRange) return;
      const url = URL.createObjectURL(thumb);
      urls.set(el,url);
      el.src = url;
    } catch { el.alt = '暂时无法预览'; }
    finally { decodes--; hydrate(); }
  }
  function release(el) {
    el.inRange = false;
    waiting.delete(el);
    if (urls.has(el)) URL.revokeObjectURL(urls.get(el));
    urls.delete(el);
    el.removeAttribute('src');
  }
  const observer = new IntersectionObserver(entries => {
    for (const {target:el,isIntersecting} of entries) {
      if (!isIntersecting) release(el);
      else if (!el.inRange) { el.inRange = true; waiting.add(el); hydrate(); }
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
    const pinned = localStorage.getItem(coverKey);
    if (pinned === 'shuffle') return photos[Math.floor(Date.now()/86400000) % photos.length]?.photoId;
    if (photos.some(m => ids(m).includes(pinned))) return pinned;
    const profile = store.getJSON('ours-profile-v1', {});
    return profile?.photoId || photos.find(m => m.date < today() && m.date.slice(5) === today().slice(5))?.photoId || photos[0]?.photoId;
  }
  function home(rows) {
    const photo = coverPhoto(rows);
    const entry = rows.find(m => photo && ids(m).includes(photo));
    const signature = JSON.stringify([photo, rows.slice(0,6), role(), $('#daysNumber').textContent]);
    if (signature === homeSignature) return;
    homeSignature = signature;
    const guest = role() === 'member';
    replace($('#todayCover'),`<div class="time-cover ${photo ? 'has-cover' : ''}">
      ${photo ? image(photo,'首页照片') : ''}
      <span>在一起的第 ${esc($('#daysNumber').textContent)} 天</span>
      <button data-cover-settings aria-label="选择首页照片">换封面</button>
      <button class="cover-open" ${entry ? `data-story="${esc(entry.id)}"` : 'data-cover-settings'}>
        <strong>${esc(entry?.title || (photo ? '我们的日子' : '把今天留在这里'))}</strong>
        <small>${entry ? esc([entry.date,entry.location].filter(Boolean).join(' · ')) : photo ? '查看封面设置' : '选一张合照，做我们的封面'}</small>
      </button></div>
      <div class="time-primary"><button class="wine-btn" data-new>＋ 记录今天</button>
        <button ${guest?'data-app-action="menu"':'data-kitchen'}>${guest ? '去点菜' : role() === 'owner' ? '我的厨房' : '去点菜'} ↗</button></div>`);
    replace($('#recentStories'),`<div class="time-row"><h3>最近的时光</h3><button data-time-all>查看全部 ↗</button></div>${rows.length ?
      `<div class="story-recent">${rows.slice(0,3).map(m=>`<button data-story="${esc(m.id)}">${m.photoId ? image(m.photoId) : `<b>${esc(m.text || m.title)}</b>`}<span>${esc(m.photoId ? m.title : dateText(m.date))}</span></button>`).join('')}</div>` :
      '<button class="time-start" data-new>存几张照片，或写下今天发生的事。</button>'}`);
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
    const cells = Array.from({length:days},(_,i)=>{
      const date=day.slice(0,8)+pad(i+1);
      const matches=rows.filter(row => row.date===date);
      const pic=matches.find(row=>row.photoId)?.photoId;
      return `<button data-day="${date}" aria-label="${date}，${matches.length} 条" aria-pressed="${day===date}" class="${matches.length?'marked':''}">${pic?image(pic):''}<span>${i+1}</span></button>`;
    }).join('');
    return `<div class="time-row month-row"><button data-step="-1" aria-label="上个月">‹</button><strong>${y} 年 ${m} 月</strong><button data-step="1" aria-label="下个月">›</button></div>
      <div class="story-calendar">${[...'一二三四五六日'].map(t=>`<small>${t}</small>`).join('')}${'<i></i>'.repeat(start)}${cells}</div>
      <div class="time-row"><h3>${dateText(day)}</h3><button data-new="${day}">＋ 记录这一天</button></div>
      ${rows.filter(row=>row.date===day).map(card).join('')||'<p class="time-hint">这天还没有符合条件的记录。</p>'}`;
  }
  function render(route) {
    if (!ready) return;
    const rows = all();
    home(rows);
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
    let html;
    if (recycle) html=`<p class="time-hint">移入这里的记录和照片仍占用空间，可随时恢复。</p>${trash.map(m=>`<div class="time-row"><span>${esc(m.title)} · ${ids(m).length} 张</span><button data-restore="${esc(m.id)}">恢复</button></div>`).join('')||'<p>最近没有删除记录。</p>'}`;
    else html = view==='month' ? month(visible) : group(visible,view==='wall');
    if(view==='wall' && html && !recycle) html=`<div class="time-row"><small>${visible.reduce((n,m)=>n+ids(m).length,0)} 张照片</small><button data-pick>选择</button><button data-pack>全部下载 ↓</button></div>`+html;
    if (!html) html=`<div class="time-blank"><div class="time-print"></div><h3>${filter||year?'没有符合条件的时光':view==='wall'?'把喜欢的照片放在一起':'今天有什么想留下的？'}</h3>
      <p>${filter||year?'可换一个分类或年份。':'可以只选照片，也可以只写一句话。'}</p><button class="wine-btn" ${filter||year?'data-clear':'data-new'}>${filter||year?'查看全部':'记录第一段时光'}</button></div>`;
    if (html !== lastSignature) { replace($('#timeBody'),html); lastSignature=html; }
    store.listPhotos().then(files=>{
      $('#timeSpace').textContent=`本机照片占用 ${(files.reduce((s,f)=>s+f.blob.size,0)/1048576).toFixed(1)} MB`;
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
      <h4>我们的留言</h4><div class="time-comments">${list(m.comments).map(c=>`<p><small>${author(c.by)} · ${esc(c.at?.slice(0,10))}</small>${esc(c.text)}</p>`).join('')}</div>
      <form id="timeComment"><input aria-label="留言" required maxlength="500" placeholder="写下你记得的细节"><button class="wine-btn" type="submit">留言</button></form></article>`);
  }

  function previewDraft() {
    const html=draft.items.map((item,i)=>`<div>
      ${item.url?`<img src="${esc(item.url)}" alt="">`:image(item.id)}
      <button data-remove="${i}" aria-label="移除第 ${i+1} 张" type="button">×</button>
      <button data-first="${i}" type="button">${i===0?'封面':'设为封面'}</button></div>`).join('');
    replace($('#timePreview'),html);
    $('#timeAddLabel').textContent=draft.items.length?`＋ 添加照片（已选 ${draft.items.length} 张）`:'＋ 从相册选择照片';
  }

  function edit(id=null, prefill={}) {
    const m=id?find(id):prefill||{};
    if (!m) return;
    const tags=list(m.tags);
    draft={id,original:m,items:ids(m).map(id=>({id})),busy:false};
    if (m.photoBlob) draft.items.push({blob:m.photoBlob,url:URL.createObjectURL(m.photoBlob)});
    detailId='';
    const albums=[...new Set(all().map(r=>r.album).filter(Boolean))];
    const events=list(store.getJSON('ours-events-v1',[]));
    const dishes=window.OURS_FEATURES_API.allDishes();
    open(head(id?'编辑时光':m.cookingLogId?'把这顿饭收进时光':'记录今天')+
      `<form id="timeForm">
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
    fields.type.onchange();
    previewDraft();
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
          draft.items.push({blob:keep?file:preview,url:URL.createObjectURL(preview)});
        } catch (err) { skipped.push(file.name+'（'+err.message+'）'); }
      }
      previewDraft();
      msg.textContent=skipped.length?`${skipped.length} 张未添加：${skipped.slice(0,2).join('、')}`:`已选 ${draft.items.length} 张，第一张为封面`;
    } finally { busy(false); }
  }

  async function save(form) {
    const fields=form.elements;
    const get=name=>fields.namedItem(name).value.trim();
    const type=get('type'), date=get('date'), text=get('text'), title=get('title'), repair=get('repair');
    const msg=$('#timeMessage');
    if (!text && !title && !draft.items.length && !repair) { msg.textContent='先选照片或写点内容吧。'; return; }
    const previous=draft.original;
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
          await store.putPhoto(id,item.blob);
          uploaded.push(id);
          photos.push(id);
        }
      }
      const record={
        ...previous, id:draft.id||'memory-'+crypto.randomUUID(), by:previous.by||role(), text,type,date,repair,
        title:title||text.split('\n')[0].slice(0,36)||dateText(date)+'的'+types[type],
        photoId:photos[0]||'', photoIds:photos.slice(1), location:get('location'), album:get('album'),
        tags:get('tags').split(/[,，]/).map(t=>t.trim()).filter(Boolean),
        favorite:fields.favorite.checked, eventId:get('event'), dishId:get('dish'),
        createdAt:previous.createdAt||stamp(), seed:false,
      };
      delete record.photoBlob;
      delete record.src;
      delete record.details;
      if (draft.id && find(draft.id)?.updatedAt!==previous.updatedAt) throw new Error('这条记录有更新，请重新打开再编辑。');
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
      filter=year=''; recycle=false; day=date; view='feed';
      dialog.close();
      render();
      toast('已存到这台设备');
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
    img.src=fullUrl;
    img.alt=m.title;
    $('.photo-stage').replaceChildren(img);
    $('[data-download]').onclick=()=>{
      const a=document.createElement('a');
      a.href=fullUrl; a.download=`OURS-${m.date}-${current+1}.${blob.type.split('/')[1]||'jpg'}`;a.click();
    };
  }
  function bindZoom() {
    let startX=0,startY=0,pinch=0,scale=1,x=0,y=0,ox=0,oy=0,base=1;
    const distance=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
    const apply=()=>{
      const img=viewer.querySelector('img');
      x=Math.max(-innerWidth*(scale-1)/2,Math.min(x,innerWidth*(scale-1)/2));
      y=Math.max(-innerHeight*(scale-1)/2,Math.min(y,innerHeight*(scale-1)/2));
      if(img) img.style.transform=`translate(${x}px,${y}px) scale(${scale})`;
    };
    viewer.addEventListener('touchstart',e=>{
      if (!e.target.closest('.photo-stage')) return;
      if (!viewer.querySelector('img')?.style.transform) { x=y=0; scale=1; }
      const touches=e.touches;
      pinch=touches.length>1?distance(touches):0;
      base=scale; ox=x; oy=y; startX=touches[0].clientX; startY=touches[0].clientY;
    });
    viewer.addEventListener('touchmove',e=>{
      if (!e.target.closest('.photo-stage')) return;
      if(pinch && e.touches.length===2) scale=Math.max(1,Math.min(5,base*distance(e.touches)/pinch));
      else if(scale>1) {x=ox+e.touches[0].clientX-startX;y=oy+e.touches[0].clientY-startY;}
      apply();
    });
    viewer.addEventListener('touchend',e=>{
      if (!e.target.closest('.photo-stage')||pinch||scale>1) return;
      const dx=e.changedTouches[0].clientX-startX;
      if (Math.abs(dx)>55 && Math.abs(dx)>Math.abs(e.changedTouches[0].clientY-startY)) zoom(current+(dx<0?1:-1));
    });
    viewer.addEventListener('keydown',e=>{
      if (['ArrowLeft','ArrowRight'].includes(e.key)) zoom(current+(e.key==='ArrowRight'?1:-1));
    });
    viewer.onclose=()=>{zoomSeq++; if(fullUrl) URL.revokeObjectURL(fullUrl); fullUrl=''; viewer.replaceChildren();};
  }

  function click(e) {
    const button=e.target.closest('button');
    if (!button) return;
    const d=button.dataset;
    if ('new' in d || button.id==='addMemory') return edit(null,{date:d.new||today()});
    if ('timeAll' in d) { view='feed'; recycle=false; filter=year=''; return window.OURS_APP_SHELL.navigate('memories'); }
    if ('kitchen' in d) return window.OURS_APP_SHELL.navigate('life');
    if ('coverSettings' in d) return chooseCover();
    if ('cover' in d) { localStorage.setItem(coverKey,d.cover); dialog.close(); homeSignature=''; return render(); }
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
    if ('close' in d) return dialog.close();
    if ('remove' in d) {
      const [item]=draft.items.splice(Number(d.remove),1);
      if(item.url) URL.revokeObjectURL(item.url);
      return previewDraft();
    }
    if ('first' in d) { draft.items.unshift(...draft.items.splice(Number(d.first),1));return previewDraft(); }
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
  function init() {
    if(ready) return;
    ready=true;
    for(const el of [$('#todayCover'),$('#recentStories'),$('#memories'),dialog,viewer]) el.addEventListener('click', e=>{
      try {click(e);} catch(error) { alert(error.message); }
    });
    $('#timeFilter').onchange=e=>{filter=e.target.value;recycle=false;render();};
    $('#timeYear').onchange=e=>{year=e.target.value;recycle=false;render();};
    dialog.oncancel=e=>{if(draft?.busy)e.preventDefault();};
    dialog.onclose=()=>{
      if(dialog.open) return;
      draft?.items.forEach(item=>{if(item.url)URL.revokeObjectURL(item.url);});
      draft=null; detailId=''; replace(dialog,'');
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
        lastSignature=homeSignature='';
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
