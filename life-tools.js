(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const api = window.OURS_FEATURES_API;
  const store = window.OURS_STORE;
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const uid = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const EVENTS_KEY = 'ours-events-v1';
  const REMINDERS_KEY = 'ours-reminders-v1';
  const WEEKLY_MENU_KEY = 'ours-weekly-menu-v1';
  const BACKUP_META_KEY = 'ours-backup-meta-v1';
  const TODOS_KEY = 'ours-todos-v1';
  const GIFTS_KEY = 'ours-gifts-v1';
  const PREFERENCES_KEY = 'ours-preferences-v1';
  const STATUS_LABELS = { planned: '待计划', confirmed: '已确认', completed: '已完成', cancelled: '已取消' };
  const MEALS = { lunch: '午餐', dinner: '晚餐' };
  const DAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const defaultReminderSettings = () => ({
    anniversary: { enabled: true, days: [0, 7] },
    birthday: { enabled: true, days: [0, 7] },
    nextMeeting: { enabled: true, days: [0, 1] },
    events: { enabled: true, days: [0, 1] },
    wishes: { enabled: true, days: [0, 3] },
    todos: { enabled: true, days: [0, 1] },
    custom: [],
  });

  const todayISO = () => {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const parseDate = (value) => {
    const [year, month, day] = String(value || '').split('-').map(Number);
    return year && month && day ? new Date(year, month - 1, day) : null;
  };
  const dateToISO = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const addDays = (date, count) => {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    result.setDate(result.getDate() + count);
    return result;
  };
  const startOfWeek = (date) => {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return addDays(result, -((result.getDay() + 6) % 7));
  };
  const formatDate = (value) => {
    const date = typeof value === 'string' ? parseDate(value) : value;
    return date ? new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }).format(date) : '';
  };
  const dayDiff = (a, b) => Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000);
  const annualDate = (month, day, base = new Date()) => {
    const year = base.getFullYear();
    let target = new Date(year, Number(month) - 1, Number(day));
    if (Number(month) === 2 && Number(day) === 29 && target.getMonth() !== 1) target = new Date(year, 1, 28);
    if (dayDiff(target, base) < 0) {
      target = new Date(year + 1, Number(month) - 1, Number(day));
      if (Number(month) === 2 && Number(day) === 29 && target.getMonth() !== 1) target = new Date(year + 1, 1, 28);
    }
    return target;
  };
  const normalizeDays = (days) => [...new Set((Array.isArray(days) ? days : [days]).map(Number).filter((day) => Number.isFinite(day) && day >= 0 && day <= 365))].sort((a, b) => a - b);

  function loadEvents() {
    const value = store.getJSON(EVENTS_KEY, []);
    if (!Array.isArray(value)) return [];
    return value.filter((event) => event && event.id && event.title && event.date).map((event) => ({
      ...event,
      allDay: Boolean(event.allDay),
      startTime: event.startTime || '',
      endTime: event.endTime || '',
      status: STATUS_LABELS[event.status] ? event.status : 'planned',
      budget: event.budget === '' || event.budget == null ? '' : Number(event.budget) || 0,
      actualCost: event.actualCost === '' || event.actualCost == null ? '' : Number(event.actualCost) || 0,
      prepItems: Array.isArray(event.prepItems) ? event.prepItems.filter((item) => item && item.text) : [],
      reminderDays: normalizeDays(event.reminderDays || [0]),
      reminderEnabled: event.reminderEnabled !== false,
      todoId: event.todoId || '',
    }));
  }

  function loadReminderSettings() {
    const saved = store.getJSON(REMINDERS_KEY, null);
    const defaults = defaultReminderSettings();
    if (!saved || typeof saved !== 'object') return defaults;
    const merged = { ...defaults, ...saved };
    ['anniversary', 'birthday', 'nextMeeting', 'events', 'wishes', 'todos'].forEach((key) => {
      merged[key] = {
        enabled: saved[key]?.enabled !== false,
        days: normalizeDays(saved[key]?.days || defaults[key].days),
      };
    });
    merged.custom = Array.isArray(saved.custom) ? saved.custom.filter((item) => item && item.id && item.title && item.date).map((item) => ({ ...item, days: normalizeDays(item.days || [0]) })) : [];
    return merged;
  }

  let events = loadEvents();
  let reminderSettings = loadReminderSettings();
  let calendarDate = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let scheduleView = 'calendar';
  let scheduleStatus = 'all';
  let weeklyMenu = store.getJSON(WEEKLY_MENU_KEY, null);
  if (!weeklyMenu || typeof weeklyMenu !== 'object') weeklyMenu = { weekStart: dateToISO(startOfWeek(new Date())), slots: {} };
  if (!weeklyMenu.slots || typeof weeklyMenu.slots !== 'object') weeklyMenu.slots = {};

  let shownWeek = dateToISO(startOfWeek(new Date()));
  let selectedMealDay = todayISO();
  let eventDraft, mealDraft;
  const DRAFT_KEY = 'ours-form-drafts-v1';
  const localDrafts = () => store.getJSON(DRAFT_KEY, {}) || {};
  function bindLocalDraft(formId, discardId, afterRestore) {
    const form = $(formId);
    const fields = [...form.querySelectorAll('input:not([type="hidden"]),select,textarea')].filter(field => field.id);
    const capture = () => Object.fromEntries(fields.map(field => [field.id, field.type === 'checkbox' ? field.checked : field.value]));
    const bar = document.createElement('div');
    bar.className = 'local-draft';
    bar.hidden = true;
    bar.innerHTML = '<small role="status"></small><button type="button">放弃草稿</button>';
    form.prepend(bar);
    const message = text => {
      bar.hidden = !text;
      bar.firstElementChild.textContent = text;
    };
    const fill = data => {
      for (const field of fields) {
        if (!Object.hasOwn(data, field.id)) continue;
        if (field.type === 'checkbox') field.checked = data[field.id] === true;
        else if (typeof data[field.id] === 'string') field.value = data[field.id];
      }
      afterRestore?.(data);
    };
    let key, initial, revision, dirty, failed;
    function write(clear) {
      const drafts = localDrafts();
      if (clear) delete drafts[key];
      else drafts[key] = { fields: capture(), revision, saved: Date.now() };
      if (!Object.keys(drafts).length) {
        window.OURS_DEVICE.removeItem(DRAFT_KEY);
        return true;
      }
      return store.setJSON(DRAFT_KEY, drafts);
    }
    function clear() {
      if (key && dirty && !write(true)) return false;
      failed = dirty = false;
      message('');
      return true;
    }
    function persist() {
      if (!key) return;
      if (JSON.stringify(capture()) === JSON.stringify(initial)) return clear();
      dirty = true;
      failed = !write(false);
      message(failed ? '存储空间不足，离开会丢失草稿' : '草稿已保存在本机');
    }
    function discard() {
      if (!dirty) return true;
      if (!window.confirm('放弃这份未提交的草稿吗？')) return false;
      if (!clear()) return false;
      fill(initial);
      return true;
    }
    bar.lastElementChild.onclick = discard;
    form.addEventListener('input', persist);
    form.addEventListener('change', persist);
    return {
      load(id, version) {
        key = id;
        initial = capture();
        revision = version || '';
        failed = dirty = false;
        message('');
        const draft = localDrafts()[key];
        if (!draft?.fields) return;
        dirty = true;
        fill(draft.fields);
        revision = draft.revision || '';
        message(revision !== (version || '') ? '已恢复草稿，原记录已有更新' : '已恢复本机草稿');
      },
      changed: current => revision !== (current || ''),
      leave(event) {
        if (event?.currentTarget?.id === discardId.slice(1)) return discard();
        if (failed) return window.confirm('草稿未能保存。仍要离开吗？');
        if (dirty) api.toast('已保留本机草稿。');
        return true;
      },
      clear,
    };
  }

  function renderDraftLinks() {
    const list = $('#scheduleDrafts');
    const rows = Object.entries(localDrafts()).filter(([id, draft]) => id.startsWith('new:') && draft?.fields)
      .sort((a,b) => b[1].saved - a[1].saved);
    list.hidden = !rows.length;
    list.innerHTML = rows.map(([id, {fields}]) => `<button type="button" data-continue-date="${escapeHTML(id.slice(4))}">继续草稿 · ${escapeHTML(fields.eventDate)} ${escapeHTML(fields.eventTitle || '未命名约会')}</button>`).join('');
  }
  const weekDates = (weekStart = shownWeek) => Array.from({ length: 7 }, (_, index) => addDays(parseDate(weekStart), index));
  const nextEvent = () => events.filter((event) => ['planned', 'confirmed'].includes(event.status) && event.date >= todayISO()).sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))[0] || null;
  const eventStatusLabel = (event) => STATUS_LABELS[event.status] || '待计划';

  function saveEvents() { return store.setJSON(EVENTS_KEY, events); }
  function saveReminderSettings() { return store.setJSON(REMINDERS_KEY, reminderSettings); }
  function saveWeeklySlotChange(key, slot) {
    const current = store.getJSON(WEEKLY_MENU_KEY, weeklyMenu);
    const slots = {...current?.slots};
    if (mealDraft.changed(slots[key]?.updatedAt) && !window.confirm('这餐在你编辑时有了变化。仍然用这次操作替换它吗？')) return false;
    if (slot) slots[key] = slot;
    else delete slots[key];
    if (!store.setJSON(WEEKLY_MENU_KEY, {...current, slots})) {
      api.toast('保存失败，请检查本机存储空间。');
      return false;
    }
    document.dispatchEvent(new CustomEvent('ours:data-changed', { detail: { source: 'menu' } }));
    return true;
  }

  function migrateLegacyNextMeeting() {
    const legacyDate = store.getJSON('ours-next-meeting-v1', null);
    if (!legacyDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(legacyDate))) return;
    const sameDate = events.find((event) => event.date === legacyDate && ['planned', 'confirmed'].includes(event.status));
    const systemEvent = events.find((event) => event.id === 'legacy-next-meeting');
    if (systemEvent) {
      if (systemEvent.date !== legacyDate && !sameDate) {
        systemEvent.date = legacyDate;
        systemEvent.updatedAt = new Date().toISOString();
        saveEvents();
      }
      return;
    }
    if (sameDate) return;
    events.push({
      id: 'legacy-next-meeting', title: '下次见面', date: legacyDate, allDay: true,
      startTime: '', endTime: '', placeName: '', address: '', notes: '由旧版“下次见面”日期自动迁移。',
      status: 'confirmed', budget: '', actualCost: '', prepItems: [], wishId: '', memoryId: '',
      reminderEnabled: true, reminderDays: [0, 1], source: 'next-meeting',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    saveEvents();
  }

  function syncNextMeeting() {
    const upcoming = nextEvent();
    store.setJSON('ours-next-meeting-v1', upcoming?.date || null);
    api.refreshNextMeeting?.();
  }
  function collectDerivedReminders() {
    const now = new Date(todayISO());
    const result = [];
    const push = (type, title, date, days, id, notes = '') => {
      if (!date) return;
      const parsed = typeof date === 'string' ? parseDate(date) : date;
      if (!parsed) return;
      const lead = normalizeDays(days);
      const remaining=lead.filter(n=>n<=dayDiff(parsed,now));
      const trigger = addDays(parsed, -Math.max(...(remaining.length?remaining:lead), 0));
      if (dayDiff(parsed, now) < 0 || dayDiff(trigger, now) > 90) return;
      result.push({ id, type, title, date: typeof date === 'string' ? date : dateToISO(parsed), triggerDate: dateToISO(trigger), days: lead, notes });
    };
    const profile = store.getJSON('ours-profile-v1', {}) || {};
    if (reminderSettings.anniversary?.enabled) {
      const start = profile.relationshipStart ? parseDate(profile.relationshipStart) : null;
      if(start) push('anniversary', '恋爱纪念日', annualDate(start.getMonth()+1,start.getDate()), reminderSettings.anniversary.days, 'anniversary');
    }
    if (reminderSettings.birthday?.enabled) {
      for(const b of window.OURS_PROFILE.birthdays(profile))push('birthday',b.title,annualDate(b.month,b.day),reminderSettings.birthday.days,b.id);
    }
    if (reminderSettings.nextMeeting?.enabled) {
      const upcoming = nextEvent();
      if (upcoming && !(reminderSettings.events?.enabled && upcoming.reminderEnabled)) push('event', upcoming.title, upcoming.date, reminderSettings.nextMeeting.days, `meeting-${upcoming.id}`, upcoming.placeName || '');
    }
    if (reminderSettings.events?.enabled) {
      events.filter((event) => ['planned', 'confirmed'].includes(event.status) && event.reminderEnabled).forEach((event) => {
        push('event', event.title, event.date, event.reminderDays, `event-${event.id}`, event.placeName || '');
      });
    }
    if (reminderSettings.wishes?.enabled) {
      api.getWishes().filter((wish) => !wish.done && wish.date).forEach((wish) => {
        push('wish', wish.title, wish.date, reminderSettings.wishes.days, `wish-${wish.id}`);
      });
    }
    if (reminderSettings.todos?.enabled) {
      const todos = store.getJSON(TODOS_KEY, []);
      if (Array.isArray(todos)) todos.filter((todo) => todo && todo.status !== 'done' && todo.dueDate).forEach((todo) => {
        push('todo', todo.title, todo.dueDate, reminderSettings.todos.days, `todo-${todo.id}`, todo.notes || '');
      });
    }
    reminderSettings.custom.forEach((item) => {
      if (item.enabled !== false) push('custom', item.title, item.date, item.days || [0], item.id, item.note || '');
    });
    const unique = new Map();
    result.forEach((item) => unique.set(`${item.type}-${item.id}-${item.date}`, item));
    return [...unique.values()].sort((a, b) => a.triggerDate.localeCompare(b.triggerDate));
  }

  function syncEventMemoryLinks() {
    const memories = api.getAllMemories();
    let changed = false;
    events.forEach((event) => {
      const memory = memories.find((item) => item.eventId === event.id);
      if (memory && event.memoryId !== memory.id) {
        event.memoryId = memory.id;
        changed = true;
      }
    });
    if (changed) saveEvents();
  }
  function fillWishSelect(selectedId = '') {
    const select = $('#eventWishSelect');
    if (!select) return;
    const wishes = api.getWishes().filter((wish) => !wish.done);
    select.innerHTML = '<option value="">不关联</option>' + wishes.map((wish) => `<option value="${escapeHTML(wish.id)}">${escapeHTML(wish.title)}</option>`).join('');
    select.value = selectedId || '';
  }

  function openEventEditor(id = null, prefill = {}) {
    const event = id ? events.find((item) => item.id === id) : null;
    const source = event || prefill;
    const prepItemsText = Array.isArray(source.prepItems)
      ? source.prepItems.map((item) => (typeof item === 'string' ? item : item.text)).filter(Boolean).join('\n')
      : (source.prepItems || '');
    $('#eventForm').reset();
    const responder=window.OURS_CLOUD?.getAuth()?.couple?.role;
    $('#acceptDate').hidden=!(event && event.status==='planned' && responder && event.proposedBy && event.proposedBy!==responder);
    $('#eventId').value = event?.id || prefill.id || '';
    $('#eventTodoId').value = event?.todoId || prefill.todoId || '';
    $('#eventEditorTitle').textContent = event ? '编辑这次计划' : '安排一次约会';
    $('#eventTitle').value = source.title || '';
    $('#eventDate').value = source.date || todayISO();
    $('#eventAllDay').checked = source.allDay !== false;
    $('#eventStatus').value = source.status || 'planned';
    $('#eventStartTime').value = source.startTime || '';
    $('#eventEndTime').value = source.endTime || '';
    $('#eventPlaceName').value = source.placeName || '';
    $('#eventAddress').value = source.address || '';
    $('#eventNotes').value = source.notes || '';
    $('#eventBudget').value = source.budget ?? '';
    $('#eventActualCost').value = source.actualCost ?? '';
    $('#eventPrepItems').value = prepItemsText;
    $('#eventReminderDays').value = String(source.reminderDays?.join(',') || '0,1');
    if (![...$('#eventReminderDays').options].some((option) => option.value === $('#eventReminderDays').value)) $('#eventReminderDays').value = '0';
    fillWishSelect(source.wishId || '');
    $('#deleteEvent').hidden = !event;
    const hasAdvancedDetails = [source.budget, source.actualCost].some((value) => value !== '' && value != null)
      || Boolean(source.prepItems?.length || source.wishId);
    $('.event-advanced').open = hasAdvancedDetails;
    toggleEventTimeFields();
    $('#eventFormFeedback').textContent = '';
    const key = event ? 'edit:' + id : prefill.todoId ? 'todo:' + prefill.todoId
      : prefill.wishId ? 'wish:' + prefill.wishId : prefill.title ? 'copy:' + prefill.title + prefill.date
      : 'new:' + $('#eventDate').value;
    eventDraft.load(key, event?.updatedAt);
    api.openDialog($('#eventEditorLayer'), $('.event-editor'));
    $('#eventEditor').scrollTop=0;
    window.setTimeout(() => {
      if ($('#eventEditor').classList.contains('is-open')) $('#eventTitle').focus({ preventScroll: true });
    }, 80);
  }
  function closeEventEditor(event) {
    if (!eventDraft.leave(event)) return;
    renderDraftLinks();
    api.closeDialog($('#eventEditorLayer'), $('.event-editor'));
  }

  function toggleEventTimeFields() {
    $('#eventTimeFields').hidden = $('#eventAllDay').checked;
  }

  function eventFromForm() {
    const previous = events.find((event) => event.id === $('#eventId').value);
    const title = $('#eventTitle').value.trim();
    const date = $('#eventDate').value;
    if (!title || !date) throw new Error('标题和日期都要填写。');
    const startTime = $('#eventAllDay').checked ? '' : $('#eventStartTime').value;
    const endTime = $('#eventAllDay').checked ? '' : $('#eventEndTime').value;
    if (startTime && endTime && endTime < startTime) throw new Error('结束时间不能早于开始时间。');
    const previousPrep = new Map((previous?.prepItems || []).map((item) => [item.text, item]));
    const prepItems = $('#eventPrepItems').value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((text) => ({
      id: previousPrep.get(text)?.id || uid('prep'), text, done: Boolean(previousPrep.get(text)?.done),
    }));
    return {
      id: previous?.id || uid('event'), title, date,
      proposedBy: window.OURS_CLOUD?.getAuth()?.couple?.role || 'local',
      allDay: $('#eventAllDay').checked, startTime, endTime,
      placeName: $('#eventPlaceName').value.trim(), address: $('#eventAddress').value.trim(),
      notes: $('#eventNotes').value.trim(), status: $('#eventStatus').value,
      budget: $('#eventBudget').value === '' ? '' : Math.max(0, Number($('#eventBudget').value) || 0),
      actualCost: $('#eventActualCost').value === '' ? '' : Math.max(0, Number($('#eventActualCost').value) || 0),
      prepItems, wishId: $('#eventWishSelect').value, todoId: previous?.todoId || $('#eventTodoId').value || '',
      memoryId: previous?.memoryId || '', source: previous?.source || 'manual',
      reminderEnabled: true, reminderDays: normalizeDays($('#eventReminderDays').value.split(',')),
      createdAt: previous?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
  }

  function saveEventForm(event) {
    event.preventDefault();
    let record;
    try { record = eventFromForm(); }
    catch (error) {
      $('#eventFormFeedback').textContent = error.message;
      api.toast(error.message);
      return;
    }
    const snapshot = events.map((item) => ({ ...item }));
    const index = events.findIndex((item) => item.id === record.id);
    if ($('#eventId').value && eventDraft.changed(events[index]?.updatedAt)
      && !window.confirm('这条约会已在其他地方更改或删除。仍要保存这份草稿吗？')) return;
    if (index >= 0) events[index] = record;
    else events.push(record);
    if (!saveEvents()) {
      events = snapshot;
      $('#eventFormFeedback').textContent = '日程保存失败，请检查浏览器存储空间。';
      api.toast('日程保存失败，请检查浏览器存储空间。');
      return;
    }
    if (record.status === 'completed' && record.wishId) {
      const wish = api.getWishes().find((item) => item.id === record.wishId);
      if (wish && !wish.done && window.confirm(`这次约会已完成，是否同步把愿望“${wish.title}”标记为完成？`)) {
        wish.done = true;
        wish.completedAt = record.date;
        if (!api.saveWishes?.()) api.toast('约会已保存，但愿望状态同步失败。');
      }
    }
    calendarDate=parseDate(record.date); selectedDay=record.date;
    eventDraft.clear();
    closeEventEditor();
    syncNextMeeting();
    renderSchedule();
    renderHomeWeek();
    renderReminders();
    document.dispatchEvent(new CustomEvent('ours:data-changed'));
    const target=activeRoute()==='plans'?$('#addEvent'):$('#todayCover [data-app-action=new-event]');
    window.OURS_FEEDBACK?.saved(target,index>=0?'已更新':'已安排');
  }

  function deleteEventById(id) {
    const event = events.find((item) => item.id === id);
    if (!event) return;
    if (!window.confirm(`删除“${event.title}”？关联的回忆不会一起删除。`)) return;
    const snapshot = events.slice();
    events = events.filter((item) => item.id !== id);
    if (!saveEvents()) {
      events = snapshot;
      api.toast('删除失败，请检查浏览器存储空间。');
      return;
    }
    if ($('#eventId').value === id) eventDraft.clear();
    closeEventEditor();
    syncNextMeeting();
    renderSchedule();
    renderHomeWeek();
    renderReminders();
    document.dispatchEvent(new CustomEvent('ours:data-changed'));
    api.toast('这次日程已经删除，关联回忆仍保留。');
  }

  function duplicateEvent(id) {
    const event = events.find((item) => item.id === id);
    if (!event) return;
    openEventEditor(null, {
      ...event, id: '', title: `${event.title}（副本）`, memoryId: '', todoId: '',
      prepItems: event.prepItems.map((item) => item.text).join('\n'),
    });
  }
  function filteredEvents() {
    return events.filter((event) => scheduleStatus === 'all' || event.status === scheduleStatus).slice().sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
  }

  function eventMapUrl(event) {
    const query = event.address || event.placeName;
    return query ? `https://map.baidu.com/search/${encodeURIComponent(query)}` : '';
  }

  function renderEventTools(event) {
    const prepDone = event.prepItems.filter((item) => item.done).length;
    const memory = event.memoryId ? api.getAllMemories().find((item) => item.id === event.memoryId) : null;
    return `${event.prepItems.length ? `<div class="event-prep">${event.prepItems.map((item) => `<label><input type="checkbox" data-prep-event="${escapeHTML(event.id)}" data-prep-id="${escapeHTML(item.id)}" ${item.done ? 'checked' : ''} /><span>${escapeHTML(item.text)}</span></label>`).join('')}<small>${prepDone}/${event.prepItems.length} 项准备完成</small></div>` : ''}
      <div class="event-card-actions">
        ${event.budget !== '' ? `<span>预算 ¥${escapeHTML(event.budget)}${event.actualCost !== '' ? ` · 实花 ¥${escapeHTML(event.actualCost)}` : ''}</span>` : '<span></span>'}
        ${eventMapUrl(event) ? `<a href="${escapeHTML(eventMapUrl(event))}" target="_blank" rel="noopener noreferrer">地图 ↗</a>` : ''}
        <button type="button" data-event-copy="${escapeHTML(event.id)}">复制</button>
        <button type="button" data-event-remove="${escapeHTML(event.id)}">删除</button>
        <button type="button" data-event-memory="${escapeHTML(event.id)}">${memory ? '查看回忆' : event.status === 'completed' ? '收进回忆' : '留下回忆'}</button>
      </div>`;
  }

  function renderEventCard(event) {
    return `<article class="schedule-event-card status-${event.status}" data-event-card="${escapeHTML(event.id)}">
      <button class="event-card-main" type="button" data-event-open="${escapeHTML(event.id)}">
        <span class="event-card-date"><time>${escapeHTML(event.date)}</time><i>${event.allDay ? '全天' : `${escapeHTML(event.startTime || '待定')}${event.endTime ? `–${escapeHTML(event.endTime)}` : ''}`}</i></span>
        <span class="event-card-copy"><strong>${escapeHTML(event.title)}</strong><small>${escapeHTML(event.placeName || event.address || '地点待定')} · ${eventStatusLabel(event)}</small></span>
        <span class="event-card-status">${escapeHTML(eventStatusLabel(event))}</span>
      </button>
      ${renderEventTools(event)}
    </article>`;
  }

  let selectedDay=todayISO(), monthExpanded=false;
  function upcoming(event, now=new Date()) {
    if (!['planned','confirmed'].includes(event.status) || event.date<todayISO()) return false;
    if (event.date>todayISO() || event.allDay || !event.startTime) return true;
    const [h,m]=(event.endTime||event.startTime).split(':').map(Number);
    return now.getHours()*60+now.getMinutes()<=h*60+m+(event.endTime?0:60);
  }
  function renderAgendaLead(filtered) {
    const list=scheduleView==='list', date=parseDate(selectedDay);
    const title=list?'全部安排':date.getMonth()+1+'月'+date.getDate()+'日';
    const hint=list?'按日期排列':(selectedDay===todayISO()?'今天 · ':'')+DAY_NAMES[date.getDay()];
    $('#agendaTitle').innerHTML=`<strong>${title}</strong><small>${hint}</small>`;
    const selected=list?[]:filtered.filter(e=>e.date===selectedDay);
    const next=selected.find(e=>upcoming(e)) || selected[0] || filtered.find(e=>upcoming(e));
    const lead=$('#agendaLead');
    const status=scheduleStatus==='all'?'':`<button type="button" class="filter-chip" data-all-events>${escapeHTML(STATUS_LABELS[scheduleStatus])}　×</button>`;
    const back=list?'<button type="button" data-show-calendar>返回日历</button>':'';
    const expanded=lead.querySelector('details[open]')?.closest('[data-event-card]')?.dataset.eventCard;
    let content='';
    if (!list && next) {
      const onDay=next.date===selectedDay;
      const time=next.allDay?'全天':[next.startTime,next.endTime].filter(Boolean).join('–');
      const when=[onDay?eventStatusLabel(next):'下一次见面 · '+formatDate(next.date),time,next.placeName||next.address].filter(Boolean).join(' · ');
      const prep=next.prepItems.length?'准备 '+next.prepItems.filter(p=>p.done).length+'/'+next.prepItems.length+' · ':'';
      const id=escapeHTML(next.id);
      content=`<article class="schedule-event-card" data-event-card="${id}">
        <button type="button" class="agenda-peek" data-event-open="${id}">
          <small>${escapeHTML(when)}</small>
          <strong>${escapeHTML(next.title)}</strong>${window.OURS_APP_SHELL?.icon('chevron')||'›'}
        </button>
        <details ${expanded===next.id?'open':''}>
          <summary>${prep}更多操作</summary>
          ${renderEventTools(next)}
        </details></article>`;
    }
    lead.innerHTML=(status||back?'<div class="agenda-tags">'+back+status+'</div>':'')+content;
    return next;
  }
  function renderCalendar() {
    const year=calendarDate.getFullYear(), month=calendarDate.getMonth();
    const first=new Date(year,month,1), end=new Date(year,month+1,0);
    const filtered=filteredEvents();
    const prefix=dateToISO(first).slice(0,7);
    const inMonth=filtered.filter(event=>event.date.startsWith(prefix));
    if (!selectedDay.startsWith(prefix)) selectedDay=inMonth[0]?.date||dateToISO(first);
    const gridStart=startOfWeek(monthExpanded?first:parseDate(selectedDay));
    const weeks=monthExpanded?Math.ceil((dayDiff(end,gridStart)+1)/7):1;
    const label=$('#calendarMonthLabel');
    label.textContent=year+' 年 '+(month+1)+' 月';
    label.setAttribute('aria-expanded',String(monthExpanded));
    label.setAttribute('aria-label',label.textContent+(monthExpanded?'，收起月历':'，展开月历'));
    $('#schedulePrevMonth').setAttribute('aria-label',monthExpanded?'上个月':'上周');
    $('#scheduleNextMonth').setAttribute('aria-label',monthExpanded?'下个月':'下周');
    const cells=[];
    const days=new Set();
    for (let i=0;i<weeks*7;i++){
      const date=addDays(gridStart,i), iso=dateToISO(date);
      days.add(iso);
      const count=filtered.filter(e=>e.date===iso).length;
      cells.push(`<button type="button" class="day-cell ${monthExpanded&&date.getMonth()!==month?'outside':''}" data-select-day="${iso}"
        aria-pressed="${iso===selectedDay}" ${iso===todayISO()?'aria-current="date"':''}
        aria-label="${iso}，${count} 项安排">${date.getDate()}${count?'<i></i>':''}</button>`);
    }
    const relevant=filtered.filter(e=>e.date===selectedDay);
    const lead=renderAgendaLead(filtered);
    const rest=relevant.filter(e=>e!==lead);
    const others=(monthExpanded?inMonth:filtered.filter(e=>days.has(e.date))).filter(e=>e.date!==selectedDay&&e!==lead);
    const summary=relevant.length?(rest.length?'当天还有 '+rest.length+' 项安排':'当天共 1 项安排')
      :scheduleStatus==='all'?'这天还没有安排':'这天没有匹配的安排';
    $('#scheduleCalendar').innerHTML=`<div class="month-sheet"><div class="calendar-weekdays">${Array.from('一二三四五六日',d=>'<span>周'+d+'</span>').join('')}</div>
      <div class="calendar-grid">${cells.join('')}</div></div>
      <section class="day-agenda"><header><strong>${summary}</strong><button data-event-add-date="${selectedDay}">＋ ${relevant.length?'再加一项':'安排这天'}</button></header>
      ${rest.map(renderEventCard).join('')}
      ${others.length?'<h3>'+(monthExpanded?'本月':'本周')+'其他安排</h3>'+others.map(renderEventCard).join(''):''}</section>`;
  }

  function renderScheduleList() {
    renderAgendaLead(filteredEvents());
    const upcoming = filteredEvents().filter(event=>scheduleStatus!=='all'||event.status!=='cancelled').sort((a,b)=>Number(a.date<todayISO())-Number(b.date<todayISO()));
    $('#scheduleList').innerHTML = upcoming.length ? upcoming.map(renderEventCard).join('') : '<div class="empty-state"><strong>这段时间还没有计划</strong><p>安排一次见面，让下一次期待有具体的日期。</p><button type="button" data-event-add>安排第一次约会</button></div>';
  }

  function renderSchedule() {
    $('#scheduleCalendar').hidden = scheduleView !== 'calendar';
    $('#scheduleList').hidden = scheduleView !== 'list';
    $$('#scheduleViewToggle button').forEach(button=>{
      const active=button.dataset.scheduleView===scheduleView;
      button.classList.toggle('is-active',active);
      button.setAttribute('aria-pressed',String(active));
    });
    if (scheduleView === 'calendar') renderCalendar();
    else renderScheduleList();
  }

  function togglePrepItem(eventId, prepId, checked) {
    const event = events.find((item) => item.id === eventId);
    const prep = event?.prepItems.find((item) => item.id === prepId);
    if (!prep) return;
    prep.done = checked;
    event.updatedAt = new Date().toISOString();
    saveEvents();
    renderSchedule();
  }

  function memoryFromEvent(eventId) {
    const event = events.find((item) => item.id === eventId);
    if (!event) return;
    if (event.memoryId) {
      const linked = api.getAllMemories().find((memory) => memory.id === event.memoryId);
      if (linked) { api.openMemoryById(linked.id); return; }
      event.memoryId = '';
      saveEvents();
    }
    const existing = api.getAllMemories().find((memory) => memory.eventId === event.id);
    if (existing) { event.memoryId = existing.id; saveEvents(); api.openMemoryById(existing.id); return; }
    api.openMemoryEditor(null, {
      title: event.title, date: event.date, location: event.placeName || event.address || '',
      text: event.notes || '这一天被认真安排，也被认真记住。', eventId: event.id,
    });
  }
  const icsDate = (date) => (date instanceof Date ? dateToISO(date) : String(date).slice(0, 10)).replace(/-/g, '');
  const icsTime = (date, time) => `${icsDate(date)}T${String(time || '09:00').replace(':', '')}00`;
  const icsEscape = (text) => String(text || '').replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const icsStamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

  function eventIcsLines(event) {
    const lines = ['BEGIN:VEVENT', `UID:${icsEscape(event.id)}@ours.local`, `DTSTAMP:${icsStamp()}`];
    if (event.allDay) lines.push(`DTSTART;VALUE=DATE:${icsDate(event.date)}`);
    else {
      lines.push(`DTSTART:${icsTime(event.date, event.startTime || '09:00')}`);
      if (event.endTime) lines.push(`DTEND:${icsTime(event.date, event.endTime)}`);
    }
    lines.push(`SUMMARY:${icsEscape(event.title)}`);
    if (event.placeName || event.address) lines.push(`LOCATION:${icsEscape([event.placeName, event.address].filter(Boolean).join(' '))}`);
    if (event.notes) lines.push(`DESCRIPTION:${icsEscape(event.notes)}`);
    lines.push(`STATUS:${event.status === 'cancelled' ? 'CANCELLED' : event.status === 'confirmed' ? 'CONFIRMED' : 'TENTATIVE'}`);
    if (event.reminderEnabled) lines.push(...alarmLines(event.title, event.reminderDays));
    lines.push('END:VEVENT');
    return lines;
  }

  function alarmLines(title, days) {
    return normalizeDays(days).flatMap(n => [
      'BEGIN:VALARM', `TRIGGER:${n ? '-P' + n + 'D' : 'PT0S'}`,
      'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(title)}`, 'END:VALARM',
    ]);
  }

  function foldIcs(line) {
    let row = '', size = 0;
    for (const char of line) {
      const n = char.codePointAt(0);
      const bytes = n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4;
      if (size + bytes > 75) {
        row += '\r\n ';
        size = 1;
      }
      row += char;
      size += bytes;
    }
    return row;
  }

  function downloadIcs(filename, eventLines) {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OURS//Private Calendar//CN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...eventLines, 'END:VCALENDAR'];
    const blob = new Blob([lines.map(foldIcs).join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCalendar() {
    const included = filteredEvents().filter((event) => event.status !== 'cancelled');
    if (!included.length) { api.toast('还没有可以导出的日程。'); return; }
    downloadIcs(`OURS-calendar-${todayISO()}.ics`, included.flatMap((event) => eventIcsLines(event)));
    api.toast(`已导出 ${included.length} 个日程，时间按当前设备本地时区写入。`);
  }

  function exportReminderCalendar() {
    const lines = [];
    const settings = reminderSettings;
    const profile = store.getJSON('ours-profile-v1', {}) || {};
    const start = profile.relationshipStart ? parseDate(profile.relationshipStart) : null;
    const add = (id, title, date, days, note, yearly = false) => {
      if (!date) return;
      lines.push('BEGIN:VEVENT', `UID:${icsEscape(id)}@ours.local`, `DTSTAMP:${icsStamp()}`,
        `DTSTART;VALUE=DATE:${icsDate(date)}`, `SUMMARY:${icsEscape(title)}`, 'TRANSP:TRANSPARENT');
      if (yearly) lines.push('RRULE:FREQ=YEARLY');
      if (note) lines.push(`DESCRIPTION:${icsEscape(note)}`);
      lines.push(...alarmLines(title, days), 'END:VEVENT');
    };
    if (start && settings.anniversary.enabled) {
      add('anniversary', '恋爱纪念日', annualDate(start.getMonth()+1, start.getDate()), settings.anniversary.days, '', true);
    }
    if (settings.birthday.enabled) {
      for (const b of window.OURS_PROFILE.birthdays(profile)) {
        add(b.id, b.title, annualDate(b.month, b.day), settings.birthday.days, '', true);
      }
    }
    const next = settings.nextMeeting.enabled ? nextEvent() : null;
    for (const event of events) {
      if (!['planned','confirmed'].includes(event.status)) continue;
      if (settings.events.enabled && event.reminderEnabled) lines.push(...eventIcsLines(event));
      else if (event === next) lines.push(...eventIcsLines({...event, reminderEnabled:true, reminderDays:settings.nextMeeting.days}));
    }
    if (settings.wishes.enabled) {
      for (const wish of api.getWishes()) {
        if (!wish.done) add('wish-' + wish.id, wish.title, wish.date, settings.wishes.days);
      }
    }
    if (settings.todos.enabled) {
      const todos = store.getJSON(TODOS_KEY, []);
      if (Array.isArray(todos)) for (const todo of todos) {
        if (todo && todo.status !== 'done') add('todo-' + todo.id, todo.title, todo.dueDate, settings.todos.days, todo.notes);
      }
    }
    for (const item of settings.custom) {
      if (item.enabled !== false) add(item.id, item.title, item.date, item.days, item.note);
    }
    if (!lines.length) return api.toast('没有已开启的提醒可导出。');
    downloadIcs(`OURS-reminders-${todayISO()}.ics`, lines);
    api.toast('已导出提醒，请在系统日历中导入并检查通知。');
  }

  function renderWeeklyMenu() {
    const grid = $('#weeklyMenuGrid');
    if (!grid) return;
    const current = weekDates();
    const start = current[0], end = current[6];
    const delta = dayDiff(start, startOfWeek(new Date())) / 7;
    $('#weeklyMenuTitle').textContent = ({'-1':'上周菜单', 0:'本周菜单', 1:'下周菜单'})[delta] || '一周菜单';
    $('#weeklyMenuRange').textContent = `${start.getFullYear() !== new Date().getFullYear() ? start.getFullYear() + '年' : ''}${start.getMonth()+1}月${start.getDate()}日 — ${end.getMonth()+1}月${end.getDate()}日`;
    $('#weeklyToday').disabled = selectedMealDay === todayISO();
    const dishes = api.allDishes();
    const recipe = slot => slot?.dishId && dishes.find(dish => dish.id === slot.dishId);
    const mealName = slot => slot?.tempName || recipe(slot)?.name || (slot ? '菜谱已移除' : '');
    const dayKeys = current.map(dateToISO);
    const slots = dayKeys.flatMap(date => Object.keys(MEALS).map(type => weeklyMenu.slots[`${date}|${type}`]));
    const hasShopping = slots.some(slot => slot?.tempIngredients?.length || recipe(slot)?.ingredients?.length);
    const summaryOpen = grid.querySelector('details')?.open;
    const dayButtons = current.map((date, i) => {
      const iso = dayKeys[i], isToday = iso === todayISO();
      const count = Object.keys(MEALS).filter(type => weeklyMenu.slots[`${iso}|${type}`]).length;
      return `<button type="button" data-menu-day="${iso}" aria-label="${formatDate(date)}，已安排 ${count} 餐" aria-pressed="${iso === selectedMealDay}" ${isToday ? 'aria-current="date"' : ''}>
        <span>${isToday ? '今' : DAY_NAMES[date.getDay()].slice(-1)}</span><b>${date.getDate()}</b><i aria-hidden="true">${'•'.repeat(count)}</i></button>`;
    }).join('');
    const recipes = [];
    const dayMeals = Object.entries(MEALS).map(([type, label]) => {
      const key = `${selectedMealDay}|${type}`;
      const slot = weeklyMenu.slots[key];
      const dish = recipe(slot);
      if (dish) recipes.push({label, type});
      return `<button class="weekly-slot ${slot ? 'has-meal' : ''}" type="button" data-weekly-slot="${key}">
        <span>${label}</span><strong>${escapeHTML(mealName(slot) || '＋ 安排' + label)}</strong>
        ${slot ? `<small>${escapeHTML(String(slot.servings || 2))} 人${slot.note ? ` · ${escapeHTML(slot.note)}` : ''}</small>` : ''}
      </button>`;
    }).join('');
    const overview = dayKeys.map(iso => {
      const names = Object.keys(MEALS).map(type => mealName(weeklyMenu.slots[`${iso}|${type}`]) || '未安排');
      return `<button type="button" data-menu-day="${iso}"><time>${formatDate(iso)}</time><span>${names.map(escapeHTML).join(' · ')}</span></button>`;
    }).join('');
    const cook = recipes.map(({label,type}, index) => `<button type="button" ${index === 0 ? 'id="openTodayCooking"' : ''} data-cook-meal="${type}">做${label}</button>`).join('');
    grid.innerHTML = `<div class="meal-dates" role="group" aria-label="选择用餐日期">${dayButtons}</div>
      <article class="weekly-day ${selectedMealDay === todayISO() ? 'is-today' : ''}" data-week-date="${selectedMealDay}">
        <header><strong aria-live="polite">${formatDate(selectedMealDay)}</strong></header>${dayMeals}</article>
      ${cook ? `<div class="meal-cook">${cook}</div>` : '<p class="meal-hint">选好菜谱，就可以在这里开始做饭。</p>'}
      <details class="week-summary" ${summaryOpen ? 'open' : ''}><summary>整周安排 · ${slots.filter(Boolean).length} 餐</summary>${overview}</details>`;
    $('#generateWeeklyShopping').hidden = !hasShopping;
  }

  function openWeeklySlot(key) {
    const [date, meal] = key.split('|');
    const slot = weeklyMenu.slots[key] || {};
    const dishes = api.allDishes();
    $('#weeklySlotKey').value = key;
    $('#weeklySlotTitle').textContent = `${formatDate(date)} · ${MEALS[meal] || '用餐'}`;
    $('#weeklyDishSelect').innerHTML = '<option value="">临时菜品 / 不选菜谱</option>' + dishes.map((dish) => `<option value="${escapeHTML(dish.id)}">${escapeHTML(dish.name)} · ${escapeHTML(dish.category)}</option>`).join('');
    $('#weeklyDishSelect').value = slot.dishId || '';
    $('#weeklyTempDish').value = slot.tempName || '';
    $('#weeklyTempIngredients').value = (slot.tempIngredients || []).join('\n');
    $('#weeklyServings').value = String(slot.servings || 2);
    $('#weeklyMealNote').value = slot.note || '';
    $('#removeWeeklySlot').hidden = !weeklyMenu.slots[key];
    mealDraft.load('meal:' + key, slot.updatedAt);
    api.openDialog($('#weeklySlotLayer'), $('.weekly-slot-dialog'));
  }

  function closeWeeklySlot(event) {
    if (!mealDraft.leave(event)) return;
    api.closeDialog($('#weeklySlotLayer'), $('.weekly-slot-dialog'));
  }

  function saveWeeklySlot(event) {
    event.preventDefault();
    const key = $('#weeklySlotKey').value;
    if (!key) return;
    const dishId = $('#weeklyDishSelect').value;
    const tempName = $('#weeklyTempDish').value.trim();
    if (!dishId && !tempName) { api.toast('请选择一道菜，或写下临时菜品。'); return; }
    const slot = {
      dishId, tempName: dishId ? '' : tempName,
      tempIngredients: (dishId ? '' : $('#weeklyTempIngredients').value).split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
      servings: Math.max(1, Number($('#weeklyServings').value) || 2),
      note: $('#weeklyMealNote').value.trim(), updatedAt: new Date().toISOString(),
    };
    if (!saveWeeklySlotChange(key, slot)) return;
    mealDraft.clear();
    closeWeeklySlot();
    renderWeeklyMenu();
    renderHomeWeek();
    api.toast('这一餐已安排。');
  }

  function removeWeeklySlot() {
    const key = $('#weeklySlotKey').value;
    if (mealDraft.changed(weeklyMenu.slots[key]?.updatedAt) === false && !confirm('移除这餐安排吗？')) return;
    if (!saveWeeklySlotChange(key, null)) return;
    mealDraft.clear();
    closeWeeklySlot();
    renderWeeklyMenu();
    renderHomeWeek();
    api.toast('这一餐已经移除。');
  }

  function changeWeek(offset) {
    selectedMealDay = offset ? dateToISO(addDays(parseDate(selectedMealDay), offset * 7)) : todayISO();
    shownWeek = dateToISO(startOfWeek(parseDate(selectedMealDay)));
    renderWeeklyMenu();
  }

  function generateWeeklyShopping() {
    const dishes = api.allDishes();
    const currentDates = new Set(weekDates().map((date) => dateToISO(date)));
    const selections = Object.entries(weeklyMenu.slots).filter(([key]) => currentDates.has(key.split('|')[0])).map(([key, slot]) => {
      const dish = slot.dishId ? dishes.find((item) => item.id === slot.dishId) : null;
      if (dish) return { dishId: dish.id, servings: slot.servings };
      if (slot.tempIngredients?.length) return { id: key, ingredients: slot.tempIngredients, category: '其他' };
      return null;
    }).filter(Boolean);
    if (!selections.length) { api.toast('本周菜单还是空的。'); return; }
    api.generateShoppingFromSelections?.(selections);
    renderHomeWeek();
  }

  function startMealCooking(type) {
    const slot = weeklyMenu.slots[selectedMealDay + '|' + type];
    if (slot?.dishId) window.OURS_SECOND_PASS_API?.openCookingMode(slot.dishId);
  }

  function homeUpcomingEvent() {
    return events.filter(e=>upcoming(e)).sort((a,b)=>(a.date+a.startTime).localeCompare(b.date+b.startTime))[0];
  }

  function renderHomeWeek() {
    const grid = $('#todayWeekGrid');
    if (!grid) return;
    const now = new Date();
    const todayMeals = Object.entries(MEALS).map(([meal, label]) => {
      const slot = weeklyMenu.slots[`${todayISO()}|${meal}`];
      if (!slot) return null;
      const dish = slot.dishId ? api.allDishes().find((item) => item.id === slot.dishId) : null;
      return `${label}：${slot.tempName || dish?.name || '待定'}`;
    }).filter(Boolean);
    const shopping = api.getShopping?.() || [];
    const remainingShopping = shopping.filter((item) => !item.checked).length;
    const next = homeUpcomingEvent();
    $('#todayWeekDate').textContent = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(now);
    const dueReminders = collectDerivedReminders().filter((item) => item.triggerDate <= todayISO());
    if ($('#openRemindersFromHome')) $('#openRemindersFromHome').textContent = `提醒中心${dueReminders.length ? ` · ${dueReminders.length}` : ''} ↗`;
    const notes=store.getJSON('ours-daily-notes-v1',[]);
    const folded=new Set(store.getJSON('ours-folded-notes',[]));
    const note=Array.isArray(notes)?notes.filter(n=>n?.text && !folded.has(n.id)).sort((a,b)=>String(b.updatedAt||b.date).localeCompare(String(a.updatedAt||a.date)))[0]:null;
    const author=note && ['owner','member'].includes(note.by)? window.OURS_NAMES.name(note.by):'最近';
    const days=next?dayDiff(parseDate(next.date),now):0;
    grid.innerHTML = `
      ${note?`<button class="home-line note-line" data-read-note="${escapeHTML(note.id)}"><span>${escapeHTML(author)}的心里话</span><strong>${escapeHTML(note.text)}</strong><small>${escapeHTML(note.date)}</small></button>`:''}
      <button class="home-line" data-home-action="event" ${next?'':'hidden'}>
        <span>下一次见面</span><strong>${next ? escapeHTML(next.title) : '选个日子见面吧'}</strong>
        <small>${next ? [formatDate(next.date), !next.allDay && next.startTime,next.placeName].filter(Boolean).map(escapeHTML).join(' · ') : '添加约会'}</small>
        <b>${next ? (days===0?'今天':days+' 天后'):'＋'}</b>
      </button>
      ${todayMeals.length?`<button class="home-line brief" data-home-action="weekly">${escapeHTML(todayMeals.join(' · '))}　›</button>`:''}
      ${remainingShopping?`<button class="home-line brief" data-home-action="shopping">还有 ${remainingShopping} 项食材待买　›</button>`:''}
      ${dueReminders.length?`<button class="home-line brief" data-home-action="reminders">${dueReminders.length} 项提醒　›</button>`:''}`;
  }

  const reminderTypeLabel = { anniversary: '纪念日', birthday: '生日', event: '约会', wish: '愿望', todo: '待办', custom: '自定义' };
  const sourceLabels = { anniversary: '恋爱纪念日', birthday: '生日', nextMeeting: '下次见面', events: '约会日程', wishes: '有日期的愿望', todos: '有截止日期的待办' };

  function renderReminders() {
    const body = $('#remindersBody');
    if (!body) return;
    const reminders = collectDerivedReminders();
    const activeSources = Object.keys(sourceLabels).map((key) => {
      const setting = reminderSettings[key];
      return `<div class="reminder-source-row"><div><strong>${sourceLabels[key]}</strong><small>${setting.enabled ? '应用内显示并导出到日历' : '已关闭'}</small></div><label><input type="checkbox" data-reminder-source="${key}" ${setting.enabled ? 'checked' : ''} />开启</label><div class="reminder-day-options">${[0, 1, 3, 7].map((days) => `<label><input type="checkbox" data-reminder-day="${key}|${days}" ${setting.days.includes(days) ? 'checked' : ''} />${days === 0 ? '当天' : `${days} 天前`}</label>`).join('')}</div></div>`;
    }).join('');
    body.innerHTML = `<p class="reminder-disclaimer">这里只做应用内提示，不会伪装成系统通知。导出 .ics 后，提醒时间由系统日历负责。每年生日与纪念日使用本地日期，2 月 29 日在非闰年按 2 月 28 日显示。</p>
      <div class="reminder-list">${reminders.length ? reminders.map((item) => `<article class="reminder-item reminder-${item.type}"><span>${reminderTypeLabel[item.type] || '提醒'}</span><div><strong>${escapeHTML(item.title)}</strong><small>${escapeHTML(item.date)}${item.notes ? ` · ${escapeHTML(item.notes)}` : ''}</small></div><b>${dayDiff(parseDate(item.triggerDate), new Date(todayISO())) === 0 ? '今天提醒' : `${dayDiff(parseDate(item.triggerDate), new Date(todayISO()))} 天后`}</b></article>`).join('') : '<div class="empty-state"><strong>近期没有提醒</strong><p>纪念日、约会和有日期的愿望会出现在这里。</p></div>'}</div>
      <details class="reminder-settings" open><summary>提醒设置</summary>${activeSources}</details>
      <form class="custom-reminder-form" id="customReminderForm"><h3>添加自定义提醒</h3><div class="form-grid"><label class="field">名称<input id="customReminderTitle" maxlength="50" required placeholder="例如：给妈妈买生日礼物" /></label><label class="field">日期<input id="customReminderDate" type="date" required /></label></div><div class="form-grid"><label class="field">提前天数<input id="customReminderDays" type="number" min="0" max="365" value="0" /></label><label class="field">备注<input id="customReminderNote" maxlength="80" placeholder="可选" /></label></div><button class="text-button" type="submit">加入提醒 <span>＋</span></button></form>
      <div class="custom-reminder-list">${reminderSettings.custom.map((item) => `<div class="custom-reminder-item"><input type="checkbox" data-custom-enabled="${escapeHTML(item.id)}" ${item.enabled !== false ? 'checked' : ''} /><span>${escapeHTML(item.title)} · ${escapeHTML(item.date)}</span><button type="button" data-custom-remove="${escapeHTML(item.id)}">×</button></div>`).join('')}</div>`;
  }
  function fuzzyMatch(text, query) {
    const haystack = String(text || '').toLowerCase();
    const needle = String(query || '').toLowerCase();
    if (!needle) return true;
    if (haystack.includes(needle)) return true;
    let index = 0;
    for (const character of haystack) {
      if (character === needle[index]) index += 1;
      if (index === needle.length) return true;
    }
    return false;
  }

  function highlightText(text, query) {
    const escaped = escapeHTML(text);
    if (!query) return escaped;
    const safe = escapeHTML(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return escaped.replace(new RegExp(safe, 'gi'), (match) => `<mark>${match}</mark>`); }
    catch { return escaped; }
  }

  function collectSearchItems() {
    const results = [];
    api.getAllMemories().forEach(memory => {
      const tags = Array.isArray(memory.tags) ? memory.tags : [];
      const comments = Array.isArray(memory.comments) ? memory.comments.map(c=>c.text) : [];
      results.push({
        type:'memory', id:memory.id, title:memory.title, date:memory.date,
        subtitle:[memory.date, memory.album, memory.location, memory.text].filter(Boolean).join(' · '),
        status:memory.favorite ? '已收藏' : '已保存',
        searchText:[memory.repair,...tags,...comments].filter(Boolean).join(' ')
      });
    });
    api.allDishes().forEach((dish) => results.push({ type: 'dish', id: dish.id, title: dish.name, subtitle: `${dish.category} · ${dish.ingredients.join(' · ')}`, date: '', status: dish.category, searchText: `${dish.name} ${dish.en || ''} ${dish.category} ${dish.desc || ''} ${dish.ingredients.join(' ')} ${dish.flavor || ''}` }));
    api.getWishes().forEach((wish) => results.push({ type: 'wish', id: wish.id, title: wish.title, subtitle: wish.note || wish.date || '共同愿望', date: wish.date || '', status: wish.done ? '已完成' : '待完成', searchText: `${wish.title} ${wish.note || ''} ${wish.date || ''}` }));
    const searchTodos = store.getJSON(TODOS_KEY, []);
    if (Array.isArray(searchTodos)) searchTodos.forEach((todo) => results.push({ type: 'todo', id: todo.id, title: todo.title, subtitle: `${todo.dueDate || '没有截止日期'} · ${todo.status === 'done' ? '已完成' : '待完成'}`, date: todo.dueDate || '', status: todo.status === 'done' ? '已完成' : '待完成', searchText: `${todo.title} ${todo.notes || ''} ${todo.dueDate || ''}` }));
    const searchGifts = store.getJSON(GIFTS_KEY, []);
    if (Array.isArray(searchGifts)) searchGifts.forEach((gift) => results.push({ type: 'gift', id: gift.id, title: gift.title, subtitle: `${gift.occasion || '礼物灵感'} · ${gift.status === 'given' ? '已送出' : gift.status === 'bought' ? '已购买' : '灵感中'}`, date: gift.date || '', status: gift.status || 'idea', searchText: `${gift.title} ${gift.occasion || ''} ${gift.notes || ''} ${gift.link || ''}` }));
    const searchPreferences = store.getJSON(PREFERENCES_KEY, []);
    if (Array.isArray(searchPreferences)) searchPreferences.forEach((item) => results.push({ type: 'preference', id: item.id, title: item.title, subtitle: `${window.OURS_NAMES.name(item.person==='me'?'owner':'member')+' · '}${item.type === 'dislike' ? '不喜欢' : '喜欢'} · ${item.category || '其他'}`, date: '', status: item.type === 'dislike' ? '不喜欢' : '喜欢', searchText: `${item.title} ${item.notes || ''} ${item.category || ''}` }));
    events.forEach((event) => results.push({ type: 'event', id: event.id, title: event.title, subtitle: `${event.date} · ${event.placeName || event.address || '地点待定'} · ${eventStatusLabel(event)}`, date: event.date, status: eventStatusLabel(event), searchText: `${event.title} ${event.placeName || ''} ${event.address || ''} ${event.notes || ''} ${eventStatusLabel(event)}` }));
    const notes = store.getJSON('ours-daily-notes-v1', []);
    if (Array.isArray(notes)) notes.forEach((note) => results.push({ type: 'note', id: note.id, title: note.text.slice(0, 36), subtitle: `${note.date} · 每日心里话`, date: note.date || '', status: '日记', searchText: `${note.text} ${note.date || ''}` }));
    const dishes = api.allDishes();
    const cooking = api.getCooking();
    dishes.forEach((dish) => (cooking[dish.id]?.logs || []).forEach((log) => results.push({ type: 'cooking', id: log.id, title: dish.name, subtitle: `${log.date} · ${log.rating || '—'} 分 · ${log.notes || '做菜记录'}`, date: log.date, status: '已烹饪', searchText: `${dish.name} ${log.notes || ''} ${log.feedback || ''} ${log.date}`, dishId: dish.id })));
    return results;
  }

  function searchItems() {
    const query = $('#globalSearchInput').value.trim();
    const type = $('#searchTypeFilter').value;
    const from = $('#searchDateFrom').value;
    const to = $('#searchDateTo').value;
    const status = $('#searchStatus').value.trim().toLowerCase();
    const hasFilter = Boolean(query || from || to || status || type !== 'all');
    if (!hasFilter) return [];
    return collectSearchItems().filter((item) => {
      if (type !== 'all' && item.type !== type) return false;
      if (from && (!item.date || item.date < from)) return false;
      if (to && (!item.date || item.date > to)) return false;
      if (status && !fuzzyMatch(`${item.status} ${item.subtitle}`, status)) return false;
      return fuzzyMatch(`${item.title} ${item.subtitle} ${item.searchText}`, query);
    }).slice(0, 80);
  }

  function renderSearchResults() {
    const count=['searchTypeFilter','searchDateFrom','searchDateTo','searchStatus'].filter(id=>{
      const value=document.getElementById(id).value.trim();
      return value && value!=='all';
    }).length;
    $('#resetSearchFilters').hidden=!count;
    $('#searchMore summary').textContent=count?'筛选 · '+count:'筛选';
    const container = $('#searchResults');
    if (!container) return;
    const query = $('#globalSearchInput').value.trim();
    const results = searchItems();
    if (!query && !$('#searchDateFrom').value && !$('#searchDateTo').value && $('#searchTypeFilter').value === 'all' && !$('#searchStatus').value.trim()) {
      container.innerHTML = '<div class="empty-state"><strong>从一个关键词开始</strong><p>试试“海边”“番茄”“生日”或一个月份。</p></div>';
      return;
    }
    if (!results.length) {
      container.innerHTML = '<div class="empty-state"><strong>没有找到相关记录</strong><p>可以换一个关键词，或放宽类型和日期筛选。</p></div>';
      return;
    }
    const typeLabels = { memory: '时光', dish: '菜谱', wish: '愿望', event: '约会', note: '心里话', cooking: '做菜记录', todo: '待办', gift: '礼物', preference: '喜好' };
    container.innerHTML = results.map((item) => `<button class="search-result" type="button" data-search-type="${item.type}" data-search-id="${escapeHTML(item.id)}" ${item.dishId ? `data-search-dish="${escapeHTML(item.dishId)}"` : ''}><span>${typeLabels[item.type]}</span><div><strong>${highlightText(item.title, query)}</strong><small>${highlightText(item.subtitle, query)}</small></div><b>${escapeHTML(item.date || '')}</b></button>`).join('');
  }

  function openSearch() {
    const wasMenu = document.body.classList.contains('menu-open');
    if (wasMenu) $('#menuToggle')?.click();
    window.setTimeout(() => {
      $('#searchMore').open=false;
      api.openDialog($('#searchLayer'), $('.search-dialog'));
      $('.search-dialog').scrollTop=0;
      renderSearchResults();
      window.setTimeout(() => $('#globalSearchInput').focus({ preventScroll: true }), 80);
    }, wasMenu ? 90 : 0);
  }

  function closeSearch() { api.closeDialog($('#searchLayer'), $('.search-dialog')); }

  function openSearchResult(button) {
    const type = button.dataset.searchType;
    const id = button.dataset.searchId;
    if (type === 'dish' || type === 'cooking') {
      const search = $('#searchLayer');
      const dish = type === 'dish' ? id : button.dataset.searchDish;
      // Retain the results, scroll offset and filters beneath the recipe.
      const opened = window.OURS_APP?.openDish?.(dish, restore => {
        if (!restore) return closeSearch();
        search.hidden = false;
        document.body.classList.add('modal-open');
        button.focus({preventScroll:true});
      });
      if (opened) search.hidden = true;
      return;
    }
    closeSearch();
    if (type === 'memory') api.openMemoryById(id);
    if (type === 'event') window.setTimeout(() => openEventEditor(id), 120);
    if (['todo','gift','preference'].includes(type)) {
      const section={todo:'sharedTodos',gift:'giftShelf',preference:'preferenceShelf'}[type];
      window.OURS_APP_SHELL.navigate(type==='todo'?'plans':'us',section);
      document.querySelector('[data-'+type+'-filter="all"]')?.click();
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const item=document.querySelector('[data-'+type+'-id="'+CSS.escape(id)+'"]');
        if(!item) return api.toast('找不到这条记录');
        item.scrollIntoView({block:'center'});
        item.classList.add('is-search-target');
        setTimeout(()=>item.classList.remove('is-search-target'),1800);
      }));
    }
    if (type === 'wish') document.dispatchEvent(new CustomEvent('ours:focus-wish', { detail: { id } }));
    if(type==='note') document.dispatchEvent(new CustomEvent('ours:focus-note',{detail:{id}}));
  }
  function bindSchedule() {
    eventDraft = bindLocalDraft('#eventForm', '#cancelEventEditor', data => {
      toggleEventTimeFields();
      if (data.eventBudget || data.eventActualCost || data.eventPrepItems || data.eventWishSelect) $('.event-advanced').open = true;
    });
    $('#scheduleDrafts').onclick = e => {
      const date = e.target.closest('[data-continue-date]')?.dataset.continueDate;
      if (date) openEventEditor(null, {date});
    };
    $('#addEvent')?.addEventListener('click', () => openEventEditor(null, scheduleView === 'calendar' ? {date:selectedDay} : {}));
    $('#openReminders')?.addEventListener('click', () => { renderReminders(); api.openDialog($('#remindersLayer'), $('.reminders-dialog')); });
    $('#openRemindersFromHome')?.addEventListener('click', () => { renderReminders(); api.openDialog($('#remindersLayer'), $('.reminders-dialog')); });
    $('#closeEventEditor')?.addEventListener('click', closeEventEditor);
    $('#cancelEventEditor')?.addEventListener('click', closeEventEditor);
    $('#eventEditorBackdrop')?.addEventListener('click', closeEventEditor);
    $('#acceptDate').onclick=()=>{ $('#eventStatus').value='confirmed'; $('#eventForm').requestSubmit(); };
    $('#eventForm')?.addEventListener('submit', saveEventForm);
    $('#eventAllDay')?.addEventListener('change', toggleEventTimeFields);
    $('#deleteEvent')?.addEventListener('click', () => deleteEventById($('#eventId').value));
    const toggleTools=visible=>{
      $('#scheduleTools').hidden=!visible;
      $('#scheduleOptions').setAttribute('aria-expanded',String(visible));
    };
    $('#scheduleOptions').onclick=()=>toggleTools($('#scheduleTools').hidden);
    $('#agendaLead').onclick=e=>{
      if (e.target.closest('[data-all-events]')) { scheduleStatus='all';$('#scheduleStatusFilter').value='all';renderSchedule(); }
      if (e.target.closest('[data-show-calendar]')) { scheduleView='calendar';renderSchedule(); }
    };
    $('#scheduleViewToggle')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-schedule-view]');
      if (!button) return;
      scheduleView=button.dataset.scheduleView;
      toggleTools(false);
      renderSchedule();
    });
    function shiftCalendar(direction) {
      if (monthExpanded) calendarDate=new Date(calendarDate.getFullYear(),calendarDate.getMonth()+direction,1);
      else {
        calendarDate=addDays(parseDate(selectedDay),7*direction);
        selectedDay=dateToISO(calendarDate);
      }
      renderCalendar();
    }
    $('#calendarMonthLabel').onclick=()=>{ monthExpanded=!monthExpanded;renderCalendar(); };
    $('#schedulePrevMonth').onclick=()=>shiftCalendar(-1);
    $('#scheduleNextMonth').onclick=()=>shiftCalendar(1);
    $('#scheduleToday')?.addEventListener('click', () => { selectedDay=todayISO(); calendarDate = new Date(new Date().getFullYear(), new Date().getMonth(), 1); renderCalendar(); });
    $('#scheduleStatusFilter')?.addEventListener('change', (event) => { scheduleStatus = event.target.value; toggleTools(false);renderSchedule(); });
    $('#exportCalendarIcs')?.addEventListener('click', exportCalendar);
    document.body.addEventListener('click', (event) => {
      const day=event.target.closest('[data-select-day]');
      if(day){
        selectedDay=day.dataset.selectDay;
        calendarDate=parseDate(selectedDay);
        renderCalendar();
        $('[data-select-day="'+selectedDay+'"]').focus({preventScroll:true});
        return;
      }
      const open = event.target.closest('[data-event-open]');
      if (open) { openEventEditor(open.dataset.eventOpen); return; }
      const addDate = event.target.closest('[data-event-add-date]');
      if (addDate) { openEventEditor(null, { date: addDate.dataset.eventAddDate }); return; }
      if (event.target.closest('[data-event-add]')) { openEventEditor(); return; }
      const copy = event.target.closest('[data-event-copy]');
      if (copy) { duplicateEvent(copy.dataset.eventCopy); return; }
      const remove = event.target.closest('[data-event-remove]');
      if (remove) { deleteEventById(remove.dataset.eventRemove); return; }
      const memory = event.target.closest('[data-event-memory]');
      if (memory) { memoryFromEvent(memory.dataset.eventMemory); return; }
    });
    document.addEventListener('change', (event) => {
      const prep = event.target.closest('[data-prep-event]');
      if (prep) togglePrepItem(prep.dataset.prepEvent, prep.dataset.prepId, prep.checked);
    });
    document.addEventListener('ours:open-event', (event) => {
      if (event.detail?.id) openEventEditor(event.detail.id);
      else if (event.detail?.prefill) openEventEditor(null, event.detail.prefill);
    });
    document.addEventListener('ours:plan-wish', (event) => {
      const wish = api.getWishes().find((item) => item.id === event.detail?.id);
      if (wish) openEventEditor(null, { title: wish.title, date: wish.date, notes: wish.note || '', wishId: wish.id });
    });
  }

  function bindWeeklyMenu() {
    mealDraft = bindLocalDraft('#weeklySlotForm', '#cancelWeeklySlot');
    $('#weeklyMenuGrid')?.addEventListener('click', (event) => {
      const day = event.target.closest('[data-menu-day]');
      if (day) {
        selectedMealDay = day.dataset.menuDay;
        const fromSummary = day.closest('details');
        renderWeeklyMenu();
        const selected = $('.meal-dates [aria-pressed="true"]');
        selected.focus({ preventScroll: true });
        if (fromSummary) selected.scrollIntoView({ block: 'center' });
        return;
      }
      const cook = event.target.closest('[data-cook-meal]');
      if (cook) return startMealCooking(cook.dataset.cookMeal);
      const slot = event.target.closest('[data-weekly-slot]');
      if (slot) openWeeklySlot(slot.dataset.weeklySlot);
    });
    $('#closeWeeklySlot')?.addEventListener('click', closeWeeklySlot);
    $('#cancelWeeklySlot')?.addEventListener('click', closeWeeklySlot);
    $('#weeklySlotBackdrop')?.addEventListener('click', closeWeeklySlot);
    $('#weeklySlotForm')?.addEventListener('submit', saveWeeklySlot);
    $('#removeWeeklySlot')?.addEventListener('click', removeWeeklySlot);
    $('#generateWeeklyShopping')?.addEventListener('click', generateWeeklyShopping);
    $('#weeklyToday')?.addEventListener('click', () => changeWeek(0));
    $('#weeklyPrevWeek')?.addEventListener('click', () => changeWeek(-1));
    $('#weeklyNextWeek')?.addEventListener('click', () => changeWeek(1));
  }

  function bindHomeQuickActions() {
    document.addEventListener('click', (event) => {
      const quick = event.target.closest('[data-quick-add]');
      if (quick) {
        const type = quick.dataset.quickAdd;
        if (type === 'memory') api.openMemoryEditor();
        if (type === 'event') openEventEditor();
        if (type === 'relationship') window.OURS_RELATIONSHIP_LOG?.openEditor();
        if (type === 'wish') { $('#wishes')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); window.setTimeout(() => $('#wishInput')?.focus({ preventScroll: true }), 450); }
        if (type === 'recipe') { $('#menu')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); window.setTimeout(() => $('#addCustomDish')?.click(), 450); }
        if (type === 'note') { $('#daily')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); window.setTimeout(() => $('#dailyNoteInput')?.focus({ preventScroll: true }), 450); }
        return;
      }
      const note=event.target.closest('[data-read-note]');
      if(note) document.dispatchEvent(new CustomEvent('ours:focus-note',{detail:{id:note.dataset.readNote}}));
      const card = event.target.closest('[data-home-action]');
      if (card) {
        const action = card.dataset.homeAction;
        if (action === 'event') { const next = homeUpcomingEvent(); if (next) openEventEditor(next.id); else openEventEditor(); }
        if (action === 'relationship') { window.OURS_RELATIONSHIP_LOG?.openList(); }
        if (action === 'reminders') { renderReminders(); api.openDialog($('#remindersLayer'), $('.reminders-dialog')); }
        if (action === 'weekly') { changeWeek(0); window.OURS_APP_SHELL.navigate('life','weeklyMenuCard'); }
        if (action === 'shopping') { api.renderShopping?.(); api.openDialog($('#shoppingLayer'), $('#shoppingDrawer')); }
        if (action === 'wish') window.OURS_APP_SHELL.navigate('plans','wishes');
        if (action === 'memory') { const memory = api.getAllMemories().find((item) => !item.seed || item.updatedAt); if (memory) api.openMemoryById(memory.id); else api.openMemoryEditor(); }
        return;
      }
    });
  }
  function closeReminders() { api.closeDialog($('#remindersLayer'), $('.reminders-dialog')); }

  function bindReminders() {
    $('#closeReminders')?.addEventListener('click', closeReminders);
    $('#remindersBackdrop')?.addEventListener('click', closeReminders);
    $('#exportRemindersIcs')?.addEventListener('click', exportReminderCalendar);
    $('#remindersBody')?.addEventListener('change', (event) => {
      const source = event.target.closest('[data-reminder-source]');
      if (source) {
        reminderSettings[source.dataset.reminderSource].enabled = source.checked;
        saveReminderSettings();
        renderReminders();
        renderHomeWeek();
        return;
      }
      const dayOption = event.target.closest('[data-reminder-day]');
      if (dayOption) {
        const [key, day] = dayOption.dataset.reminderDay.split('|');
        const nextDays = new Set(reminderSettings[key].days);
        if (dayOption.checked) nextDays.add(Number(day));
        else nextDays.delete(Number(day));
        reminderSettings[key].days = normalizeDays([...nextDays]);
        saveReminderSettings();
        renderReminders();
        renderHomeWeek();
        return;
      }
      const custom = event.target.closest('[data-custom-enabled]');
      if (custom) {
        const item = reminderSettings.custom.find((entry) => entry.id === custom.dataset.customEnabled);
        if (item) item.enabled = custom.checked;
        saveReminderSettings();
        renderReminders();
        renderHomeWeek();
      }
    });
    $('#remindersBody')?.addEventListener('click', (event) => {
      const remove = event.target.closest('[data-custom-remove]');
      if (!remove) return;
      reminderSettings.custom = reminderSettings.custom.filter((item) => item.id !== remove.dataset.customRemove);
      saveReminderSettings();
      renderReminders();
      renderHomeWeek();
    });
    $('#remindersBody')?.addEventListener('submit', (event) => {
      if (event.target.id !== 'customReminderForm') return;
      event.preventDefault();
      const title = $('#customReminderTitle').value.trim();
      const date = $('#customReminderDate').value;
      if (!title || !date) return;
      reminderSettings.custom.push({ id: uid('reminder'), title, date, days: normalizeDays([Number($('#customReminderDays').value) || 0]), note: $('#customReminderNote').value.trim(), enabled: true });
      saveReminderSettings();
      renderReminders();
      renderHomeWeek();
      api.toast('自定义提醒已经加入。');
    });
  }

  function bindSearch() {
    $('#openSearch')?.addEventListener('click', openSearch);
    $('#openSearchMobile')?.addEventListener('click', openSearch);
    $('#closeSearch')?.addEventListener('click', closeSearch);
    $('#searchBackdrop')?.addEventListener('click', closeSearch);
    let searchTimer = 0;
    const schedule = () => { window.clearTimeout(searchTimer); searchTimer = window.setTimeout(renderSearchResults, 120); };
    $('#globalSearchInput')?.addEventListener('input', schedule);
    $('#resetSearchFilters').addEventListener('click',()=>{
      $('#searchTypeFilter').value='all';
      for(const id of ['searchDateFrom','searchDateTo','searchStatus']) document.getElementById(id).value='';
      renderSearchResults();
      $('#searchMore summary').focus();
    });
    ['searchTypeFilter', 'searchDateFrom', 'searchDateTo', 'searchStatus'].forEach((id) => $(`#${id}`)?.addEventListener('change', renderSearchResults));
    $('#searchResults')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-search-id]');
      if (button) openSearchResult(button);
    });
    document.addEventListener('keydown', (event) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); openSearch(); return;
      }
      if (event.key === '/' && !typing) { event.preventDefault(); openSearch(); return; }
      if (event.key !== 'Escape') return;
      if (!$('#searchLayer').hidden) closeSearch();
      else if (!$('#remindersLayer').hidden) closeReminders();
      else if (!$('#eventEditorLayer').hidden) closeEventEditor();
      else if (!$('#weeklySlotLayer').hidden) closeWeeklySlot();
    });
  }

  const byteLabel=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
  let backupRun=0;
  async function showBackupInfo(){
    if($('#appSiteFooter')?.hidden || !$('#backupPhotoInfo'))return;
    const run=++backupRun;
    const meta=store.getJSON(BACKUP_META_KEY,null);
    const last=meta?.lastExportedAt?new Date(meta.lastExportedAt):null;
    $('#backupLast').textContent=last && Number.isFinite(last.valueOf())
      ?last.toLocaleString('zh-CN',{dateStyle:'medium',timeStyle:'short',hour12:false})+' · '+byteLabel(meta.lastExportBytes||0)
      :'还没有导出记录';
    try{
      const [ids,size]=await Promise.all([store.listPhotoIds(),store.photoBytes()]);
      if(run===backupRun)$('#backupPhotoInfo').textContent=ids.length?ids.length+' 张 · '+byteLabel(size):'暂无照片';
    }catch{
      if(run===backupRun)$('#backupPhotoInfo').textContent='暂时无法读取';
    }
  }

  const activeRoute = () => window.OURS_APP_SHELL?.currentRoute?.() || 'today';
  function renderVisibleLifeTools(route = activeRoute()) {
    if (route === 'today') renderHomeWeek();
    if (route === 'plans') { renderSchedule(); renderDraftLinks(); }
    if (route === 'life') renderWeeklyMenu();
    if (!$('#remindersLayer')?.hidden) renderReminders();
    if(route==='us')showBackupInfo();
  }

  function refreshLifeData() {
    events = loadEvents();
    reminderSettings = loadReminderSettings();
    const storedMenu = store.getJSON(WEEKLY_MENU_KEY, null);
    weeklyMenu = storedMenu?.slots && typeof storedMenu.slots === 'object' ? storedMenu : { weekStart: dateToISO(startOfWeek(new Date())), slots: {} };
    syncEventMemoryLinks();
  }

  function initLifeTools() {
    migrateLegacyNextMeeting();
    syncNextMeeting();
    bindSchedule();
    bindWeeklyMenu();
    bindHomeQuickActions();
    bindReminders();
    bindSearch();
    refreshLifeData();
    renderVisibleLifeTools();
    document.addEventListener('ours:data-changed', () => {
      refreshLifeData();
      renderVisibleLifeTools();
    });
    document.addEventListener('ours:route-changed', (event) => renderVisibleLifeTools(event.detail?.route));
    document.addEventListener('ours:section',e=>{
      if(e.detail.anchor==='appSiteFooter')queueMicrotask(showBackupInfo);
    });
    document.addEventListener('ours:photo-changed',()=>{if(activeRoute()==='us')showBackupInfo()});
    window.setInterval(() => {
      if (activeRoute()==='today') {renderHomeWeek();window.OURS_PAIR?.refresh();}
    },60000);
  }

  window.OURS_LIFE_TOOLS = {
    openEventEditor,
    openSearch,
    events: () => events.slice(),
    nextEvent, homeUpcomingEvent, annualDate, dayDiff,
    reminders: collectDerivedReminders,
    renderHomeWeek,
    renderReminders,
    exportCalendar,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initLifeTools, { once: true });
  else initLifeTools();
})();
