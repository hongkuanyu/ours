(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const config = window.OURS_CLOUD_CONFIG || {};
  const store = window.OURS_STORE;
  const pair = window.OURS_PAIR;
  const sessionKey = 'ours-cloud-session-v1';
  const syncMetaKey = 'ours-cloud-sync-v1';
  const queueKey = 'ours-cloud-queue-v1';
  const conflictsKey = 'ours-cloud-conflicts-v1';
  const settingsKey = 'ours-cloud-settings-v1';
  const coupleKey = 'ours-cloud-couple-v1';
  const notifyGuardKey = 'ours-cloud-notify-guard-v1';
  const configured = Boolean(String(config.url || '').match(/^https?:\/\//) && String(config.anonKey || '').length > 20);
  const configuredLocalhost = Boolean(String(config.url || '').match(/^http:\/\/(127\.0\.0\.1|localhost)/));
  const cloudEnabled = configured && (String(config.url).startsWith('https://') || configuredLocalhost);
  const bucket = config.coupleBucket || 'ours-couple-media';
  const localRecordKeys = [
    'ours-supper-last-order-v2', 'ours-custom-dishes-v1',
    'ours-supper-wishes-v2', 'ours-supper-heart-v2', 'ours-memories-v1',
    'ours-cooking-v1', 'ours-shopping-v1', 'ours-next-meeting-v1',
    'ours-daily-notes-v1', 'ours-profile-v1', 'ours-events-v1',
    'ours-reminders-v1', 'ours-weekly-menu-v1', 'ours-todos-v1',
    'ours-preferences-v1',
    'ours-relationship-log-v1'
  ];
  const recordLabels = {
    'ours-supper-wishes-v2': '共同愿望',
    'ours-memories-v1': '回忆与照片关联',
    'ours-events-v1': '日程',
    'ours-reminders-v1': '提醒设置',
    'ours-weekly-menu-v1': '每周菜单',
    'ours-shopping-v1': '采购清单',
    'ours-todos-v1': '共同待办',
    'ours-preferences-v1': '喜好',
    'ours-daily-notes-v1': '心里话',
    'ours-supper-last-order-v2':'本次菜单','ours-supper-heart-v2':'爱心',
    'ours-custom-dishes-v1':'自建菜谱','ours-next-meeting-v1':'见面日期','ours-relationship-log-v1':'共同记录',
    'ours-profile-v1': '双人档案',
    'ours-cooking-v1': '做菜记录',
  };

  let session = store?.getJSON(sessionKey, null) || null;
  let syncMeta = store?.getJSON(syncMetaKey, {}) || {};
  let queue = (store?.getJSON(queueKey, []) || []).filter((item) => localRecordKeys.includes(item.key));
  let conflicts = Object.fromEntries(Object.entries(store?.getJSON(conflictsKey, {}) || {}).filter(([key]) => localRecordKeys.includes(key)));
  saveLocal(queueKey, queue);
  saveLocal(conflictsKey, conflicts);
  let settings = store?.getJSON(settingsKey, { autoSync: true, syncEnabled: false }) || { autoSync: true, syncEnabled: false };
  if (typeof settings.syncEnabled !== 'boolean') settings.syncEnabled = false;
  if (typeof settings.notificationBaselineReady !== 'boolean') settings.notificationBaselineReady = Boolean(syncMeta.lastSyncAt);
  let couple = store?.getJSON(coupleKey, null) || null;
  let applyingRemote = false;
  let remoteAppliedThisSync = false;
  let syncing = false;
  let syncTimer = 0;
  let statusText = '';
  let lastError = '';
  let registrationHint = '';
  let invite = null;
  let pairStatus = null;
  let pairError = '';
  let checkingAccount = Boolean(session?.access_token);
  let busy = false;
  let signupMode = false;
  let lookupFailed = false;
  let requestId = 0;
  let enteringCode = pair.intent()==='join';
  let authEmail = '';
  const joined = () => Boolean(session?.access_token && couple?.id && pairStatus?.partner_joined_at);

  function applyCouple(row) {
    const next = row?.couple_id ? { id: row.couple_id, name: row.name || '我们的双人空间',
      role: row.role, userId: session.user.id } : null;
    if (couple?.id !== next?.id || couple?.userId !== next?.userId) {
      pairStatus = null;
      pairError = '';
      invite = null;
      requestId++;
    }
    if (next) {
      const scope = session.user.id + '/' + next.id;
      const sameLegacySpace = !settings.scope && couple?.id === next.id && (!couple.userId || couple.userId === session.user.id);
      if (settings.scope !== scope && !sameLegacySpace) {
        // Do not inherit a previous account's upload consent or pending mutations.
        settings = { autoSync: true, syncEnabled: false, notificationBaselineReady: false };
        queue = [];
        conflicts = {};
        syncMeta = {};
        saveLocal(queueKey, queue);
        saveLocal(conflictsKey, conflicts);
        saveLocal(syncMetaKey, syncMeta);
      }
      settings.scope = scope;
      saveLocal(settingsKey, settings);
    }
    couple = next;
    saveLocal(coupleKey, next);
  }

  async function refreshPair(synced = false) {
    if (!session?.access_token || !couple?.id || (!synced && syncing)) return;
    const id = ++requestId;
    const wasJoined = joined();
    try {
      const rows = await rpc('ours_pair_status', { p_couple_id: couple.id, p_synced: synced });
      if (requestId !== id) return;
      const row = rows?.[0];
      if (!['owner', 'member'].includes(row?.my_role)) throw new Error('无法确认成员身份。');
      pairStatus = row;
      couple.role = row.my_role;
      pairError = '';
      if (joined()) invite = null;
      if (wasJoined !== joined()) emitCloudSessionChanged();
      return row;
    } catch (error) {
      if (requestId === id) pairError = '暂时无法更新配对状态，请稍后刷新。';
      if (synced) throw new Error('内容已同步，时间未能上报，请重试。');
    } finally {
      if (requestId === id && !synced) renderCloudPanel();
    }
  }

  function saveLocal(key, value) {
    return store?.setJSON(key, value) || false;
  }

  function userFacingCloudError(error) {
    const message = String(error?.message || error || '操作失败');
    if (/failed to fetch|networkerror|load failed|fetch failed|econnreset|connection reset/i.test(message)) {
      return '暂时连不上双人空间，请检查网络后重试。';
    }
    if (/OURS_NOTE_(AUTHOR|WITHDRAWN)/.test(message)) return '这条心里话已撤回或只能由原作者修改。本机文字仍保留，请核对留言。';
    if (/OURS_NOTE_FORMAT/.test(message)) return '有一条旧留言格式异常，请先导出备份。';
    if (/INVITE_INVALID_OR_EXPIRED/.test(message)) return '邀请已过期或已用过，请对方重新生成二维码。';
    if (/COUPLE_FULL/.test(message)) return '这个空间已经有两位成员了。';
    if (/ALREADY_IN_COUPLE/.test(message)) return '你已经有双人空间了，请重新登录查看。';
    if (/Invalid login credentials/i.test(message)) return '邮箱或密码不正确，请检查后重试。';
    if (/Email not confirmed/i.test(message)) return '请先点击注册邮件里的验证链接，再回来登录。';
    if (/email rate limit/i.test(message)) return '验证邮件发送频繁，请稍后再试。';
    return message;
  }

  function emitCloudSessionChanged() {
    window.dispatchEvent(new CustomEvent('ours:cloud-session-changed', {
      detail: {
        configured: cloudEnabled,
        authenticated: Boolean(session?.access_token),
        paired: joined(),
        user: session?.user || null,
        couple: couple || null,
      },
    }));
  }

  function notificationsAllowedForQueue() {
    if (!settings.notificationBaselineReady) return false;
    return !window.OURS_DEVICE.getItem(notifyGuardKey);
  }

  function baseUrl(path = '') {
    return `${String(config.url || '').replace(/\/$/, '')}${path}`;
  }

  function headers(withAuth = true) {
    const result = {
      apikey: config.anonKey,
      'Content-Type': 'application/json',
    };
    if (withAuth && session?.access_token) result.Authorization = `Bearer ${session.access_token}`;
    return result;
  }

  function normalizeSession(payload) {
    if (!payload?.access_token) return null;
    return {
      access_token: payload.access_token,
      refresh_token: payload.refresh_token || '',
      expires_at: Number(payload.expires_at) || Math.floor(Date.now() / 1000) + Math.max(30, Number(payload.expires_in) || 3600),
      token_type: payload.token_type || 'bearer',
      user: payload.user || session?.user || null,
    };
  }

  function persistSession(next) {
    if(!window.OURS_DEVICE.changeSession(next)) {
      session=null;
      throw new Error('正在切换账户…');
    }
    session=next;
  }

  // App resume can wake the activity feed and the sync loop together.
  // Share one renewal and ignore its result if this tab has since signed out.
  let renewing = null;
  function refreshSession() {
    if (!session?.refresh_token || !cloudEnabled) return null;
    if (!renewing) renewing = renewSession(session).finally(() => { renewing = null; });
    return renewing;
  }

  async function renewSession(previous) {
    const response = await fetch(baseUrl('/auth/v1/token?grant_type=refresh_token'), {
      method: 'POST',
      headers: headers(false),
      body: JSON.stringify({ refresh_token: previous.refresh_token }),
    });
    if (session !== previous) throw new Error('登录状态已变化，请重试。');
    if (!response.ok) {
      if (response.status === 400 || response.status === 401) {
        persistSession(null);
        applyCouple(null);
        emitCloudSessionChanged();
        throw new Error('登录已过期，请重新登录。');
      }
      throw new Error('暂时无法续期，请稍后重试。');
    }
    const next = normalizeSession(await response.json());
    if (session !== previous) throw new Error('登录状态已变化，请重试。');
    if (next) persistSession(next);
    return next;
  }

  async function apiFetch(path, options = {}, retry = true) {
    if (!cloudEnabled) throw new Error('云端尚未配置。');
    if (session?.expires_at && session.expires_at < Math.floor(Date.now() / 1000) + 30) await refreshSession();
    const response = await fetch(baseUrl(path), {
      ...options,
      headers: { ...headers(options.auth !== false), ...(options.headers || {}) },
    });
    if (response.status === 401 && retry && session?.refresh_token) {
      await refreshSession();
      return apiFetch(path, options, false);
    }
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!response.ok) throw new Error(data?.msg || data?.message || data?.error_description || `云端请求失败 (${response.status})`);
    return data;
  }

  async function rpc(functionName, args = {}) {
    return apiFetch(`/rest/v1/rpc/${functionName}`, {
      method: 'POST',
      body: JSON.stringify(args),
    });
  }

  async function signIn(email, password) {
    const payload = await apiFetch('/auth/v1/token?grant_type=password', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ email, password }),
    });
    persistSession(normalizeSession(payload));
    statusText = '已登录';
    await loadCouple();
    renderCloudPanel();
    emitCloudSessionChanged();
  }

  async function signUp(email, password, displayName) {
    const payload = await apiFetch('/auth/v1/signup', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ email, password, data: { display_name: displayName || '' } }),
    });
    if (payload?.access_token) {
      persistSession(normalizeSession(payload));
      statusText = '已登录';
    } else registrationHint = payload?.user?.identities?.length === 0 ? '这个邮箱已经注册，请直接登录。' : '请查收验证邮件，验证后回到本页登录。';
    await loadCouple();
    renderCloudPanel();
    emitCloudSessionChanged();
  }

  async function signOut() {
    try { if (session?.access_token) await apiFetch('/auth/v1/logout', { method: 'POST' }); } catch {}
    clearTimeout(syncTimer);
    pair.forget();
    pair.clearIntent();
    session=null;
    window.OURS_DEVICE.changeSession(null);
  }

  async function loadCouple() {
    if (!session?.access_token) { couple = null; return null; }
    let result;
    try {
      result = await rpc('ours_my_couple');
      lookupFailed = false;
    } catch (error) {
      lookupFailed = true;
      throw error;
    }
    const row = Array.isArray(result) ? result[0] : result;
    applyCouple(row);
    if (couple) {
      statusText = '已登录';
      await refreshPair();
    }
    return couple;
  }

  async function createCouple(name) {
    const [row] = await rpc('ours_create_couple', { p_name: name || '我们的双人空间' });
    applyCouple({ ...row, role: 'owner' });
    emitCloudSessionChanged();
    return couple;
  }

  async function createInvite() {
    if (couple?.role !== 'owner' || joined()) throw new Error('请先确认空间和成员状态。');
    const [row] = await rpc('ours_create_invite', { p_couple_id: couple.id });
    const token = pair.parseInvite(row?.invite_code);
    if (!token) throw new Error('生成邀请失败，请重试。');
    invite = { token, expires: row.expires_at };
    return token;
  }

  async function acceptInvite(code) {
    const token = pair.parseInvite(code);
    if (!token) throw new Error('请粘贴完整的邀请链接或邀请码。');
    const [row] = await rpc('ours_accept_invite', { p_token: token });
    applyCouple({ ...row, role: 'member' });
    pair.forget();
    enteringCode = false;
    emitCloudSessionChanged();
    return couple;
  }

  function getMeta(key) {
    return syncMeta.versions?.[key] ? { version: syncMeta.versions[key], raw: syncMeta.syncedRaw?.[key] || '' } : { version: 0, raw: '' };
  }

  function setMeta(key, version, raw) {
    if (!syncMeta.versions) syncMeta.versions = {};
    if (!syncMeta.syncedRaw) syncMeta.syncedRaw = {};
    syncMeta.versions[key] = Number(version) || 0;
    syncMeta.syncedRaw[key] = raw;
    saveLocal(syncMetaKey, syncMeta);
  }

  function currentRaw(key) {
    return window.OURS_DEVICE.getItem(key);
  }

  function removeQueueKey(key) {
    queue = queue.filter((item) => item.key !== key);
    saveLocal(queueKey, queue);
  }

  const notesKey = 'ours-daily-notes-v1';
  let savedSnapshot = '', savedNotes = new Map();
  function acknowledgedNotes() {
    const raw = getMeta(notesKey).raw;
    if (raw !== savedSnapshot) {
      savedSnapshot = raw;
      const rows = JSON.parse(raw || '[]');
      savedNotes = new Map((Array.isArray(rows) ? rows : []).map(n => [n.id,n]));
    }
    return savedNotes;
  }
  function noteState(note) {
    if (!session?.access_token || !couple?.id) return '仅本机';
    const saved = acknowledgedNotes().get(note.id);
    if (saved && canonical(note) === canonical(saved)) return '已同步';
    if (!settings.syncEnabled) return '本机保存 · 同步暂停';
    if (conflicts[notesKey]) return '需确认修改';
    if (!navigator.onLine) return '已存本机 · 等待联网';
    if (syncing) return '同步中';
    if (lastError) return '同步失败 · 重试';
    return settings.autoSync ? '待同步' : '待手动同步';
  }

  // Repair queued changes from pre-author-protection clients. A private copy
  // stays on this device if a user had typed over someone else's original.
  function retainPrivateNotes(copies) {
    const recovered=store.getJSON('ours-private-note-copies',[]);
    for (const n of copies) if (!recovered.some(m=>m.id===n.id && m.text===n.text)) {
      recovered.push({id:n.id,text:String(n.text||''),date:n.date});
    }
    if (!store.setJSON('ours-private-note-copies',recovered)) throw Error('本机空间不足，暂未处理旧版留言。');
  }
  function reconcileWithdrawn(item,message) {
    if (item.key!==notesKey || !message.startsWith('OURS_NOTE_WITHDRAWN:')) return false;
    const ids=new Set(JSON.parse(message.slice(message.indexOf(':')+1)));
    const latest=store.getJSON(notesKey,[]);
    if (!Array.isArray(latest) || !item.payload.some(n=>ids.has(n.id))) return false;
    const copies=latest.filter(n=>ids.has(n.id));
    if (copies.length) {
      retainPrivateNotes(copies);
      if (!store.setJSON(notesKey,latest.filter(n=>!ids.has(n.id)))) throw Error('本机空间不足，未能处理已撤回的留言。');
    }
    removeQueueKey(notesKey);
    enqueueLocalChange(notesKey);
    remoteAppliedThisSync=true;
    document.dispatchEvent(new CustomEvent('ours:notes-reconciled'));
    return true;
  }
  function guardLocalNotes() {
    const list = store.getJSON(notesKey, null);
    if (!Array.isArray(list)) return;
    const base = acknowledgedNotes();
    const role = couple?.role;
    const kept = [], copies = [];
    const seen = new Set();
    for (const n of list) {
      const previous = base.get(n.id);
      seen.add(n.id);
      if (previous && previous.by !== role) {
        if (n.text !== previous.text) copies.push(n);
        kept.push(previous);
      } else if (n.by === 'local' && n.pendingAuthor && !previous) {
        const {pendingAuthor, ...note} = n;
        kept.push({...note,by:role});
      } else if (previous) {
        kept.push({...n, by:previous.by, createdAt:previous.createdAt, replyTo:previous.replyTo});
      } else if (getMeta(notesKey).version && ['owner','member'].includes(n.by) && n.by !== role) {
        copies.push(n);
      } else kept.push(n);
    }
    for (const n of base.values()) if (n.by !== role && !seen.has(n.id)) kept.push(n);
    const equivalent = base.size && canonical(kept) === canonical([...base.values()]);
    if (canonical(kept) === canonical(list)) {
      if (equivalent && currentRaw(notesKey) !== getMeta(notesKey).raw) store.setJSON(notesKey,[...base.values()]);
      return;
    }
    if (copies.length) retainPrivateNotes(copies);
    if (!store.setJSON(notesKey,equivalent ? [...base.values()] : kept)) throw Error('本机空间不足，无法保留原留言。');
    remoteAppliedThisSync = true;
    document.dispatchEvent(new CustomEvent('ours:notes-reconciled'));
  }

  function enqueueLocalChange(key, { force = false } = {}) {
    if (!localRecordKeys.includes(key) || !couple?.id || !cloudEnabled || !settings.syncEnabled) return false;
    if (key === notesKey) guardLocalNotes();
    const raw = currentRaw(key);
    if (raw === null || (!force && raw === getMeta(key).raw)) {
      // Edits can be reverted while offline, before the queued change was sent.
      if (queue.some(item => item.key === key)) removeQueueKey(key);
      return false;
    }
    if (conflicts[key]) return false;
    if (!force && queue.some(item => item.key === key && item.raw === raw && item.baseVersion === getMeta(key).version)) return false;
    let payload;
    try { payload = JSON.parse(raw); } catch { return false; }
    removeQueueKey(key);
    queue.push({
      mutationId: crypto.randomUUID(),
      key,
      payload,
      raw,
      baseVersion: getMeta(key).version,
      notify: notificationsAllowedForQueue(),
      createdAt: new Date().toISOString(),
    });
    saveLocal(queueKey, queue);
    return true;
  }

  function scanLocalChanges() {
    if (applyingRemote) return;
    localRecordKeys.forEach((key) => enqueueLocalChange(key));
  }

  // Merge independent moments using their last acknowledged snapshot as the base.
  // Do not pick a winner when both members changed the same field.
  function mergeRows(base, local, remote, fields = true, prefer = '') {
    const valid = rows => Array.isArray(rows) && rows.every(r=>typeof r?.id==='string' && r.id)
      && new Set(rows.map(r=>r.id)).size === rows.length;
    if (![base,local,remote].every(valid)) return null;
    const byId = rows => new Map(rows.map(item=>[item.id,item]));
    const [before, mine, theirs] = [base,local,remote].map(byId);
    const equal = (a,b) => canonical(a) === canonical(b);
    const result = [];
    for (const id of new Set([...theirs.keys(),...mine.keys()])) {
      const a=mine.get(id), b=theirs.get(id), old=before.get(id);
      let value;
      if (equal(a,b) || equal(b,old)) value=a;
      else if (equal(a,old)) value=b;
      else {
        if (!fields || !a || !b || !old || a.deleted || b.deleted) {
          if(!prefer)return null;
          const selected=prefer==='local'?a:b;
          if(selected)result.push(selected);
          continue;
        }
        value={};
        for (const k of new Set([...Object.keys(a),...Object.keys(b)])) {
          if (k==='__proto__') return null;
          if (equal(a[k],b[k]) || equal(old[k],b[k])) value[k]=a[k];
          else if (equal(old[k],a[k])) value[k]=b[k];
          else if (k==='updatedAt') value[k]=[a[k],b[k]].sort().pop();
          else if(k==='interest' && a[k] && b[k]){
            value[k]={...old[k]};
            for(const role of ['owner','member']){
              const x=a[k][role],y=b[k][role],z=old[k]?.[role];
              if(x!==y && x!==z && y!==z && !prefer)return null;
              value[k][role]=x===z?y:y===z?x:prefer==='local'?x:y;
            }
          }
          else if (k==='comments') {
            value[k]=mergeRows(old[k]||[],a[k],b[k],false,prefer);
            if (!value[k]) return null;
          } else if(prefer) value[k]=prefer==='local'?a[k]:b[k];
          else return null;
        }
      }
      if (value) result.push(value);
    }
    return result;
  }

  // Device navigation is not part of the shared menu. Use the date and meal
  // as a stable identity, so different edits (including deletions) commute.
  const WEEKLY_KEY = 'ours-weekly-menu-v1';
  function mealContent(meal) {
    if (!meal) return null;
    const { updatedAt, ...content } = meal;
    return canonical(content);
  }
  function mergeMeals(base, mine, other, choices = {}) {
    if (!mine?.slots || !other?.slots) return null;
    const merged = { ...other, slots: {} };
    const pending = [];
    const keys = new Set([...Object.keys(mine.slots), ...Object.keys(other.slots)]);
    for (const key of [...keys].sort()) {
      const before = mealContent(base?.slots?.[key]);
      const local = mine.slots[key], remote = other.slots[key];
      const a = mealContent(local), b = mealContent(remote);
      let value;
      if (a === b || a === before) value = remote;
      else if (b === before) value = local;
      else if (choices[key]?.local === a && choices[key]?.remote === b) {
        value = choices[key].choice === 'local' ? local : remote;
      } else {
        pending.push({ key, local, remote });
        continue;
      }
      if (value) merged.slots[key] = value;
    }
    return { merged, pending };
  }

  function describeMeal(key, meal) {
    const [date, type] = key.split('|');
    const dish = meal && window.OURS_APP?.getAllDishes?.().find(d => d.id === meal.dishId);
    const details = meal ? [meal.tempName || dish?.name || meal.dishId || '菜谱',
      (meal.servings || 2) + ' 人', meal.tempIngredients?.join('、'), meal.note] : ['已移除'];
    return [date, type === 'lunch' ? '午餐' : '晚餐', ...details].filter(Boolean).join(' · ');
  }

  const rowLists=new Set(['ours-memories-v1','ours-daily-notes-v1','ours-todos-v1','ours-events-v1',
    'ours-supper-wishes-v2','ours-preferences-v1','ours-custom-dishes-v1','ours-shopping-v1','ours-relationship-log-v1']);
  function mergeRecord(item,row,prefer='') {
    const hearts=item.key==='ours-supper-heart-v2';
    const profile=item.key==='ours-profile-v1';
    const weekly = item.key === WEEKLY_KEY;
    if (!hearts && !profile && !weekly && !rowLists.has(item.key)) return false;
    const meta=getMeta(item.key);
    if (meta.version && !meta.raw) return false;
    const local=JSON.parse(currentRaw(item.key)||'[]');
    const meals = weekly && mergeMeals(JSON.parse(meta.raw || '{}'), local, row.payload, item.choices);
    if (weekly && (!meals || meals.pending.length)) return false;
    const merged=weekly ? meals.merged : profile?window.OURS_PROFILE.merge(JSON.parse(meta.raw||'{}'),local,row.payload,prefer)
      :hearts?window.OURS_HEARTS.merge(local,row.payload)
      :mergeRows(JSON.parse(meta.raw||'[]'),local,row.payload,true,prefer);
    if (!merged) return false;
    const same=canonical(merged)===canonical(row.payload);
    const raw=JSON.stringify(same?row.payload:merged);
    if(!store.setJSON(item.key, JSON.parse(raw))) throw new Error('空间不足，未合并记录。');
    removeQueueKey(item.key);
    setMeta(item.key,row.version,JSON.stringify(row.payload));
    if (!same) enqueueLocalChange(item.key);
    remoteAppliedThisSync=true;
    return true;
  }

  async function flushQueue(retryMerge = true) {
    if (!session?.access_token || !couple?.id || !navigator.onLine) return;
    const pending = queue.slice();
    for (const item of pending) {
      if (!queue.includes(item) || conflicts[item.key]) continue;
      let response;
      try {
        response=await rpc('ours_push_record', {
          p_couple_id: couple.id,
          p_record_key: item.key,
          p_payload: item.payload,
          p_base_version: item.baseVersion,
          p_mutation_id: item.mutationId,
          p_notify: item.notify === true,
        });
      } catch(error) {
        if (reconcileWithdrawn(item,error.message)) continue;
        throw error;
      }
      const row = Array.isArray(response) ? response[0] : response;
      if (row?.status === 'ok') {
        // Retried mutations may receive a fresher server snapshot than the submitted one.
        if (item.key === notesKey && Array.isArray(row.payload) && canonical(row.payload)!==canonical(item.payload)) {
          setMeta(item.key, row.version, JSON.stringify(row.payload));
          if (currentRaw(item.key) === item.raw) {
            applyRemoteRecord(item.key,row.payload,row.version);
            remoteAppliedThisSync = true;
          }
        } else setMeta(item.key, row.version, item.raw);
        removeQueueKey(item.key);
        // A second edit may have arrived while this request was in flight.
        enqueueLocalChange(item.key);
      } else if (row?.status === 'conflict') {
        if(!getMeta(item.key).version && untouchedSeed(item.key,JSON.parse(currentRaw(item.key)||'null'))){
          applyRemoteRecord(item.key,row.payload,row.version);
          removeQueueKey(item.key);
          remoteAppliedThisSync=true;
          continue;
        }
        if (mergeRecord(item,row)) continue;
        conflicts[item.key] = {
          key: item.key,
          local: item.payload,
          localRaw: item.raw,
          remote: row.payload ?? null,
          remoteVersion: Number(row.version) || 0,
          detectedAt: new Date().toISOString(),
        };
        removeQueueKey(item.key);
        saveLocal(conflictsKey, conflicts);
      } else {
        throw new Error('云端未确认收到记录，请重试。');
      }
    }
    if (retryMerge && queue.length) await flushQueue(false);
  }

  function applyRemoteRecord(key, payload, version) {
    applyingRemote = true;
    try {
      if (!store.setJSON(key, payload)) throw new Error('本机存储空间不足，无法保存同步记录。');
      const raw = JSON.stringify(payload);
      setMeta(key, version, raw);
    } finally {
      applyingRemote = false;
    }
  }

  // PostgreSQL jsonb reorders object keys. Compare values without changing array order.
  function canonical(value) {
    return JSON.stringify(value, (_, child) => child && typeof child === 'object' && !Array.isArray(child)
      ? Object.fromEntries(Object.keys(child).sort().map(key => [key, child[key]])) : child);
  }

  function untouchedSeed(key, local) {
    const seed = window.OURS_INITIAL_RECORDS?.[key];
    if (!seed) return false;
    if (key !== 'ours-events-v1') return canonical(seed) === canonical(local);
    if (!Array.isArray(local) || local.some(item => !item || item.createdAt !== item.updatedAt)) return false;
    const contents = list => list.map(({ createdAt, updatedAt, ...fields }) => fields);
    return canonical(contents(seed)) === canonical(contents(local));
  }

  async function pullRecords() {
    if (!session?.access_token || !couple?.id || !navigator.onLine) return;
    const rows = await rpc('ours_list_records', { p_couple_id: couple.id });
    if (!Array.isArray(rows)) throw new Error('无法读取云端记录。');
    rows.forEach((row) => {
      if (!localRecordKeys.includes(row.record_key)) return;
      const meta = getMeta(row.record_key);
      const localRaw = currentRaw(row.record_key);
      const localChanged = localRaw !== null && localRaw !== meta.raw;
      if (Number(row.version) <= meta.version && localRaw !== null) return;
      const local = localRaw === null ? null : JSON.parse(localRaw);
      const same = localRaw !== null && canonical(local) === canonical(row.payload);
      if (same || (!meta.version && untouchedSeed(row.record_key, local))) {
        removeQueueKey(row.record_key);
        if (same) setMeta(row.record_key, row.version, localRaw);
        else {
          applyRemoteRecord(row.record_key, row.payload, Number(row.version));
          remoteAppliedThisSync = true;
        }
        if (conflicts[row.record_key]) {
          delete conflicts[row.record_key];
          saveLocal(conflictsKey, conflicts);
        }
        return;
      }
      if (localChanged && Number(row.version) > meta.version) {
        if (conflicts[row.record_key]?.remoteVersion === Number(row.version)) return;
        if (mergeRecord({key:row.record_key},row)) {
          if (conflicts[row.record_key]) {
            delete conflicts[row.record_key];
            saveLocal(conflictsKey, conflicts);
            enqueueLocalChange(row.record_key);
          }
          return;
        }
        removeQueueKey(row.record_key);
        conflicts[row.record_key] = {
          key: row.record_key,
          local: JSON.parse(localRaw),
          localRaw,
          remote: row.payload,
          remoteVersion: Number(row.version),
          detectedAt: new Date().toISOString(),
        };
        saveLocal(conflictsKey, conflicts);
        return;
      }
      if (Number(row.version) > meta.version || localRaw === null) {
        applyRemoteRecord(row.record_key, row.payload, Number(row.version));
        removeQueueKey(row.record_key);
        if (conflicts[row.record_key]) {
          delete conflicts[row.record_key];
          saveLocal(conflictsKey, conflicts);
        }
        remoteAppliedThisSync = true;
      }
    });
  }

  async function uploadPhoto(photoId, blob) {
    const path = `${couple.id}/${photoId}`;
    const response = await fetch(baseUrl(`/storage/v1/object/${bucket}/${path}`), {
      method: 'POST',
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': blob.type || 'application/octet-stream',
        'x-upsert': 'true',
      },
      body: blob,
    });
    if (!response.ok) throw new Error(`照片 ${photoId} 上传失败。`);
    await rpc('ours_register_photo', {
      p_couple_id: couple.id,
      p_photo_id: String(photoId),
      p_storage_path: path,
      p_content_type: blob.type || 'application/octet-stream',
    });
  }

  async function downloadPhoto(photo) {
    const response = await apiFetch(`/storage/v1/object/sign/${bucket}/${photo.storage_path}`, {
      method: 'POST',
      body: JSON.stringify({ expiresIn: 3600 }),
    });
    const signed = response?.signedURL || response?.signedUrl || response;
    const url = String(signed || '').startsWith('http') ? signed : baseUrl(`/storage/v1/${String(signed || '').replace(/^\//, '')}`);
    const file = await fetch(url);
    if (!file.ok) throw new Error('云端照片下载失败。');
    await store.putPhoto(photo.id, await file.blob());
  }

  async function syncPhotos() {
    if (!session?.access_token || !couple?.id || !navigator.onLine) return;
    const remotePhotos = await rpc('ours_list_photos', { p_couple_id: couple.id });
    if (!Array.isArray(remotePhotos)) throw new Error('无法读取云端照片。');
    const remoteMap = new Map(remotePhotos.map((photo) => [photo.id, photo]));
    const localIds = new Set(await store.listPhotoIds());
    // Orphaned files from an older edit must not be copied back to either phone.
    const referenced = new Set();
    const collect = value => {
      if (!value || typeof value !== 'object') return;
      if (value.photoId) referenced.add(value.photoId);
      if (Array.isArray(value.photoIds)) value.photoIds.forEach(id=>referenced.add(id));
      Object.values(value).forEach(collect);
    };
    for (const key of ['ours-profile-v1','ours-memories-v1','ours-cooking-v1']) collect(store.getJSON(key,null));
    const tasks = [...referenced].filter(id=>typeof id==='string' && !id.startsWith('draft-photo-') && (!remoteMap.has(id)||!localIds.has(id)));
    let missing = 0;
    for (const [i,id] of tasks.entries()) {
      const local=localIds.has(id) ? await store.getPhoto(id) : null;
      const remote=remoteMap.get(id);
      if (!local && !remote) { missing++; continue; }
      reportSync(`${local?'上传':'下载'}照片 ${i+1}/${tasks.length}`);
      if(local) await uploadPhoto(id,local);
      else {
        await downloadPhoto(remote);
        remoteAppliedThisSync=true;
      }
    }
    if (missing) throw new Error('有 ' + missing + ' 张照片在本机和云端均未找到，请从另一台设备同步。');
  }

  // Read version numbers only. No photos or private text are fetched by the idle check.
  let probing=false, nextProbe=0, misses=0;
  async function probePartner(){
    if (document.hidden || busy || syncing || probing || !navigator.onLine || Date.now()<nextProbe ||
        !session?.access_token || !joined() || !settings.syncEnabled || !settings.autoSync) return;
    probing=true;
    const scope=couple.id;
    try{
      const versions=await apiFetch('/rest/v1/rpc/ours_list_records?select=record_key,version',{
        method:'POST',body:JSON.stringify({p_couple_id:scope})
      });
      if(scope!==couple?.id || document.hidden || busy || syncing || !settings.autoSync || !settings.syncEnabled)return;
      if(!Array.isArray(versions))throw Error('无法读取更新状态');
      const changed=versions.some(r=>localRecordKeys.includes(r.record_key) &&
        Number(r.version)>Math.max(getMeta(r.record_key).version,conflicts[r.record_key]?.remoteVersion||0));
      misses=0;
      if(changed || queue.length)await syncNow();
    }catch{
      misses=Math.min(4,misses+1);
      nextProbe=Date.now()+5000*2**misses;
    }finally{probing=false}
  }
  window.setInterval(probePartner,5000);

  function reportSync(detail='') {
    document.dispatchEvent(new CustomEvent('ours:sync-progress',{detail}));
  }

  async function syncNow({ manual = false } = {}) {
    if (!session?.access_token || !couple?.id) {
      if (manual) registrationHint = '请先登录并加入双人空间。';
      renderCloudPanel();
      return false;
    }
    if (!settings.syncEnabled) {
      statusText = '等待开启双向同步';
      if (manual) registrationHint = '请先确认上传本机记录与照片，再开启双向同步。';
      renderCloudPanel();
      return false;
    }
    if (syncing) return false;
    if (!navigator.onLine) {
      statusText = '当前离线，修改已留在本机';
      renderCloudPanel();
      return false;
    }
    syncing = true;
    remoteAppliedThisSync = false;
    statusText = '正在同步…';
    reportSync();
    lastError = '';
    renderCloudPanel();
    try {
      syncMeta.syncIncomplete = true;
      saveLocal(syncMetaKey, syncMeta);
      scanLocalChanges();
      await flushQueue();
      await pullRecords();
      if(queue.length)await flushQueue(false);
      await syncPhotos();
      if (!navigator.onLine || !session?.access_token || !settings.syncEnabled) throw new Error('同步已中断，请重试。');
      if (queue.length || Object.keys(conflicts).length) {
        statusText = queue.length ? '仍有修改待上传' : '请先处理同步冲突';
        return false;
      }
      const result = await refreshPair(true);
      if (!result?.my_last_sync_at) throw new Error('无法确认同步时间，请重试。');
      if (queue.length) {
        statusText = '新的修改正在等待上传';
        scheduleSync();
        return false;
      }
      syncMeta.syncIncomplete = false;
      syncMeta.lastSyncAt = result.my_last_sync_at;
      saveLocal(syncMetaKey, syncMeta);
      if (!settings.notificationBaselineReady) {
        settings.notificationBaselineReady = true;
        saveLocal(settingsKey, settings);
      }
      if (window.OURS_DEVICE.getItem(notifyGuardKey)) window.OURS_DEVICE.removeItem(notifyGuardKey);
      statusText = '已同步';
    } catch (error) {
      lastError = userFacingCloudError(error);
      statusText = '同步失败';
    } finally {
      syncing = false;
      reportSync();
      if (remoteAppliedThisSync) document.dispatchEvent(new CustomEvent('ours:data-changed', { detail: { source: 'cloud' } }));
      renderCloudPanel();
    }
    return !lastError;
  }

  function resolveConflict(key, choice, slot) {
    const conflict = conflicts[key];
    if (!conflict) return;
    if (key === WEEKLY_KEY && slot) {
      const local = store.getJSON(key, conflict.local);
      const before = JSON.parse(getMeta(key).raw || 'null');
      const meals = mergeMeals(before, local, conflict.remote, conflict.choices);
      const meal = meals?.pending.find(value => value.key === slot);
      if (!meal) return renderCloudPanel();
      conflict.choices ||= {};
      conflict.choices[slot] = { choice, local: mealContent(meal.local), remote: mealContent(meal.remote) };
      if (meals.pending.length > 1) {
        saveLocal(conflictsKey, conflicts);
        return renderCloudPanel();
      }
    }
    delete conflicts[key];
    let combined;
    try {
      combined=mergeRecord({key, choices:conflict.choices},{payload:conflict.remote,version:conflict.remoteVersion},choice);
      if (slot && !combined) throw Error('这一餐有了新的变化，请重新确认。');
      if(!combined && choice==='remote')applyRemoteRecord(key, conflict.remote, conflict.remoteVersion);
    } catch(error) {
      conflicts[key]=conflict;
      throw error;
    }
    if (combined || choice === 'remote') {
      document.dispatchEvent(new CustomEvent('ours:data-changed',{detail:{source:'cloud'}}));
    } else {
      setMeta(key, conflict.remoteVersion, '');
      enqueueLocalChange(key, { force: true });
    }
    saveLocal(conflictsKey, conflicts);
    renderCloudPanel();
    syncNow({ manual: true });
  }

  function scheduleSync() {
    if (!settings.autoSync || !settings.syncEnabled || !session?.access_token || !couple?.id) return;
    window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => syncNow(), 850);
  }
  function renderConflicts() {
    const items = Object.values(conflicts);
    if (!items.length) return '<p class="cloud-empty">没有待处理冲突。</p>';
    return `<div class="cloud-conflict-list">${items.map((item) => {
      const label = recordLabels[item.key] || item.key;
      const describe=v=>!v?'已移除':typeof v==='string'?v:
        [v.title||v.name||v.myName||v.items?.map(x=>x.name).join('、'),v.text||v.note||v.notes||v.herName,v.date||v.relationshipStart,v.status].filter(Boolean).join(' · ')||'设置内容已变更';
      const before=JSON.parse(getMeta(item.key).raw||'null');
      const local=store.getJSON(item.key,item.local);
      const rows=rowLists.has(item.key)&&Array.isArray(local)&&Array.isArray(item.remote);
      let pairs=[[local,item.remote]];
      let extra = '', hint = '双方修改了同一处，请选择要保留的版本。';
      if (item.key === WEEKLY_KEY && local?.slots && item.remote?.slots && (!getMeta(item.key).version || getMeta(item.key).raw)) {
        const {pending} = mergeMeals(before, local, item.remote, item.choices);
        const meal = pending[0];
        if (meal) {
          pairs = [[describeMeal(meal.key, meal.local), describeMeal(meal.key, meal.remote)]];
          extra = ' data-cloud-slot="' + escapeHTML(meal.key) + '"';
          hint = (pending.length > 1 ? '还有 ' + pending.length + ' 餐待确认。' : '') + '只需选择这一餐，其他安排会自动合并。';
        } else {
          return `<article class="cloud-conflict"><strong>${escapeHTML(label)}</strong><button type="button" data-cloud-resolve="local" data-cloud-key="${WEEKLY_KEY}">合并相同的安排</button></article>`;
        }
      }
      if(rows){
        const ids=new Set([...local,...item.remote].map(v=>v.id));
        pairs=[...ids].map(id=>[local.find(v=>v.id===id),item.remote.find(v=>v.id===id),before?.find?.(v=>v.id===id)])
          .filter(([a,b,old])=>canonical(a)!==canonical(b)&&canonical(a)!==canonical(old)&&canonical(b)!==canonical(old));
      }
      if(item.key==='ours-profile-v1' && local && item.remote){
        const profileSummary=p=>[p.myName,p.herName,p.relationshipStart,...window.OURS_PROFILE.birthdays(p).map(b=>
          b.title+' '+[b.year,b.month,b.day].filter(Boolean).join('/')),p.heroCaption,p.favoriteColor,
          p.photoId?'已设封面':'默认封面'].filter(Boolean).join(' · ');
        pairs=[[profileSummary(local),profileSummary(item.remote)]];
      }
      const details=pairs.map(([a,b])=>`<div class="compare-values"><p>这台设备　${escapeHTML(describe(a))}</p><p>双人空间　${escapeHTML(describe(b))}</p></div>`).join('');
      return `<article class="cloud-conflict"><strong>${escapeHTML(label)}</strong><small>${hint}</small>${details}<div><button type="button" data-cloud-resolve="local"${extra} data-cloud-key="${escapeHTML(item.key)}">保留本机修改</button><button type="button" data-cloud-resolve="remote"${extra} data-cloud-key="${escapeHTML(item.key)}">采用云端修改</button></div></article>`;
    }).join('')}</div>`;
  }


  function accountLine() {
    return `<div class="cloud-account"><span>${escapeHTML(session.user?.email || '已登录')}</span>
      <button type="button" data-cloud-action="logout">退出登录</button></div><small class="device-note">退出后隐藏此账号的记录与照片。再次登录同一账号即可在本机继续使用。</small>`;
  }

  function authForm(incoming) {
    const welcome=enteringCode?'加入对方的空间':pair.intent()==='create'?'创建我们的空间':'欢迎回来';
    return `<form id="cloudAuthForm" class="cloud-auth-form">
      <div class="cloud-form-intro">
        <strong>${incoming ? '收到一份邀请' : signupMode ? '创建你的账号' : welcome}</strong>
        <small>${incoming ? '邀请已保留。用你自己的邮箱登录或注册，下一步确认加入。'
          : enteringCode?'先用自己的邮箱登录或注册，再粘贴对方的邀请。':'两人各用自己的邮箱。登录后可以创建空间，或用对方的邀请加入。'}</small>
      </div>
      <div class="cloud-fields">
        <label class="field">邮箱<input id="cloudEmail" type="email" autocomplete="email" required value="${escapeHTML(authEmail)}" placeholder="你的邮箱"></label>
        <label class="field">密码<input id="cloudPassword" type="password" autocomplete="${signupMode ? 'new-password' : 'current-password'}" ${signupMode ? 'minlength="8"' : ''} required placeholder="${signupMode ? '至少 8 位' : '你的密码'}"></label>
      </div>
      <div class="cloud-actions">
        <button type="submit" class="primary-button">${signupMode ? '注册' : '登录'}${incoming ? '并继续' : ''}</button>
        <button type="button" data-cloud-action="toggle-auth">${signupMode ? '已有账号，去登录' : '第一次来？注册'}</button>
      </div></form>`;
  }

  function setupForm(incoming) {
    const joining = incoming || enteringCode;
    return `<div class="cloud-pair-card">
      <strong>${joining ? '加入对方的空间' : '创建我们的空间'}</strong>
      <small>${joining ? '确认邀请来自你认识的人。' : '创建后可以发链接，或让对方扫码加入。'}你们都能点菜，每一餐再决定谁来做。</small>
      ${joining && !incoming ? `<label class="field">邀请链接或邀请码<input id="cloudInviteCode" autocomplete="off" placeholder="粘贴对方的邀请"></label>` : ''}
      ${pair.sharingPreview()}
      <button class="primary-button" type="button" data-cloud-action="${joining ? 'join-couple' : 'create-couple'}">${joining ? '确认加入并同步' : '创建空间并同步'}</button>
      <button type="button" data-cloud-action="${joining ? 'cancel-invite' : 'enter-code'}">${joining ? '取消加入' : '已有邀请？粘贴链接或邀请码'}</button>
    </div>${accountLine()}`;
  }

  function invitationCard() {
    if (couple.role !== 'owner' || joined()) return '';
    if (invite && Date.parse(invite.expires) <= Date.now()) invite = null;
    if (!invite) return `<div class="cloud-actions"><button type="button" class="primary-button" data-cloud-action="invite">生成邀请二维码</button></div>`;
    return `<div class="cloud-invitation">
      <div id="cloudQR" role="img" aria-label="双人空间的一次性邀请二维码"></div>
      <div><strong>邀请${escapeHTML(window.OURS_NAMES.other(couple.role))}加入</strong><p>用手机相机扫码，登录后确认加入。<br>限用一次，${pair.timeLabel(invite.expires)} 失效。</p>
        <div class="cloud-actions"><button type="button" data-cloud-action="copy-link">复制邀请链接</button>
          <button type="button" data-cloud-action="invite">重新生成</button></div>
        <details><summary>查看邀请码</summary><code>${invite.token}</code></details>
      </div></div>`;
  }

  function memberPanel() {
    const chef = couple.role === 'owner';
    const partnerState = joined() ? '已加入' : pairStatus ? '等待加入' : '待确认';
    const syncActions = settings.syncEnabled
      ? `<div class="cloud-actions"><button class="primary-button" type="button" data-cloud-action="sync">立即同步</button>
        <label class="cloud-toggle"><input id="cloudAutoSync" type="checkbox" ${settings.autoSync !== false ? 'checked' : ''}> 自动同步</label>
        <button type="button" data-cloud-action="disable-sync">暂停同步</button></div>`
      : `<div class="cloud-consent">${pair.sharingPreview()}<button class="primary-button" type="button" data-cloud-action="enable-sync">确认并开启双向同步</button></div>`;
    const displayName=(label,name)=>label===name?label:label+' · '+escapeHTML(name);
    return `${invitationCard()}
      ${Object.keys(conflicts).length ? `<div class="cloud-conflicts"><h3>选择要保留的记录</h3>${renderConflicts()}</div>` : ''}
      <div class="pair-log">
        <div><strong>${escapeHTML(couple.name)}</strong><button type="button" data-cloud-action="refresh-pair">刷新状态</button></div>
        <div><span>${displayName('我',window.OURS_NAMES.self(couple.role))}</span><span>最近同步　${pair.timeLabel(pairStatus?.my_last_sync_at || syncMeta.lastSyncAt)}</span></div>
        <div><span>${displayName('对方',window.OURS_NAMES.other(couple.role))}</span><span id="partnerSync">${partnerState}${joined() ? '　' + (pairStatus.partner_last_sync_at ? '最近同步 ' + new Date(pairStatus.partner_last_sync_at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}) : '尚未同步') : ''}</span></div>
      </div>
      <div class="cloud-actions"><button class="primary-button" type="button" data-cloud-action="open-life">${chef ? '看今天的菜' : '去选菜'}</button></div>
      ${syncActions}
      ${queue.length ? `<small>还有 ${queue.length} 项待上传</small>` : ''}
      ${accountLine()}`;
  }

  function renderCloudPanel() {
    reportSync();
    const body = $('#cloudBody');
    if (!body) return;
    const logged = Boolean(session?.access_token);
    const active = logged && couple?.id && (!couple.userId || couple.userId === session.user.id);
    const incoming = pair.pending();
    const badge = $('#cloudStatusBadge');
    const review=Object.keys(conflicts).length;
    const syncLabel=!logged?'未登录 · 仅存本机':!active?'尚未连接双人空间':
      !settings.syncEnabled?'同步已暂停':review?review+' 项修改待确认':
      !navigator.onLine?'离线 · 修改已存本机':syncing?'正在同步…':lastError?'同步未完成，查看详情':
      pairError||lookupFailed?'连接状态待确认':
      queue.length?queue.length+' 项待上传':syncMeta.syncIncomplete?'上次同步未完成，点此检查':!settings.autoSync?'手动同步':syncMeta.lastSyncAt?'已同步到双人空间':'等待首次同步';
    document.dispatchEvent(new CustomEvent('ours:sync-state',{detail:{
      label:syncLabel, paired:joined(), active:Boolean(active && logged), review:!!(review||lastError),
      pending:!!(!joined()||pairError||lookupFailed||queue.length||syncing||!navigator.onLine||!settings.syncEnabled||!settings.autoSync||syncMeta.syncIncomplete||!syncMeta.lastSyncAt),
      partner:pairStatus?.partner_last_sync_at?new Date(pairStatus.partner_last_sync_at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):''
    }}));
    badge.textContent = !cloudEnabled ? '本地模式' : !logged ? '未登录' : checkingAccount ? '正在确认'
      : lookupFailed ? '待确认' : !active ? '待配对' : pairError || !navigator.onLine ? '状态待刷新'
      : joined() ? '已配对' : pairStatus ? '等待对方加入' : '正在确认';
    if(logged && active && review) badge.textContent='有修改待确认';
    badge.dataset.state = joined() && !pairError && !review && navigator.onLine ? 'connected' : 'local';
    pair.updateViews(active ? couple.role : '', pairStatus ? joined() : null, logged, incoming);
    const authState = `auth-${signupMode}-${Boolean(incoming)}-${pair.intent()}`;
    let notice = '';
    if (incoming === 'invalid') notice = '邀请链接不完整，请重新扫码或粘贴邀请码。';
    else if (incoming && active) notice = '当前账号已有空间，不能重复加入。';
    const markup = !cloudEnabled ? '<p>暂时无法连接双人空间。</p>'
      : !logged ? authForm(incoming && !notice)
      : checkingAccount ? '<p>正在确认你的身份…</p>'
      : lookupFailed && !active ? '<button type="button" data-cloud-action="retry-account">重新确认身份</button>' + accountLine()
      : active ? memberPanel() : setupForm(incoming && !notice);
    // Keep input focus and password-manager values through background updates.
    const key = !logged ? authState + notice : markup + notice;
    if (body._markup !== key) {
      body._markup = key;
      body.innerHTML = (notice ? `<div class="cloud-actions">${notice}<button data-cloud-action="cancel-invite" type="button">关闭邀请</button></div>` : '')
        + markup + '<p class="cloud-feedback" id="cloudFeedback" role="status"></p>';
      if ($('#cloudQR') && invite) pair.drawCode($('#cloudQR'), invite.token);
    }
    const feedback = $('#cloudFeedback');
    feedback.textContent = lastError || pairError || registrationHint ||
      (active ? syncing ? '正在同步…' : !settings.syncEnabled ? '同步已暂停' : statusText : '');
    body.querySelectorAll('button').forEach(button => { button.disabled = busy || syncing; });
    body.setAttribute('aria-busy', String(busy || syncing));
  }

  function pauseForImport() {
    if (syncing || busy) throw Error('双人空间正在更新，请稍后再导入。');
    if (!settings.syncEnabled) return;
    const paused = { ...settings, syncEnabled: false, notificationBaselineReady: false };
    if (!saveLocal(settingsKey, paused)) throw Error('无法暂停同步，未替换本机数据。');
    settings = paused;
    clearTimeout(syncTimer);
    renderCloudPanel();
  }

  function afterImport() {
    // Reconcile the imported data with the other phone from a fresh baseline
    // on explicit opt-in. Never replay pre-import mutations from this device.
    queue = [];
    conflicts = {};
    syncMeta = {};
    for (const key of [queueKey, conflictsKey, syncMetaKey]) window.OURS_DEVICE.removeItem(key);
    window.OURS_DEVICE.setItem(notifyGuardKey, '1');
  }

  function enableSync() {
    settings.syncEnabled = true;
    settings.autoSync = true;
    settings.notificationBaselineReady = false;
    saveLocal(settingsKey, settings);
    return syncNow({ manual: true });
  }

  async function handleCloudAction(action, button) {
    if (busy || syncing) return;
    busy = true;
    lastError = registrationHint = '';
    authEmail = $('#cloudEmail')?.value.trim() || authEmail;
    const password = $('#cloudPassword')?.value;
    renderCloudPanel();
    try {
      if (action === 'toggle-auth') { signupMode = !signupMode; return; }
      if (action === 'auth') {
        if (signupMode) {
          await signUp(authEmail, password, '');
          signupMode = false;
        } else {
          await signIn(authEmail, password);
        }
        if (couple && settings.syncEnabled) await syncNow({ manual: true });
        return;
      }
      if (action === 'retry-account') return await restoreCloudSession();
      if (action === 'logout') return await signOut();
      if (action === 'enter-code') { enteringCode = true; return; }
      if (action === 'cancel-invite') { enteringCode = false; pair.forget(); pair.clearIntent();return; }
      if (action === 'create-couple' || action === 'join-couple') {
        if (action === 'create-couple') {
          await createCouple();
          try { await createInvite(); }
          catch { registrationHint = '空间已创建，请再点一次生成邀请。'; }
        } else {
          const code = pair.pending() || $('#cloudInviteCode')?.value;
          await acceptInvite(code);
        }
        pair.clearIntent();
        await refreshPair();
        await enableSync();
        return;
      }
      if (action === 'enable-sync') return await enableSync();
      if (action === 'disable-sync') {
        settings.syncEnabled = false;
        saveLocal(settingsKey, settings);
        window.clearTimeout(syncTimer);
        return;
      }
      if (action === 'refresh-pair') {
        if (lookupFailed) await restoreCloudSession();
        else await refreshPair();
        return;
      }
      if (action === 'invite') { await createInvite(); return; }
      if (action === 'copy-link' && invite) {
        try {
          await navigator.clipboard.writeText(pair.inviteUrl(invite.token));
          registrationHint = '已复制邀请链接，只发给对方即可。';
        } catch {
          registrationHint = '无法自动复制，请展开邀请码长按复制。';
          $('.cloud-invitation details').open = true;
        }
        return;
      }
      if (action === 'open-life') { window.OURS_APP_SHELL.navigate('life'); return; }
      if (action === 'sync') return await syncNow({ manual: true });
      if (action === 'resolve') resolveConflict(button.dataset.cloudKey, button.dataset.cloudResolve, button.dataset.cloudSlot);
    } catch (error) {
      lastError = userFacingCloudError(error);
      if (/INVITE_INVALID_OR_EXPIRED/.test(error.message)) { pair.forget(); enteringCode = true; }
      if (/COUPLE_FULL/.test(error.message) && couple) await refreshPair();
    } finally {
      busy = false;
      renderCloudPanel();
    }
  }

  function buildCloudPanel() {
    const view = $('[data-app-view="us"]');
    const root = document.createElement('section');
    root.className = 'app-module-section cloud-sync';
    root.id = 'cloudSync';
    root.innerHTML = `<header class="app-module-heading"><h2>双人空间</h2>
      <span class="cloud-status" id="cloudStatusBadge" role="status"></span></header><div class="cloud-body" id="cloudBody"></div>`;
    view.prepend(root);
    root.addEventListener('submit', event => {
      event.preventDefault();
      handleCloudAction('auth');
    });
    root.addEventListener('click', event => {
      const button = event.target.closest('[data-cloud-action], [data-cloud-resolve]');
      if (button) handleCloudAction(button.dataset.cloudAction || 'resolve', button);
    });
    root.addEventListener('change', event => {
      if (event.target.id !== 'cloudAutoSync') return;
      settings.autoSync = event.target.checked;
      saveLocal(settingsKey, settings);
      if (settings.autoSync) scheduleSync();
    });
    renderCloudPanel();
  }

  async function restoreCloudSession() {
    if (!cloudEnabled || !session?.access_token) return;
    try {
      await loadCouple();
    } catch (error) {
      lastError = userFacingCloudError(error);
    } finally {
      checkingAccount = false;
      renderCloudPanel();
      emitCloudSessionChanged();
    }
    if (!lastError && couple?.id && settings.syncEnabled && settings.autoSync !== false) scheduleSync();
  }

  document.addEventListener('ours:pair-intent',()=>{
    enteringCode=pair.intent()==='join';
    authEmail=$('#cloudEmail')?.value.trim()||authEmail;
    renderCloudPanel();
  });
  document.addEventListener('ours:invite-received', renderCloudPanel);
  document.addEventListener('ours:cooking-changed', () => {
    if (session?.access_token && !applyingRemote) scheduleSync();
  });
  document.addEventListener('ours:route-changed', event => {
    if (event.detail.route === 'us' && !busy) refreshPair();
    renderCloudPanel();
  });
  document.addEventListener('ours:data-changed', event => {
    renderCloudPanel();
    if (event.detail?.source === 'cloud' || !session?.access_token || !couple?.id || !settings.syncEnabled || applyingRemote) return;
    scanLocalChanges();
    renderCloudPanel();
    scheduleSync();
  });
  function resume() {
    if (document.hidden || busy || syncing || !navigator.onLine || !session?.access_token) return;
    if (lookupFailed) return restoreCloudSession();
    if (!couple?.id) return;
    if (settings.syncEnabled && settings.autoSync) syncNow();
    else refreshPair();
  }
  window.addEventListener('storage', e => {
    if (e.key !== window.OURS_DEVICE.keyFor(settingsKey)) return;
    const saved = store.getJSON(settingsKey, null);
    if (settings.syncEnabled && saved?.syncEnabled === false) {
      settings.syncEnabled = false;
      clearTimeout(syncTimer);
      renderCloudPanel();
    }
  });
  window.addEventListener('online', resume);
  window.addEventListener('offline', () => { statusText = '当前离线，修改已留在本机'; renderCloudPanel(); });
  document.addEventListener('visibilitychange', resume);
  window.setInterval(resume, 60000);
  window.setInterval(() => {
    if (document.hidden || !navigator.onLine || busy || syncing || window.OURS_APP_SHELL.currentRoute() !== 'us') return;
    if (couple?.id && (!joined() || !pairStatus?.partner_last_sync_at || pairError)) refreshPair();
  }, 6000);

  buildCloudPanel();
  restoreCloudSession();

  window.OURS_CLOUD = {
    configured: cloudEnabled,
    getAuth: () => ({
      configured: cloudEnabled,
      authenticated: Boolean(session?.access_token),
      paired: joined(),
      user: session?.user || null,
      couple: couple || null,
      syncEnabled: Boolean(settings.syncEnabled),
      autoSync: Boolean(settings.syncEnabled && settings.autoSync),
      notificationBaselineReady: Boolean(settings.notificationBaselineReady),
    }),
    rpc,
    signIn,
    signUp,
    signOut,
    createCouple,
    createInvite,
    pauseForImport, afterImport,
    acceptInvite,
    syncNow,
    noteState,
    isOrderSynced: () => {
      const key = 'ours-supper-last-order-v2';
      return Boolean(currentRaw(key)) && currentRaw(key) === getMeta(key).raw && !conflicts[key];
    },
    isTimeSynced: () => !syncMeta.syncIncomplete && Boolean(syncMeta.lastSyncAt) &&
      ['ours-memories-v1','ours-relationship-log-v1'].every(k=>currentRaw(k)===null || currentRaw(k)===getMeta(k).raw),
    getStatus: () => ({ statusText, lastError, syncing, queue: queue.length, conflicts: Object.keys(conflicts).length }),
  };
})();
