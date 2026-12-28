(() => {
  const config = window.OURS_CONFIG;
  const store = window.OURS_STORE;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const todayISO = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };
  const parseDate = (value) => {
    const [year, month, day] = String(value).split('-').map(Number);
    return new Date(year, month - 1, day);
  };
  const dateSerial = (date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
  const dayDiff = (a, b) => dateSerial(a) - dateSerial(b);
  const formatDate = (date) => new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(date);
  const uid = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const dialogFocus = new WeakMap();
  const dialogCloseTimers = new WeakMap();


  function toast(message) {
    window.OURS_APP?.showToast(message);
  }

  function openDialog(layer, panel) {
    clearTimeout(dialogCloseTimers.get(layer));
    dialogFocus.set(layer, document.activeElement);
    layer.hidden = false;
    layer.classList.add('is-opening');
    document.body.classList.add('modal-open');
    window.requestAnimationFrame(() => {
      if (!layer.classList.contains('is-opening')) return;
      layer.classList.replace('is-opening', 'is-open');
      panel.classList.add('is-open');
      panel.setAttribute('aria-hidden', 'false');
      panel.querySelector('.close-button, button, input, textarea')?.focus({ preventScroll: true });
    });
  }

  function closeDialog(layer, panel) {
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    layer.classList.remove('is-open', 'is-opening');
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    const target = dialogFocus.get(layer);
    dialogCloseTimers.set(layer, window.setTimeout(() => {
      layer.hidden = true;
      if (!document.body.classList.contains('modal-open')) target?.focus?.({ preventScroll: true });
    }, reducedMotion ? 0 : 320));
  }

  const dailyQuotes = [
    '今天也想和你一起吃很多很多顿饭。',
    '再普通的一天，有你就不普通。',
    '想把今天存起来，和你以后再慢慢翻看。',
    '喜欢不是一件大事，是每天都有你。',
    '如果日子有味道，今天应该是甜的。',
    '想和你把很多个“下次”变成“已经去过”。',
    '今天也认真喜欢你，没有偷懒。',
    '生活没有滤镜的时候，你是我最想拍下来的部分。',
    '愿我们吵完架以后，还是想坐在同一张桌边。',
    '想和你分享的不只是开心，还有一整天的小事。',
    '爱是记得你不吃什么，也记得你最近想吃什么。',
    '不管今天怎么样，回家以后都有人站在你这边。'
  ];

  function updateRelationshipExtras() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if(!config.relationshipStart) return;
    const start = parseDate(config.relationshipStart);
    const days = Math.max(1, dayDiff(today, start) + 1);
    let anniversary = new Date(today.getFullYear(), start.getMonth(), start.getDate());
    if (anniversary < today) anniversary = new Date(today.getFullYear() + 1, start.getMonth(), start.getDate());
    const nextAnniversary = Math.max(0, dayDiff(anniversary, today));
    const nextDays = $('#nextAnniversaryDays');
    const caption = $('#anniversaryCaption');
    if (nextDays) nextDays.textContent = String(nextAnniversary);
    if (caption) {
      const milestones = { 100: '第 100 天', 365: '一周年', 520: '第 520 天', 1000: '第 1000 天', 1314: '第 1314 天' };
      caption.textContent = milestones[days] ? `${milestones[days]} · 今天值得庆祝` : `下一次纪念日 · ${formatDate(anniversary)}`;
    }
    const quoteIndex = dayDiff(today, new Date(2025, 0, 1)) % dailyQuotes.length;
    const quote = $('#dailyNoteText');
    const quoteDate = $('#dailyNoteDate');
    if (quote) quote.textContent = dailyQuotes[Math.abs(quoteIndex)];
    if (quoteDate) quoteDate.textContent = formatDate(today);
    if ($('#ritualDaysNumber')) $('#ritualDaysNumber').textContent = String(days);
    if ($('#ritualBirthdayDays')) $('#ritualBirthdayDays').textContent = $('#birthdayDays')?.textContent || '—';
    if ($('#ritualBirthdayDateLabel')) $('#ritualBirthdayDateLabel').textContent = $('#birthdayDateLabel')?.textContent || '生日倒计时';
    renderNextMeeting();
  }
  let nextMeeting = store.getJSON('ours-next-meeting-v1', null);

  function refreshNextMeeting() {
    nextMeeting = store.getJSON('ours-next-meeting-v1', null);
    renderNextMeeting();
  }

  function renderNextMeeting() {
    const days = $('#nextMeetingDays');
    const label = $('#nextMeetingLabel');
    if (!days || !label) return;
    if (!nextMeeting) {
      days.textContent = '—';
      label.innerHTML = '<button id="setNextMeeting" type="button">设置见面的日子</button>';
      $('#setNextMeeting')?.addEventListener('click', openMeetingDialog);
      return;
    }
    const date = parseDate(nextMeeting);
    const remaining = dayDiff(date, new Date());
    days.textContent = remaining >= 0 ? String(remaining) : '—';
    label.innerHTML = remaining >= 0
      ? `${formatDate(date)} · ${remaining === 0 ? '就是今天' : `再过 ${remaining} 天`} <button id="setNextMeeting" type="button">修改</button>`
      : `${formatDate(date)} 已经过去 <button id="setNextMeeting" type="button">设置新的日期</button>`;
    $('#setNextMeeting')?.addEventListener('click', openMeetingDialog);
  }

  function openMeetingDialog() {
    $('#meetingDate').value = nextMeeting || '';
    openDialog($('#meetingLayer'), $('.mini-dialog'));
  }

  function bindMeeting() {
    $('#meetingForm').addEventListener('submit', (event) => {
      event.preventDefault();
      const value = $('#meetingDate').value;
      if (!value) return;
      nextMeeting = value;
      store.setJSON('ours-next-meeting-v1', value);
      renderNextMeeting();
      closeDialog($('#meetingLayer'), $('.mini-dialog'));
      toast('见面日期已经记下。');
    });
    $('#clearMeeting').addEventListener('click', () => {
      nextMeeting = null;
      window.OURS_DEVICE.removeItem('ours-next-meeting-v1');
      renderNextMeeting();
      closeDialog($('#meetingLayer'), $('.mini-dialog'));
      toast('见面日期已清除。');
    });
    $('#closeMeeting').addEventListener('click', () => closeDialog($('#meetingLayer'), $('.mini-dialog')));
    $('#meetingBackdrop').addEventListener('click', () => closeDialog($('#meetingLayer'), $('.mini-dialog')));
  }

  let dailyNotes = store.getJSON('ours-daily-notes-v1', []);
  if (!Array.isArray(dailyNotes)) dailyNotes = [];

  const DIARY_DRAFT_KEY = 'ours-diary-drafts-v1';
  let editingDailyNoteId = null;
  let originalNoteVersion = '';
  let dailyDraftTimer = 0;

  function writeDiaryDraft() {
    const text = $('#dailyNoteInput').value;
    const replyTo=$('#replyContext').dataset.id || '';
    const date = $('#dailyNoteEntryDate').value || todayISO();
    const status = $('#dailyDraftStatus');
    if (!text.trim()) {
      store.setJSON(DIARY_DRAFT_KEY, []);
      if (status) status.textContent = '';
      return;
    }
    if (!store.setJSON(DIARY_DRAFT_KEY, [{ date, text, replyTo, editingDailyNoteId, originalNoteVersion, updatedAt: new Date().toISOString() }])) { if(status) status.textContent='草稿没能保存，请先复制文字'; return; }
    if (status) status.textContent = `草稿仅存本机 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
  }

  function restoreDiaryDraft() {
    const drafts = store.getJSON(DIARY_DRAFT_KEY, []);
    const draft = Array.isArray(drafts) ? drafts[0] : null;
    if (!draft?.text) return;
    const original = dailyNotes.find(n=>n.id===draft.editingDailyNoteId);
    if (draft.editingDailyNoteId && editableNote(original)){
      originalNoteVersion=draft.originalNoteVersion || original.updatedAt || original.createdAt || '';
      editingDailyNoteId=draft.editingDailyNoteId;
      $('#cancelNoteEdit').hidden=false;
    }
    showReply(draft.replyTo);
    $('#dailyNoteInput').value = draft.text;
    $('#dailyNoteEntryDate').value = draft.date || todayISO();
    const status = $('#dailyDraftStatus');
    if (status) status.textContent = '已恢复上次未保存的草稿。';
  }

  const editableNote = n => {
    const auth = window.OURS_CLOUD?.getAuth?.();
    if (!n) return false;
    if (n.by === 'local') return !auth?.couple?.id || n.pendingAuthor === true;
    return Boolean(auth?.authenticated && n.by && n.by === auth.couple?.role);
  };
  const noteDelivery = n => window.OURS_CLOUD?.noteState?.(n) || '仅本机';
  const foldedIds = () => new Set(store.getJSON('ours-folded-notes', []));
  let lastSavedNoteId = '';
  function updateNoteState() {
    const byId = new Map(dailyNotes.map(n => [n.id,n]));
    for (const status of $$('#dailyNotesList [data-delivery]')) {
      const n = byId.get(status.dataset.delivery);
      if (!n) continue;
      const state = noteDelivery(n);
      const action = state.includes('重试') || state === '待手动同步' ? 'sync'
        : state.includes('暂停') || state.includes('确认') ? 'review' : '';
      status.textContent = state;
      status.dataset.noteAction = action;
      status.disabled = !action;
    }
    const last = byId.get(lastSavedNoteId);
    if (last && !$('#dailyNoteInput').value && !editingDailyNoteId) {
      const label = noteDelivery(last);
      $('#dailyDraftStatus').textContent = label === '仅本机' ? '已保存在这台设备' : label;
    }
  }
  function renderDailyNotes() {
    const list = $('#dailyNotesList');
    if (!list) return;
    const sorted = [...dailyNotes].sort((a,b)=>String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
    const folded=foldedIds();
    const byId = new Map(dailyNotes.map(n=>[n.id,n]));
    $('#dailyNotesCount').textContent = String(sorted.length);
    const copies = store.getJSON('ours-private-note-copies', []);
    const recovery = copies?.length ? `<details class="note-recovery"><summary>保留的文字 · 仅本机（${copies.length}）</summary>
      <small>这里保存了过期修改或备份里已撤回的内容，不会发送给对方。</small>
      ${copies.map(n=>`<p>${escapeHTML(n.text)}</p>`).join('')}</details>` : '';
    list.innerHTML = recovery + (sorted.length ? sorted.map(note => {
      const mine=editableNote(note);
      const foldedHere=!mine && folded.has(note.id);
      const identified=['owner','member'].includes(note.by);
      const name = identified ? window.OURS_NAMES.name(note.by) : mine ? '我' : '旧留言';
      const source = note.replyTo && byId.get(note.replyTo);
      return `<article class="daily-note-item" data-mine="${mine}" data-note-id="${escapeHTML(note.id)}">
        <div class="note-meta"><time datetime="${escapeHTML(note.date)}">${escapeHTML(name)} · ${escapeHTML(note.date)}</time>
        ${mine ? `<button type="button" class="note-state" data-delivery="${escapeHTML(note.id)}" disabled></button>` : ''}</div>
        ${foldedHere ? '' : `${note.replyTo?`<blockquote>${escapeHTML(folded.has(note.replyTo) ? '原留言已折叠' : source?.text?.slice(0,55)||'原留言已移除')}</blockquote>`:''}
          <p>${escapeHTML(note.text)}</p>`}
        <div class="daily-note-actions">
          ${foldedHere ? '' : '<button type="button" data-reply>回复</button>'}
          ${mine ? `<button type="button" data-note-edit="${escapeHTML(note.id)}">编辑</button>
            <button type="button" data-note-delete="${escapeHTML(note.id)}">撤回</button>`
            : `${!foldedHere&&!identified?'<button type="button" data-note-copy>另存为草稿</button>':''}
              <button type="button" data-note-fold>${foldedHere?'在本机展开':'折叠'}</button>`}
        </div></article>`;
    }).join('') : '<div class="shopping-empty">还没有写下今天的心里话。</div>');
    updateNoteState();
  }
  document.addEventListener('ours:notes-reconciled',()=>{
    dailyNotes=store.getJSON('ours-daily-notes-v1', []);
    renderDailyNotes();
  });
  document.addEventListener('ours:sync-state',updateNoteState);
  window.addEventListener('ours:cloud-session-changed',renderDailyNotes);
  window.addEventListener('online',updateNoteState);
  window.addEventListener('offline',updateNoteState);

  document.addEventListener('ours:focus-note', (event) => {
    const noteId = event.detail?.id;
    if (!noteId) return;
    window.OURS_APP_SHELL?.navigate('memories', 'daily', { focus: false });
    window.setTimeout(() => {
      const item = document.querySelector(`[data-note-id="${CSS.escape(noteId)}"]`);
      if (!item) { toast('这条留言已不存在，或当前账号没有访问权限。'); return; }
      item.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'center' });
      item.classList.add('is-search-target');
      window.setTimeout(() => item.classList.remove('is-search-target'), 1800);
    }, 320);
  });

  function showReply(id) {
    const target=dailyNotes.find(n=>n.id===id);
    const context=$('#replyContext');
    $('#dailyNoteForm button[type="submit"]').textContent=editingDailyNoteId?'更新心里话':target?'保存回复':'保存心里话';
    context.hidden=!target;
    context.dataset.id=target?.id || '';
    context.textContent=target?'回复「'+target.text.slice(0,32)+'」　×':'';
  }
  function clearNoteEditor() {
    window.clearTimeout(dailyDraftTimer);
    dailyDraftTimer=0;
    editingDailyNoteId=null;
    originalNoteVersion='';
    lastSavedNoteId='';
    $('#cancelNoteEdit').hidden=true;
    $('#dailyNoteInput').value='';
    $('#dailyNoteEntryDate').value=todayISO();
    $('#dailyDraftStatus').textContent='';
    showReply();
    store.setJSON(DIARY_DRAFT_KEY,[]);
  }

  function bindDailyNotes() {
    $('#cancelNoteEdit').onclick=()=>{
      const note=dailyNotes.find(n=>n.id===editingDailyNoteId);
      if (note && (note.text!==$('#dailyNoteInput').value || note.date!==$('#dailyNoteEntryDate').value) &&
          !confirm('放弃这次修改？原来的心里话会保留。')) return;
      clearNoteEditor();
      $('#dailyNoteInput').focus();
    };
    $('#replyContext').onclick=()=>{showReply();writeDiaryDraft();};
    $('#dailyNoteEntryDate').value = todayISO();
    restoreDiaryDraft();
    $('#dailyNoteEntryDate').addEventListener('change',writeDiaryDraft);
    window.addEventListener('pagehide',()=>{if(dailyDraftTimer)writeDiaryDraft();});
    $('#dailyNoteInput').addEventListener('input', () => {
      lastSavedNoteId='';
      const status = $('#dailyDraftStatus');
      if (status) status.textContent = '正在保存草稿…';
      window.clearTimeout(dailyDraftTimer);
      dailyDraftTimer = window.setTimeout(writeDiaryDraft, 450);
    });
    $('#dailyNoteForm').addEventListener('submit', (event) => {
      event.preventDefault();
      const text = $('#dailyNoteInput').value.trim();
      if (!text) return;
      const previousNotes=dailyNotes.map(n=>({...n}));
      const existing = dailyNotes.find((note) => note.id === editingDailyNoteId);
      if (editingDailyNoteId && (!editableNote(existing) || originalNoteVersion !== (existing.updatedAt || existing.createdAt || ''))) {
        editingDailyNoteId=null;
        originalNoteVersion='';
        $('#cancelNoteEdit').hidden=true;
        showReply();
        writeDiaryDraft();
        $('#dailyDraftStatus').textContent='原留言有变化。文字已留作草稿，可另存一条。';
        return;
      }
      if (existing) {
        existing.text = text;
        existing.date = $('#dailyNoteEntryDate').value || todayISO();
        existing.updatedAt = new Date().toISOString();
      } else {
        const auth=window.OURS_CLOUD?.getAuth?.();
        const by=auth?.authenticated && auth.couple?.role || 'local';
        const now=new Date().toISOString();
        dailyNotes.push({ id:uid('note'), replyTo:$('#replyContext').dataset.id || '', by,
          ...(by==='local'?{pendingAuthor:true}:{}), date:$('#dailyNoteEntryDate').value || todayISO(), text, createdAt:now, updatedAt:now });
      }
      if (!store.setJSON('ours-daily-notes-v1', dailyNotes)) {
        dailyNotes=previousNotes;
        toast('保存失败，请检查浏览器存储空间。');
        return;
      }
      clearNoteEditor();
      lastSavedNoteId=(existing || dailyNotes.at(-1)).id;
      renderDailyNotes();
      document.dispatchEvent(new CustomEvent('ours:data-changed'));
      window.OURS_FEEDBACK?.saved($('#dailyNoteForm button[type=submit]'));
    });
    $('#dailyNotesList').addEventListener('click', (event) => {
      const item = event.target.closest('[data-note-id]');
      if (!item) return;
      const note = dailyNotes.find((entry) => entry.id === item.dataset.noteId);
      if (!note) return;
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.noteAction === 'review') return window.OURS_APP_SHELL.navigate('us','cloudSync');
      if (button.dataset.noteAction === 'sync') return window.OURS_CLOUD?.syncNow({manual:true});
      if (button.hasAttribute('data-note-fold')) {
        const folded = foldedIds();
        if (!folded.delete(note.id)) folded.add(note.id);
        if (!store.setJSON('ours-folded-notes',[...folded])) return toast('本机暂时无法保存折叠状态。');
        renderDailyNotes();
        return;
      }
      if (button.matches('[data-note-edit],[data-note-delete]') && !editableNote(note)) return toast('只有原作者可以改写或撤回。');
      if (button.matches('[data-reply],[data-note-edit],[data-note-copy]')) {
        if($('#dailyNoteInput').value.trim() && !confirm('替换正在写的草稿？')) return;
        clearNoteEditor();
        if(event.target.closest('[data-reply]')){
          showReply(note.id);
        } else if (button.hasAttribute('data-note-copy')) {
          $('#dailyNoteInput').value=note.text;
          writeDiaryDraft();
        } else {
          editingDailyNoteId = note.id;
          originalNoteVersion=note.updatedAt || note.createdAt || '';
          $('#cancelNoteEdit').hidden=false;
          $('#dailyNoteInput').value=note.text;
          $('#dailyNoteEntryDate').value=note.date;
          showReply();
        }
        $('#dailyNoteInput').focus({preventScroll:true});
        $('#dailyNoteForm').scrollIntoView({block:'center',behavior:'instant'});
        return;
      }
      if (event.target.closest('[data-note-delete]')) {
        if (!window.confirm('撤回这条心里话？已经同步的原文也会在下次同步时移除。')) return;
        const remaining=dailyNotes.filter(entry=>entry.id!==note.id);
        if(!store.setJSON('ours-daily-notes-v1',remaining)) return toast('删除失败，请检查本机存储空间。');
        dailyNotes=remaining;
        if(editingDailyNoteId===note.id) clearNoteEditor();
        if($('#replyContext').dataset.id===note.id){showReply();writeDiaryDraft();}
        renderDailyNotes();
        document.dispatchEvent(new CustomEvent('ours:data-changed'));
      }
    });
  }
  const WISH_KEY = 'ours-supper-wishes-v2';
  let wishes = store.getJSON(WISH_KEY, null);
  if (!Array.isArray(wishes)) {
    wishes = config.wishes.map((wish) => ({
      ...wish, done: false, date: '', note: '', createdAt: todayISO(), completedAt: null,
    }));
  } else {
    wishes = wishes.filter((wish) => wish && wish.id && wish.title).map((wish) => ({
      ...wish,
      done: Boolean(wish.done),
      date: wish.date || '',
      note: wish.note || '',
      createdAt: wish.createdAt || '',
      completedAt: wish.completedAt || null,
    }));
  }

  function saveWishes() {
    return store.setJSON(WISH_KEY, wishes);
  }

  function renderWishes() {
    const list = $('#wishList');
    if (!list) return;
    const complete = wishes.filter((wish) => wish.done).length;
    $('#wishProgress').textContent = `${String(complete).padStart(2, '0')} / ${String(wishes.length).padStart(2, '0')}`;
    $('#wishBar').style.width = `${wishes.length ? complete / wishes.length * 100 : 0}%`;
    list.innerHTML = wishes.map((wish) => `
      <div class="wish-item ${wish.done ? 'is-done' : ''}" data-wish-id="${escapeHTML(wish.id)}">
        <button type="button" aria-label="${escapeHTML(wish.title)}，${wish.done ? '标记为未完成' : '标记为已完成'}" aria-pressed="${!!wish.done}"><span>✓</span></button>
        <div><p>${escapeHTML(wish.title)}</p><div class="wish-meta">${wish.date ? `<time>${escapeHTML(wish.date)}</time>` : ''}${wish.note ? `<span>${escapeHTML(wish.note)}</span>` : ''}${wish.completedAt ? `<span>完成于 ${escapeHTML(wish.completedAt)}</span>` : ''}</div>${wish.done ? `<button class="wish-memory-button" type="button" data-wish-memory="${escapeHTML(wish.id)}">${wish.memoryId ? '查看纪念' : '留下纪念'}</button>` : `<button class="wish-plan-button" data-join-wish aria-pressed="${!!wish.interest?.[window.OURS_NAMES.role()]}" type="button">${wish.interest?.[window.OURS_NAMES.role()]?'♥ 我想去':'♡ 我也想去'}</button>${wish.interest?.[window.OURS_NAMES.role()==='owner'?'member':'owner']?`<small class="also">${escapeHTML(window.OURS_NAMES.other())}也想去</small>`:''}<button class="wish-plan-button" type="button" data-wish-plan="${escapeHTML(wish.id)}">约时间</button><button class="wish-plan-button" type="button" data-wish-todo="${escapeHTML(wish.id)}">加入待办</button>`}</div>
        <small>${wish.done ? 'DONE' : 'TO DO'}</small>
      </div>
    `).join('');
  }

  function addWish(title, note = '', date = '') {
    if (!title) return false;
    wishes.unshift({ id: uid('wish'), title, note, date, done: false, createdAt: todayISO(), completedAt: null });
    if (!saveWishes()) {
      wishes.shift();
      toast('愿望保存失败，请检查浏览器存储空间。');
      return false;
    }
    renderWishes();
    document.dispatchEvent(new CustomEvent('ours:data-changed'));
    toast('已经放进共同愿望。');
    return true;
  }

  function bindWishesEnhanced() {
    const list = $('#wishList');
    const form = $('#wishForm');
    const toggle=$('#writeWish');
    toggle.addEventListener('click',()=>{
      form.hidden=!form.hidden;
      toggle.setAttribute('aria-expanded',String(!form.hidden));
      toggle.textContent=form.hidden?'＋ 添加愿望':'收起';
      if(!form.hidden) $('#wishInput').focus({preventScroll:true});
    });
    list.addEventListener('click', (event) => {
      const item = event.target.closest('[data-wish-id]');
      if (!item || !event.target.closest('button')) return;
      const wish = wishes.find((entry) => entry.id === item.dataset.wishId);
      if (!wish) return;
      if(event.target.closest('[data-join-wish]')){
        const who=window.OURS_NAMES.role(), old=wish.interest;
        wish.interest={...old,[who]:!old?.[who]};
        if(!saveWishes()){wish.interest=old;return toast('愿望没有保存');}
        renderWishes();
        document.dispatchEvent(new CustomEvent('ours:data-changed'));
        return;
      }
      const todoButton = event.target.closest('[data-wish-todo]');
      if (todoButton) {
        document.dispatchEvent(new CustomEvent('ours:add-todo-from-wish', { detail: { id: wish.id } }));
        return;
      }
      const planButton = event.target.closest('[data-wish-plan]');
      if (planButton) {
        document.dispatchEvent(new CustomEvent('ours:plan-wish', { detail: { id: wish.id } }));
        return;
      }
      const memoryButton = event.target.closest('[data-wish-memory]');
      if (memoryButton) {
        if (wish.memoryId) openMemoryById(wish.memoryId);
        else document.dispatchEvent(new CustomEvent('ours:wish-memory', { detail: { id: wish.id } }));
        return;
      }
      const previous = { done: wish.done, completedAt: wish.completedAt, memoryId: wish.memoryId };
      wish.done = !wish.done;
      wish.completedAt = wish.done ? todayISO() : null;
      if (!wish.done) wish.memoryId = '';
      if (!saveWishes()) {
        Object.assign(wish, previous);
        toast('愿望状态保存失败，请检查浏览器存储空间。');
        return;
      }
      renderWishes();
      document.dispatchEvent(new CustomEvent('ours:data-changed'));
      if (wish.done) {
        window.requestAnimationFrame(() => {
          const updated = $(`[data-wish-id="${CSS.escape(wish.id)}"]`);
          if (!updated) return;
          updated.classList.add('is-just-completed');
          window.setTimeout(() => updated.classList.remove('is-just-completed'), 700);
        });
        window.OURS_FEEDBACK?.pulse('done');
      }
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const title = $('#wishInput').value.trim();
      if (!title) return;
      if (!addWish(title, $('#wishNote').value.trim(), $('#wishDate').value)) return;
      $('#wishInput').value = '';
      $('#wishNote').value = '';
      $('#wishDate').value = '';
      toggle.click();
      list.querySelector('button')?.focus({preventScroll:true});
    });
    renderWishes();
  }
  const { all: getAllMemories, cover: memoryImage, show: openMemoryById,
    edit: openMemoryEditor, render: renderMemories } = window.OURS_TIME;

  const COOKING_KEY = 'ours-cooking-v1';
  let cooking = store.getJSON(COOKING_KEY, {});
  if (!cooking || typeof cooking !== 'object') cooking = {};
  const statusLabels = { want: '还没学', practice: '正在练习', done: '我学会啦' };

  function allDishes() {
    return window.OURS_APP?.getAllDishes?.() || [...config.menu, ...(window.OURS_EXTRA_MENU || [])];
  }

  function dishState(id) {
    if (!cooking[id]) cooking[id] = { status: 'want', favorite: false, craving: false, plannedDate: '', steps: {}, logs: [] };
    if (!cooking[id].steps) cooking[id].steps = {};
    if (!Array.isArray(cooking[id].logs)) cooking[id].logs = [];
    return cooking[id];
  }

  function saveCooking() {
    const saved = store.setJSON(COOKING_KEY, cooking);
    if (saved) document.dispatchEvent(new CustomEvent('ours:cooking-changed'));
    return saved;
  }

  function decorateDishCards() {
    $$('.dish-card').forEach((card) => {
      const id = card.dataset.dishId;
      const state = dishState(id);
      card.classList.toggle('is-favorite', Boolean(state.favorite));
      card.querySelector('.dish-heart')?.setAttribute('aria-pressed',String(Boolean(state.craving)));
      const copy = card.querySelector('.dish-copy');
      const foot = copy?.querySelector('.dish-foot');
      if (!copy || !foot) return;
      const label = state.plannedDate ? '计划 ' + state.plannedDate : state.favorite ? '常吃的菜' :
        state.status === 'done' ? '拿手菜' : state.status === 'practice' ? '练习中' : '';
      const tag = copy.querySelector('.dish-status-row');
      if (!label) { tag?.remove(); return; }
      const row = tag || document.createElement('span');
      if (row.textContent !== label) row.textContent = label;
      if (!tag) {
        row.className = 'dish-status-row';
        foot.before(row);
      }
    });
  }

  function renderCookingDashboard() {
    const dishes = allDishes();
    const counts = { want: 0, practice: 0, done: 0 };
    dishes.forEach((dish) => { counts[dishState(dish.id).status] += 1; });
    $('#cookWantCount').textContent = String(counts.want);
    $('#cookPracticeCount').textContent = String(counts.practice);
    $('#cookDoneCount').textContent = String(counts.done);
    const logs = dishes.flatMap((dish) => dishState(dish.id).logs.map((log) => ({ ...log, dish }))).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    if (logs.length) {
      $('#lastCookedDish').textContent = logs[0].dish.name;
      $('#lastCookedDate').textContent = `${logs[0].date} · ${logs[0].rating} 分`;
    } else {
      $('#lastCookedDish').textContent = '还没有记录';
      $('#lastCookedDate').textContent = '从第一道菜开始';
    }
  }
  function renderDishCookingPanel(id) {
    const dish = allDishes().find((item) => item.id === id);
    if (!dish) return;
    const state = dishState(id);
    $('#dishLearningStatus').value = state.status;
    const favoriteButton = $('#toggleDishFavorite');
    favoriteButton.classList.toggle('is-favorite', state.favorite);
    favoriteButton.innerHTML = state.favorite ? '<span>♥</span> 常吃的菜' : '<span>♡</span> 设为常吃';
    const cravingButton = $('#toggleDishCraving');
    cravingButton.classList.toggle('dish-craving-label', Boolean(state.craving));
    cravingButton.setAttribute('aria-pressed',String(Boolean(state.craving)));
    cravingButton.innerHTML = state.craving ? '<span>♥</span> 想吃' : '<span>♡</span> 想吃';
    $('#dishPlannedDate').value = state.plannedDate || '';
    $('#dishModalSteps').innerHTML = dish.steps.map((step, index) => `
      <li class="${state.steps[index] ? 'is-checked' : ''}"><label><input type="checkbox" data-step-index="${index}" ${state.steps[index] ? 'checked' : ''} /><span>${escapeHTML(step)}</span></label></li>`).join('');
    updateCookProgress(dish);
  }
  function updateCookProgress(dish) {
    const state = dishState(dish.id);
    const total = dish.steps.length;
    const done = Object.values(state.steps).filter(Boolean).length;
    $('#cookStepProgress').textContent = `${done} / ${total} 步`;
    const allDone = total > 0 && done === total;
    $('#cookingJournal').hidden = !allDone;
    if (allDone && state.status === 'want') {
      state.status = 'practice';
      $('#dishLearningStatus').value = 'practice';
      saveCooking();
      decorateDishCards();
      renderCookingDashboard();
    }
  }
  function toggleCraving(id) {
    if (!id) return;
    const state = dishState(id);
    state.craving = !state.craving;
    if (!saveCooking()) {
      state.craving = !state.craving;
      return toast('想吃清单未保存，请检查设备空间。');
    }
    if ($('#dishModalTitle').dataset.dishId === id && !$('#dishLayer').hidden) renderDishCookingPanel(id);
    decorateDishCards();
    window.OURS_APP.filterDishes();
  }
  function bindCooking() {
    $('#dishPlannedDate').addEventListener('change',event=>{
      const id = $('#dishModalTitle').dataset.dishId;
      if (!id) return;
      const state = dishState(id), old = state.plannedDate;
      state.plannedDate = event.target.value;
      if (!saveCooking()) {
        event.target.value = state.plannedDate = old || '';
        return toast('日期未保存，请检查设备空间。');
      }
      decorateDishCards();
    });
    $('#toggleDishCraving').addEventListener('click', () => toggleCraving($('#dishModalTitle').dataset.dishId));
    document.addEventListener('ours:dishes-rendered', () => { decorateDishCards(); renderCookingDashboard(); });
    document.addEventListener('ours:dish-opened', (event) => renderDishCookingPanel(event.detail.id));
    $('#dishLearningStatus').addEventListener('change', (event) => {
      const id = $('#dishModalTitle').dataset.dishId;
      if (!id) return;
      const state = dishState(id);
      state.status = event.target.value;
      saveCooking();
      decorateDishCards();
      renderCookingDashboard();
      toast('学习状态已更新。');
    });
    $('#toggleDishFavorite').addEventListener('click', () => {
      const id = $('#dishModalTitle').dataset.dishId;
      if (!id) return;
      const state = dishState(id);
      state.favorite = !state.favorite;
      saveCooking();
      renderDishCookingPanel(id);
      decorateDishCards();
      toast(state.favorite ? '已经标记为常吃的菜。' : '已取消常吃的菜标记。');
    });    $('#dishModalSteps').addEventListener('change', (event) => {
      const checkbox = event.target.closest('input[data-step-index]');
      const id = $('#dishModalTitle').dataset.dishId;
      if (!checkbox || !id) return;
      const dish = allDishes().find((item) => item.id === id);
      const state = dishState(id);
      state.steps[checkbox.dataset.stepIndex] = checkbox.checked;
      checkbox.closest('li')?.classList.toggle('is-checked', checkbox.checked);
      saveCooking();
      updateCookProgress(dish);
      decorateDishCards();
      renderCookingDashboard();
    });
    $('#startCooking').addEventListener('click', () => {
      const id = $('#dishModalTitle').dataset.dishId;
      if (!id) return;
      const state = dishState(id);
      state.status = 'practice';
      saveCooking();
      document.dispatchEvent(new CustomEvent('ours:start-cooking', { detail: { id } }));
    });    $('#resetCookingSteps').addEventListener('click', () => {
      const id = $('#dishModalTitle').dataset.dishId;
      if (!id) return;
      dishState(id).steps = {};
      saveCooking();
      renderDishCookingPanel(id);
    });    $('#finishCooking').addEventListener('click', () => {
      const id = $('#dishModalTitle').dataset.dishId;
      if (!id) return;
      const dish = allDishes().find((item) => item.id === id);
      const state = dishState(id);
      const completed = Object.values(state.steps).filter(Boolean).length;
      if (completed !== dish.steps.length) {
        toast('先把所有步骤勾完，再来记录这次做菜。');
        return;
      }
      state.status = 'done';
      state.logs.unshift({ date: todayISO(), rating: Number($('#cookingRating').value), notes: $('#cookingNotes').value.trim() });
      state.steps = {};
      saveCooking();
      $('#cookingNotes').value = '';
      renderDishCookingPanel(id);
      decorateDishCards();
      renderCookingDashboard();
      window.OURS_FEEDBACK?.pulse('done');
    });
  }
  const SHOPPING_KEY = 'ours-shopping-v1';
  const SHOPPING_CATEGORIES = ['蔬菜', '肉类', '蛋奶', '调味料', '主食', '其他'];
  const UNIT_PATTERN = 'kg|g|克|千克|ml|l|毫升|升|个|颗|片|根|瓣|块|只|斤|两|勺|茶匙|汤匙|杯|碗|包|袋|盒|罐|把|份';
  const CATEGORY_WORDS = {
    蔬菜: ['番茄', '西红柿', '洋葱', '葱', '姜', '蒜', '土豆', '蘑菇', '菠菜', '生菜', '香菜', '罗勒', '柠檬', '橙', '苹果', '香蕉', '西兰花', '胡萝卜', '黄瓜', '南瓜', '芹', '椒', '菜'],
    肉类: ['牛', '猪', '鸡', '鸭', '羊', '鱼', '虾', '扇贝', '培根', '火腿', '肉'],
    蛋奶: ['蛋', '奶', '黄油', '芝士', '奶酪', '酸奶', '淡奶油'],
    调味料: ['盐', '糖', '胡椒', '酱', '醋', '油', '料酒', '香料', '蜂蜜', '芥末', '咖喱', '辣椒粉', '生抽', '老抽'],
    主食: ['米', '面', '粉', '面包', '吐司', '饺', '馒头', '燕麦', '意面', '米饭'],
  };
  const unitAliases = { '克': 'g', '千克': 'kg', '毫升': 'ml', '升': 'l' };
  const compatibleUnits = {
    g: { family: 'mass', factor: 1 }, kg: { family: 'mass', factor: 1000 },
    ml: { family: 'volume', factor: 1 }, l: { family: 'volume', factor: 1000 },
  };
  let shopping = store.getJSON(SHOPPING_KEY, []);
  if (!Array.isArray(shopping)) shopping = [];

  const shoppingCategory = (name, fallback = '其他') => {
    const text = String(name || '');
    const matched = Object.entries(CATEGORY_WORDS).find(([, words]) => words.some((word) => text.includes(word)));
    return matched ? matched[0] : fallback;
  };

  const numericQuantity = (value) => {
    if (String(value).includes('/')) {
      const [top, bottom] = String(value).split('/').map(Number);
      return bottom ? top / bottom : Number(top) || 0;
    }
    return Number(value) || 0;
  };

  const parseShoppingAmount = (raw, scale = 1, categoryHint = '') => {
    const text = String(raw || '').replace(/^[\s•·*+\-]+/, '').trim();
    const endMatch = text.match(new RegExp(`^(.*?)\\s*(\\d+(?:\\.\\d+)?(?:/\\d+)?)\\s*(${UNIT_PATTERN})\\s*$`, 'i'));
    const startMatch = text.match(new RegExp(`^(\\d+(?:\\.\\d+)?(?:/\\d+)?)\\s*(${UNIT_PATTERN})\\s+(.+)$`, 'i'));
    const vagueMatch = text.match(/^(.*?)\s*(少许|适量|若干)\s*$/);
    if (endMatch) {
      const quantity = numericQuantity(endMatch[2]) * scale;
      return { name: endMatch[1].trim(), quantity: Number(quantity.toFixed(2)), unit: unitAliases[endMatch[3]] || endMatch[3], original: text, category: shoppingCategory(endMatch[1], categoryHint || '其他') };
    }
    if (startMatch) {
      const quantity = numericQuantity(startMatch[1]) * scale;
      return { name: startMatch[3].trim(), quantity: Number(quantity.toFixed(2)), unit: unitAliases[startMatch[2]] || startMatch[2], original: text, category: shoppingCategory(startMatch[3], categoryHint || '其他') };
    }
    if (vagueMatch) {
      return { name: vagueMatch[1].trim(), quantity: '', unit: vagueMatch[2], original: text, category: shoppingCategory(vagueMatch[1], categoryHint || '其他') };
    }
    return { name: text, quantity: '', unit: '', original: text, category: shoppingCategory(text, categoryHint || '其他') };
  };

  function normalizeShoppingItem(item) {
    if (!item || typeof item !== 'object') return null;
    const parsed = item.name
      ? { name: item.name, quantity: item.quantity ?? '', unit: item.unit || '', original: item.original || item.amount || '', category: SHOPPING_CATEGORIES.includes(item.category) ? item.category : shoppingCategory(item.name) }
      : parseShoppingAmount(item.amount || item.name || '');
    if (!parsed.name) return null;
    return {
      ...parsed,
      id: item.id || uid('shop'),
      checked: Boolean(item.checked),
      manual: Boolean(item.manual),
      sourceDishIds: Array.isArray(item.sourceDishIds) ? item.sourceDishIds : [],
      updatedAt: item.updatedAt || new Date().toISOString(),
    };
  }

  shopping = shopping.map(normalizeShoppingItem).filter(Boolean);

  function saveShopping() {
    return store.setJSON(SHOPPING_KEY, shopping);
  }
  function shoppingProgress() {
    const total = shopping.length;
    const done = shopping.filter((item) => item.checked).length;
    const progress = $('#shoppingProgress');
    const bar = $('#shoppingProgressBar');
    if (progress) progress.textContent = `${done} / ${total} 已买`;
    if (bar) bar.style.width = `${total ? done / total * 100 : 0}%`;
    const count = $('#shoppingCount');
    if (count) count.textContent = String(total - done);
  }

  function renderShopping() {
    const list = $('#shoppingList');
    if (!list) return;
    shoppingProgress();
    if (!shopping.length) {
      list.innerHTML = '<div class="shopping-empty">清单还是空的。可以从点菜单或本周菜单生成，也可以手动添加。</div>';
      return;
    }
    const groups = SHOPPING_CATEGORIES.map((category) => ({
      category,
      items: shopping.filter((item) => (item.category || '其他') === category),
    })).filter((group) => group.items.length);
    list.innerHTML = groups.map((group) => `
      <section class="shopping-group">
        <h3>${escapeHTML(group.category)}<span>${group.items.filter((item) => item.checked).length}/${group.items.length}</span></h3>
        ${group.items.map((item) => `
          <div class="shopping-item ${item.checked ? 'is-checked' : ''}" data-shopping-id="${escapeHTML(item.id)}">
            <button type="button" data-action="toggle" aria-label="切换购买状态">✓</button>
            <div class="shopping-item-copy">
              <strong>${escapeHTML(item.name)}</strong>
              <div class="shopping-amount"><input data-shopping-field="quantity" inputmode="decimal" value="${escapeHTML(item.quantity ?? '')}" aria-label="${escapeHTML(item.name)}数量" placeholder="数量" /><input data-shopping-field="unit" value="${escapeHTML(item.unit || '')}" aria-label="${escapeHTML(item.name)}单位" placeholder="单位" /></div>
              ${item.original && item.quantity === '' ? `<small>${escapeHTML(item.original)}</small>` : ''}
            </div>
            <button type="button" data-action="remove" aria-label="移除">×</button>
          </div>`).join('')}
      </section>`).join('');
  }

  function mergeShoppingIngredients(ingredients, previous = shopping) {
    const previousByName = new Map(previous.map((item) => [item.name.trim().toLowerCase(), item]));
    const merged = new Map();
    ingredients.forEach((item) => {
      const key = item.name.trim().toLowerCase();
      if (!key) return;
      if (!merged.has(key)) {
        merged.set(key, { ...item, sourceDishIds: [...new Set(item.sourceDishIds || [])], originals: new Set(item.original ? [item.original] : []) });
        return;
      }
      const existing = merged.get(key);
      const a = compatibleUnits[existing.unit];
      const b = compatibleUnits[item.unit];
      if (existing.quantity !== '' && item.quantity !== '' && ((a && b && a.family === b.family) || existing.unit === item.unit)) {
        const existingValue = Number(existing.quantity) * (a?.factor || 1);
        const incomingValue = Number(item.quantity) * (b?.factor || 1);
        const baseUnit = a?.family === 'mass' ? 'g' : a?.family === 'volume' ? 'ml' : existing.unit;
        const total = (existingValue + incomingValue) / (compatibleUnits[baseUnit]?.factor || 1);
        existing.quantity = Number(total.toFixed(2));
        existing.unit = baseUnit;
      } else {
        existing.quantity = '';
        existing.unit = '';
      }
      (item.original ? [item.original] : []).forEach((value) => existing.originals.add(value));
      existing.sourceDishIds.push(...(item.sourceDishIds || []));
    });
    return Array.from(merged.values()).map((item) => {
      const previousItem = previousByName.get(item.name.trim().toLowerCase());
      return {
        id: previousItem?.id || uid('shop'),
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        original: item.quantity === '' ? [...item.originals].join(' + ') : '',
        category: item.category || shoppingCategory(item.name),
        checked: Boolean(previousItem?.checked && previousItem.unit === item.unit && previousItem.quantity === item.quantity && (item.quantity !== '' || previousItem.original === [...item.originals].join(' + '))),
        manual: false,
        sourceDishIds: [...new Set(item.sourceDishIds)],
        updatedAt: new Date().toISOString(),
      };
    });
  }

  function generateShoppingFromSelections(selections) {
    const dishes = allDishes();
    const ingredients = [];
    selections.forEach((selection) => {
      if (selection?.ingredients) {
        selection.ingredients.forEach((raw) => {
          const parsed = parseShoppingAmount(raw, 1, selection.category);
          parsed.sourceDishIds = [selection.id || 'temporary'];
          ingredients.push(parsed);
        });
        return;
      }
      const dish = dishes.find((item) => item.id === selection.dishId);
      if (!dish) return;
      const baseServings = Math.max(1, Number(String(dish.serves || '2').replace(/[^0-9.]/g, '')) || 2);
      const servings = Math.max(1, Number(selection.servings) || baseServings);
      dish.ingredients.forEach((raw) => {
        const parsed = parseShoppingAmount(raw, servings / baseServings, SHOPPING_CATEGORIES.includes(dish.category) ? dish.category : '其他');
        parsed.sourceDishIds = [dish.id];
        ingredients.push(parsed);
      });
    });
    const previousManual = shopping.filter((item) => item.manual);
    const previousAutomatic = shopping.filter((item) => !item.manual);
    const generated = mergeShoppingIngredients(ingredients, previousAutomatic);
    const removed = previousAutomatic.filter(old => !generated.some(row=>row.id===old.id));
    const previous = shopping;
    if (removed.length && !confirm('新菜单没有用到'+removed.map(r=>r.name).join('、')+'。替换原菜单的这些食材？手动添加的项目会保留。')) return false;
    shopping = [...previousManual, ...generated];
    if (!saveShopping()) {
      shopping = previous;
      toast('采购清单保存失败，请检查浏览器存储空间。');
      return false;
    }
    renderShopping();
    toast(`食材已经汇总，共 ${shopping.length} 项。`);
    return true;
  }

  function generateShoppingFromCart() {
    const cart = window.OURS_APP?.getCart?.() || {};
    let selections = Object.entries(cart)
      .filter(([, quantity]) => Number(quantity) > 0)
      .map(([dishId, quantity]) => ({ dishId, servings: Number(quantity) * 2 }));
    if (!selections.length) {
      const order = store.getJSON('ours-supper-last-order-v2', null);
      if (Array.isArray(order?.items)) {
        const dishes = allDishes();
        selections = order.items.filter(i => dishes.some(d=>d.id===i.id))
          .map(i => ({ dishId:i.id, servings:Number(i.quantity)*2 }));
      }
    }
    if (!selections.length) {
      toast('点菜单还是空的。');
      return;
    }
    generateShoppingFromSelections(selections);
  }
  function bindShopping() {
    $('#openShopping')?.addEventListener('click', () => { renderShopping(); openDialog($('#shoppingLayer'), $('#shoppingDrawer')); });
    $('#shoppingBackdrop')?.addEventListener('click', () => closeDialog($('#shoppingLayer'), $('#shoppingDrawer')));
    $('#closeShopping')?.addEventListener('click', () => closeDialog($('#shoppingLayer'), $('#shoppingDrawer')));
    $('#buildShoppingList')?.addEventListener('click', generateShoppingFromCart);
    $('#shoppingForm')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = $('#shoppingInput').value.trim();
      if (!value) return;
      const parsed = parseShoppingAmount(value);
      shopping.push({ ...parsed, id: uid('shop'), checked: false, manual: true, sourceDishIds: [], updatedAt: new Date().toISOString() });
      if (!saveShopping()) {
        shopping.pop();
        toast('采购项保存失败，请检查浏览器存储空间。');
        return;
      }
      $('#shoppingInput').value = '';
      renderShopping();
    });
    $('#shoppingList')?.addEventListener('click', (event) => {
      const item = event.target.closest('[data-shopping-id]');
      const action = event.target.closest('[data-action]');
      if (!item || !action) return;
      const entry = shopping.find((value) => value.id === item.dataset.shoppingId);
      if (!entry) return;
      if (action.dataset.action === 'toggle') entry.checked = !entry.checked;
      if (action.dataset.action === 'remove') shopping = shopping.filter((value) => value.id !== entry.id);
      entry.updatedAt = new Date().toISOString();
      saveShopping();
      renderShopping();
    });
    $('#shoppingList')?.addEventListener('change', (event) => {
      const field = event.target.closest('[data-shopping-field]');
      const item = event.target.closest('[data-shopping-id]');
      if (!field || !item) return;
      const entry = shopping.find((value) => value.id === item.dataset.shoppingId);
      if (!entry) return;
      entry[field.dataset.shoppingField] = field.value.trim();
      entry.original = entry.quantity === '' ? entry.name : '';
      entry.updatedAt = new Date().toISOString();
      saveShopping();
      shoppingProgress();
    });
    $('#copyShopping')?.addEventListener('click', async () => {
      const text = `OURS 买菜清单\n${shopping.map((item) => `${item.checked ? '✓' : '□'} ${item.name}${item.quantity !== '' ? ` ${item.quantity}${item.unit || ''}` : item.original ? ` ${item.original}` : ''}`).join('\n')}`;
      try { await navigator.clipboard.writeText(text); toast('买菜清单已复制。'); }
      catch { toast('复制失败，请手动选择文本。'); }
    });
    $('#shareShopping')?.addEventListener('click', async () => {
      const text = `OURS 买菜清单\n${shopping.map((item) => `${item.checked ? '✓' : '□'} ${item.name}${item.quantity !== '' ? ` ${item.quantity}${item.unit || ''}` : ''}`).join('\n')}`;
      if (navigator.share) {
        try { await navigator.share({ title: 'OURS 买菜清单', text }); return; } catch (error) { if (error.name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(text); toast('清单已复制。'); } catch { toast('分享失败，请手动复制。'); }
    });
    $('#clearShopping')?.addEventListener('click', () => {
      if (!shopping.length || !window.confirm('清空全部采购项？手动添加和已购买状态也会一起移除。')) return;
      shopping = [];
      saveShopping();
      renderShopping();
      toast('采购清单已清空。');
    });
    $('#clearCompletedShopping')?.addEventListener('click', () => {
      const removed = shopping.filter((item) => item.checked).length;
      shopping = shopping.filter((item) => !item.checked);
      saveShopping();
      renderShopping();
      toast(removed ? `已经清理 ${removed} 项已购买食材。` : '还没有已购买项目。');
    });
    renderShopping();
  }
  function bindBackup() {
    $('#openDataMenu')?.addEventListener('click', () => $('.backup-actions')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' }));
    const busy=(message='')=>{
      $('#exportData').disabled=$('#importData').disabled=Boolean(message);
      $('#backupProgress').textContent=message;
      $('#backupProgress').hidden=!message;
    };
    $('#exportData').addEventListener('click', async () => {
      try {
        busy('正在整理本机记录…');
        const {blob,count:photoCount} = await store.archive(null,(i,n)=>busy(`正在打包照片 ${i}/${n}`));
        const sizeLabel = blob.size >= 1024 * 1024 ? `${(blob.size / 1024 / 1024).toFixed(2)} MB` : `${Math.max(1, Math.ceil(blob.size / 1024))} KB`;
        if (!window.confirm(`将导出本地记录和 ${photoCount} 张照片，约 ${sizeLabel}。备份含私人内容，请只保存在可信设备。继续吗？`)) return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `OURS-backup-${todayISO()}.zip`;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
        store.markBackupExported?.(blob.size);
        document.dispatchEvent(new CustomEvent('ours:data-changed'));
        toast('备份文件已经准备好。');
      } catch (error) {
        toast(error.message||'导出失败，请稍后再试。');
      } finally { busy(); }
    });
    $('#importData').addEventListener('click', () => $('#importDataFile').click());
    $('#importDataFile').addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        busy('正在校验备份…');
        const cloud = window.OURS_CLOUD;
        const restored = await store.restoreFile(file, ({photos, memories, events, exportedAt}) => {
          const date = new Date(exportedAt);
          const source = isNaN(date) ? '这份备份' : date.toLocaleDateString('zh-CN') + ' 的备份';
          const {queue = 0, conflicts = 0} = cloud?.getStatus?.() || {};
          const note = (queue || conflicts ? '\n本机有 ' + queue + ' 项待上传、' + conflicts + ' 项冲突。导入会清除这些待处理项。' : '')
            + (cloud?.getAuth()?.syncEnabled ? '\n导入前会暂停双人同步，核对记录后可手动开启。' : '');
          if (!window.confirm(source + '包含 ' + memories + ' 段回忆、' + events + ' 条约会和 ' + photos + ' 张照片。\n将替换本机记录、草稿和照片，请先保存原备份。' + note + '\n确认导入吗？')) return false;
          cloud?.pauseForImport?.();
          busy('正在恢复记录和照片…');
          return true;
        });
        if (!restored) { busy(); return; }
        cloud?.afterImport?.();
        toast('备份已导入，正在重新打开。');
        window.setTimeout(() => location.reload(), 700);
      } catch (error) {
        busy();
        toast(error.message || '这个备份文件无法读取。');
      } finally {
        event.target.value = '';
      }
    });
  }
  function bindActiveNavigation() {
    const sectionMap = { home: 'home', memories: 'memories', relationshipLog: 'memories', menu: 'menu', wishes: 'wishes' };
    const setActive = (section) => $$('.mobile-dock a').forEach((link) => link.classList.toggle('is-active', link.dataset.section === section));
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) setActive(sectionMap[entry.target.id] || entry.target.id);
      });
    }, { rootMargin: '-42% 0px -48% 0px', threshold: 0 });
    ['home', 'memories', 'relationshipLog', 'menu', 'wishes'].forEach((id) => {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    });
  }

  const activeRoute = () => window.OURS_APP_SHELL?.currentRoute?.() || 'today';
  const renderVisibleFeatures = (route = activeRoute()) => {
    if (route === 'memories') renderDailyNotes();
    renderMemories(route);
    if (route === 'plans') renderWishes();
    if (route === 'life') { renderCookingDashboard(); decorateDishCards(); }
  };

  document.addEventListener('ours:data-changed', event => {
    if (event.detail?.source === 'cloud') {
      cooking = store.getJSON(COOKING_KEY,{}) || {};
      const list = store.getJSON(SHOPPING_KEY,[]);
      shopping = Array.isArray(list) ? list.map(normalizeShoppingItem).filter(Boolean) : [];
      window.OURS_APP?.filterDishes();
    }
    dailyNotes = store.getJSON('ours-daily-notes-v1', []);
    if (!Array.isArray(dailyNotes)) dailyNotes = [];
    const storedWishes = store.getJSON(WISH_KEY, null);
    if (Array.isArray(storedWishes)) wishes = storedWishes;
    renderVisibleFeatures();
  });
  document.addEventListener('ours:route-changed', (event) => renderVisibleFeatures(event.detail?.route));

  function bindFeatureKeyboard() {
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      if (!$('#shoppingLayer').hidden) closeDialog($('#shoppingLayer'), $('#shoppingDrawer'));
      else if (!$('#meetingLayer').hidden) closeDialog($('#meetingLayer'), $('.mini-dialog'));
    });
  }
  function initFeatures() {
    store.migrate();
    updateRelationshipExtras();
    bindMeeting();
    bindDailyNotes();
    bindWishesEnhanced();
    window.OURS_TIME.init();
    bindCooking();
    bindShopping();
    renderVisibleFeatures();
    bindBackup();
    bindActiveNavigation();
    bindFeatureKeyboard();
    window.setInterval(updateRelationshipExtras, 60000);
  }

  window.OURS_FEATURES_API = {
    allDishes,
    dishState, toggleCraving,
    saveCooking,
    getCooking: () => cooking,
    getAllMemories,
    memoryImage,
    openMemoryById,
    openMemoryEditor,
    renderMemories,
    renderWishes,
    getWishes: () => wishes,
    saveWishes,
    refreshNextMeeting,
    getShopping: () => shopping,
    saveShopping,
    renderShopping,
    generateShoppingFromSelections,
    generateShoppingFromCart,
    getShoppingCategories: () => [...SHOPPING_CATEGORIES],
    renderCookingDashboard,
    decorateDishCards,
    openDialog,
    closeDialog,
    toast,
    todayISO,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFeatures, { once: true });
  } else {
    initFeatures();
  }
})();  const regexOr = String.fromCharCode(124);
  const recipeNoise = new RegExp(['复制打开', '打开抖音', '打开小红书', '小红书号', '抖音号', '点赞', '收藏', '评论', '转发', '分享', '相关推荐', '广告', '下载APP', '打开APP', '作者', '发布时间', '视频原声', '图文', '展开'].join(regexOr));
  const ingredientWords = ['食材', '用料', '配料', '原材料', '准备材料', '所需材料', '材料'];
  const stepWords = ['做法', '步骤', '制作步骤', '烹饪步骤', '烹饪方法', '制作方法', '教程'];
  const endWords = ['小贴士', '提示', '注意', '备注', '标签', 'Tips', '#'];
  function startsWithAny(line, words) { return words.some((word) => line.startsWith(word)); }
  function extractRecipeUrl(text) { const match = String(text).match(/https?:\/\/[^\s，。！？]+/i); return match ? match[0].replace(/[)\]}>，。！？]+$/g, "") : ""; }
  function isSafeHttpUrl(value) { try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol); } catch { return false; } }
  function recipePlatform(url) { const lower = String(url).toLowerCase(); if (lower.includes("douyin.com")) return "抖音"; if (lower.includes("iesdouyin.com")) return "抖音"; if (lower.includes("xiaohongshu.com")) return "小红书"; if (lower.includes("xhslink.com")) return "小红书"; return url ? "外部链接" : ""; }
  function cleanRecipeLine(line) { return String(line).replace(/^[\s>#*+\-•·]+/, "").replace(/^\d+[.、)]\s*/, "").replace(/#[^\s#]+/g, "").replace(/\s+/g, " ").trim(); }
  function guessRecipeTitle(text, url) {
    const withoutUrl = String(text).replace(url, '').trim();
    const shareTitle = withoutUrl.match(/(?:分享|笔记|菜谱|作品)\s*[：:]\s*([^\r\n]{2,60})/);
    if (shareTitle) {
      const candidate = cleanRecipeLine(shareTitle[1]).replace(/[，,。！!].*$/, '').trim();
      if (candidate.length >= 2 && !recipeNoise.test(candidate)) return candidate;
    }
    const flattened = withoutUrl.replace(/\s+/g, ' ').trim();
    const brackets = [...flattened.matchAll(/【([^】]{2,80})】/g)].map((match) => cleanRecipeLine(match[1]));
    const goodBracket = brackets.find((value) => value.length >= 3 && !/的作品|的笔记|发布了/.test(value));
    if (goodBracket) return goodBracket;
    const lines = flattened.split(/[\r\n]+/).map(cleanRecipeLine).filter(Boolean);
    const candidates = lines.filter((line) => line.length >= 3 && line.length <= 70 && !recipeNoise.test(line) && !startsWithAny(line, ingredientWords) && !startsWithAny(line, stepWords));
    candidates.sort((a, b) => b.length - a.length);
    return candidates[0] ? candidates[0] : '';
  }
  function guessRecipeCategory(text) {
    if (['蛋糕', '布丁', '甜点', '冰淇淋', '奶油', '焦糖', '巴斯克', '饼干', '派'].some((word) => text.includes(word))) return '甜点';
    if (['饮', '茶', '咖啡', '果汁', '气泡', '鸡尾酒', '红酒', '奶昔'].some((word) => text.includes(word))) return '饮品';
    if (['面条', '米饭', '粥', '粉', '饺子', '馒头', '包子', '意面', '烩饭'].some((word) => text.includes(word))) return '主食';
    if (['小吃', '薯', '炸', '烤串', '沙拉', '下酒', '零食'].some((word) => text.includes(word))) return '小吃';
    if (['汤', '前菜', '开胃', '凉拌'].some((word) => text.includes(word))) return '前菜';
    return '主菜';
  }
  function guessRecipeTime(text) {
    const minutes = text.match(/(\d{1,3})\s*分钟/);
    if (minutes) return minutes[1] + ' MIN';
    const mins = text.match(/(\d{1,3})\s*min/i);
    if (mins) return mins[1] + ' MIN';
    const hours = text.match(/(\d{1,2})\s*小时/);
    if (hours) return hours[1] + ' HR';
    return '';
  }
  function splitIngredientLine(value) {
    const clean = cleanRecipeLine(value);
    if (!clean) return [];
    const parts = clean.split(/[、，,；;]\s*/).map((item) => item.trim()).filter((item) => item.length >= 2 && item.length <= 80);
    return parts.length > 1 ? parts : [clean];
  }
  function parseRecipeSections(text) {
    const expanded = String(text)
      .replace(/\r/g, '')
      .replace(/([。；;])\s*(?=\d{1,2}[.、)]\s*)/g, '$1\n')
      .replace(/\s(?=\d{1,2}[.、)]\s*\S)/g, '\n');
    const rawLines = expanded.split('\n').map((line) => line.trim()).filter(Boolean);
    const ingredients = [];
    const steps = [];
    let mode = '';
    rawLines.forEach((line) => {
      const clean = cleanRecipeLine(line);
      if (!clean) return;
      if (/^https?:\/\//i.test(clean) || /^(?:链接|来源|原文)[：:]/.test(clean)) { mode = ''; return; }
      if (startsWithAny(clean, ingredientWords)) {
        mode = 'ingredient';
        const word = ingredientWords.find((entry) => clean.startsWith(entry));
        const rest = clean.slice(word.length).replace(/^[:：\s]+/, '').trim();
        if (rest.length > 1) ingredients.push(...splitIngredientLine(rest));
        return;
      }
      if (startsWithAny(clean, stepWords)) {
        mode = 'step';
        const word = stepWords.find((entry) => clean.startsWith(entry));
        const rest = clean.slice(word.length).replace(/^[:：\s]+/, '').trim();
        if (rest.length > 1) steps.push(rest);
        return;
      }
      if (startsWithAny(clean, endWords)) { mode = ''; return; }
      if (mode === 'ingredient' && clean.length <= 90 && !recipeNoise.test(clean)) ingredients.push(...splitIngredientLine(clean));
      if (mode === 'step' && clean.length >= 3 && !recipeNoise.test(clean)) steps.push(clean);
    });
    if (!ingredients.length) {
      rawLines.forEach((line) => {
        if (/(\d+(?:\.\d+)?\s*(?:g|kg|ml|l|克|千克|毫升|勺|茶匙|杯|个|颗|片|根|瓣|块|只|斤|两))/.test(line)) ingredients.push(...splitIngredientLine(line));
      });
    }
    if (!steps.length) {
      rawLines.forEach((line) => {
        if (/^\s*\d{1,2}[.、)]\s*\S/.test(line)) steps.push(cleanRecipeLine(line));
      });
    }
    return {
      ingredients: [...new Set(ingredients.filter(Boolean))].slice(0, 30),
      steps: [...new Set(steps.filter(Boolean))].slice(0, 30),
    };
  }
  function renderDishSource(id) {
    const row = document.getElementById('dishSourceRow');
    const link = document.getElementById('dishSourceLink');
    const dish = window.OURS_APP?.getAllDishes?.().find((item) => item.id === id);
    if (!row) return;
    if (!link) return;
    if (!dish?.sourceUrl) { row.hidden = true; return; }
    row.hidden = false;
    row.querySelector('span').textContent = `灵感来源：${dish.sourcePlatform ? dish.sourcePlatform : '外部链接'}`;
    link.href = isSafeHttpUrl(dish.sourceUrl) ? dish.sourceUrl : '#';
    link.textContent = '打开原帖 ↗';
  }
  function initRecipeImporter() {
    const importButton = document.getElementById('importRecipe');
    const importInput = document.getElementById('recipeImportText');
    const sourceButton = document.getElementById('openRecipeSource');
    if (!importButton) return;
    if (!importInput) return;
    if (!sourceButton) return;
    importButton.addEventListener('click', importRecipeText);
    document.getElementById('recipeImportPreview').addEventListener('click', (event) => {
      if (event.target.closest('[data-import-confirm]')) applyRecipeImport(pendingRecipeImport);
      if (event.target.closest('[data-import-cancel]')) {
        document.getElementById('recipeImportPreview').hidden = true;
        document.getElementById('recipeImportStatus').textContent = '已取消本次识别。';
      }
    });    importInput.addEventListener('paste', () => window.setTimeout(importRecipeText, 80));
    sourceButton.addEventListener('click', () => {
      const url = document.getElementById('dishSourceUrl').value;
      if (isSafeHttpUrl(url)) window.open(url, '_blank', 'noopener,noreferrer');
    });
    document.addEventListener('ours:dish-opened', (event) => renderDishSource(event.detail.id));
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initRecipeImporter, { once: true });
  } else {
    initRecipeImporter();
  }
  function escapeRecipeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character]));
  }
  function parseRecipeImport(raw) {
    const url = extractRecipeUrl(raw);
    const platform = recipePlatform(url);
    const title = guessRecipeTitle(raw, url);
    const sections = parseRecipeSections(raw);
    const time = guessRecipeTime(raw);
    const category = guessRecipeCategory(raw);
    const safeUrl = isSafeHttpUrl(url) ? url : '';
    const missing = [];
    if (!title) missing.push('菜名');
    if (!sections.ingredients.length) missing.push('食材');
    if (!sections.steps.length) missing.push('做法');
    const limited = Boolean(safeUrl && !sections.ingredients.length && !sections.steps.length);
    return { raw, url: safeUrl, platform, title, ingredients: sections.ingredients, steps: sections.steps, time, category, missing, limited };
  }
  let pendingRecipeImport = null;
  function renderImportPreview(data) {
    pendingRecipeImport = data;
    const preview = document.getElementById('recipeImportPreview');
    const status = document.getElementById('recipeImportStatus');
    preview.hidden = false;
    const missing = data.missing.length ? `还需要检查：${data.missing.join('、')}` : '信息较完整，确认后仍可手动修改';
    const limitNote = data.limited
      ? '<p class="recipe-preview-warning">这里只有分享链接，受抖音 / 小红书平台限制，静态网页无法自动读取正文。系统只保留来源，不会伪造食材和步骤。</p>'
      : '<p class="recipe-preview-warning">请检查菜名、食材单位和步骤顺序；识别结果会先填入编辑器，不会直接保存。</p>';
    preview.innerHTML = `<div class="recipe-preview-title">${escapeRecipeHTML(data.title || '未识别到菜名')}</div><div class="recipe-preview-meta"><span>${escapeRecipeHTML(data.platform || '手动文字')}</span><span>${data.ingredients.length} 种食材</span><span>${data.steps.length} 个步骤</span><span>${escapeRecipeHTML(data.time || '时间待补充')}</span></div><p>${missing}</p>${limitNote}<ul class="recipe-preview-list">${data.ingredients.slice(0, 3).map((item) => `<li>${escapeRecipeHTML(item)}</li>`).join('')}</ul><div class="recipe-preview-actions"><button type="button" data-import-confirm="true">${data.limited ? '只填入来源' : '确认填入'}</button><button type="button" data-import-cancel="true">取消</button></div>`;
    status.textContent = '请检查识别结果，再确认填入。';
  }
  function recipeFormHasUnsavedImportData() {
    return ['dishName', 'dishEditorIngredients', 'dishEditorSteps', 'dishDesc'].some((id) => {
      const field = document.getElementById(id);
      return Boolean(field?.value.trim());
    });
  }
  function applyRecipeImport(data) {
    if (!data) return;
    if (recipeFormHasUnsavedImportData() && !window.confirm('编辑器里已经有一些内容。继续填入会覆盖同名字段，确定吗？')) return;
    document.getElementById('dishSourceUrl').value = data.url;
    document.getElementById('dishSourcePlatform').value = data.platform;
    document.getElementById('openRecipeSource').hidden = !data.url;
    if (data.title) document.getElementById('dishName').value = data.title;
    if (data.ingredients.length) document.getElementById('dishEditorIngredients').value = data.ingredients.join('\n');
    if (data.steps.length) document.getElementById('dishEditorSteps').value = data.steps.join('\n');
    if (data.time) document.getElementById('dishTime').value = data.time;
    if (data.category) document.getElementById('dishCategory').value = data.category;
    if (data.title) document.getElementById('dishDesc').value = `来自${data.platform || '外部链接'}的菜谱灵感：${data.title}`;
    document.getElementById('recipeImportPreview').hidden = true;
    document.getElementById('recipeImportStatus').textContent = data.limited
      ? `已保留 ${data.platform || '外部'}来源；请把正文粘贴进食材和做法。`
      : `已确认填入：${data.ingredients.length} 种食材 · ${data.steps.length} 个步骤`;
  }
  function importRecipeText() {
    const input = document.getElementById('recipeImportText');
    const status = document.getElementById('recipeImportStatus');
    const raw = input.value.trim();
    if (!raw) { status.textContent = '先粘贴链接、分享文案或页面文字。'; return; }
    const data = parseRecipeImport(raw);
    if (!data.url && !data.title && !data.ingredients.length && !data.steps.length) {
      status.textContent = '没有识别到可用的菜品信息。';
      return;
    }
    renderImportPreview(data);
  }
