(() => {
  'use strict';

  const KEY = 'ours-relationship-log-v1';
  const store = window.OURS_STORE;
  const api = window.OURS_FEATURES_API;
  if (!store) return;

  const TYPES = {
    daily: { label: '日常', short: '日常', prompt: '今天最想留下的是什么？' },
    date: { label: '约会', short: '约会', prompt: '这次见面最值得记住的细节。' },
    fight: { label: '吵架', short: '吵架', prompt: '发生了什么，当时的感受是什么？' },
    repair: { label: '和好', short: '和好', prompt: '我们是怎么重新走近的？' },
    special: { label: '特别事件', short: '特别', prompt: '为什么今天对我们特别？' },
  };

  const section = document.querySelector('#relationshipLog');
  if (!section) return;

  let entries = readEntries();
  let activeFilter = 'all';
  let editingId = '';
  let lastFocus = null;

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character]));
  }

  function isValidDateString(value) {
    const text = String(value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
    const [year, month, day] = text.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  }

  function readEntries() {
    const value = store.getJSON(KEY, []);
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    return value.filter((item) => item && isValidDateString(item.date) && TYPES[item.type])
      .map((item) => ({
        id: String(item.id).trim(),
        type: item.type,
        title: String(item.title).trim(),
        date: String(item.date).trim(),
        details: String(item.details || ''),
        repair: String(item.repair || ''),
        author: String(item.author || ''),
        createdAt: String(item.createdAt || ''),
        updatedAt: String(item.updatedAt || item.createdAt || ''),
      }))
      .filter((item) => {
        if (!item.id || !item.title) return false;
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
  }

  function saveEntries() {
    const ok = store.setJSON(KEY, entries);
    if (!ok) throw new Error('关系记录保存失败，请检查浏览器存储空间。');
    document.dispatchEvent(new CustomEvent('ours:data-changed', { detail: { source: 'relationship-log' } }));
  }

  function dateLabel(value) {
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(date);
  }

  function dateMeta(value) {
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return value;
    const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' }).format(date);
    return `${date.getFullYear()}年 · ${weekday}`;
  }

  function shortDate(value) {
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' }).format(date);
  }

  function sortedEntries() {
    return [...entries].sort((a, b) => {
      const byDate = String(b.date).localeCompare(String(a.date));
      if (byDate) return byDate;
      return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt));
    });
  }

  function render() {
    const timeline = document.querySelector('#relationshipTimeline');
    const count = document.querySelector('#relationshipLogCount');
    if (!timeline || !count) return;
    const visible = sortedEntries().filter((entry) => activeFilter === 'all' || entry.type === activeFilter);
    count.textContent = visible.length ? `${visible.length} 条记录` : '还没有记录';
    document.querySelectorAll('[data-relationship-filter]').forEach((button) => {
      const selected = button.dataset.relationshipFilter === activeFilter;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    if (!visible.length) {
      timeline.innerHTML = `<div class="relationship-log-empty">
        <span>${activeFilter === 'all' ? '从今天开始' : '这个分类还是空的'}</span>
        <strong>${activeFilter === 'fight' ? '不急着写谁对谁错，先记下当时发生了什么。' : '把一件真实的小事留在这里。'}</strong>
        <p>开心、约会、吵架和和好都可以被认真记录。这里不评分，也不把关系变成任务。</p>
        <button type="button" data-relationship-new>记录一件事</button>
      </div>`;
      return;
    }
    timeline.innerHTML = visible.map((entry) => {
      const type = TYPES[entry.type] || TYPES.daily;
      return `<article class="relationship-entry" data-relationship-type="${entry.type}" data-relationship-id="${escapeHTML(entry.id)}">
        <time datetime="${escapeHTML(entry.date)}"><span>${escapeHTML(shortDate(entry.date))}</span><small>${escapeHTML(dateMeta(entry.date))}</small></time>
        <div class="relationship-entry-body">
          <header><span class="relationship-type relationship-type--${entry.type}">${type.label}</span><h3>${escapeHTML(entry.title)}</h3></header>
          ${entry.details ? `<p>${escapeHTML(entry.details).replace(/\n/g, '<br>')}</p>` : ''}
          ${entry.repair ? `<aside><strong>${entry.type === 'fight' ? '后来我们怎么想' : '后来'}</strong><span>${escapeHTML(entry.repair).replace(/\n/g, '<br>')}</span></aside>` : ''}
          <footer><span>${entry.author ? `记于 ${escapeHTML(entry.author)}` : '我们'}</span><div><button type="button" data-relationship-edit="${escapeHTML(entry.id)}">编辑</button><button type="button" data-relationship-delete="${escapeHTML(entry.id)}">删除</button></div></footer>
        </div>
      </article>`;
    }).join('');
  }

  function buildEditor() {
    if (document.querySelector('#relationshipEntryLayer')) return;
    const layer = document.createElement('div');
    layer.className = 'modal-layer relationship-entry-layer';
    layer.id = 'relationshipEntryLayer';
    layer.hidden = true;
    layer.innerHTML = `<button class="modal-backdrop" id="relationshipEntryBackdrop" type="button" aria-label="关闭记录"></button>
      <section class="relationship-entry-dialog" role="dialog" aria-modal="true" aria-labelledby="relationshipEntryTitle">
        <button class="close-button" id="closeRelationshipEntry" type="button" aria-label="关闭">×</button>
        <header><p class="kicker">A REAL PAGE OF US</p><h2 id="relationshipEntryTitle">记录一件事</h2><small>可以开心，也可以不开心。写下来不是为了审判谁。</small></header>
        <form id="relationshipEntryForm">
          <input id="relationshipEntryId" type="hidden" />
          <div class="form-grid">
            <label class="field">这是什么<select id="relationshipEntryType">
              <option value="daily">日常</option><option value="date">约会</option><option value="fight">吵架</option><option value="repair">和好</option><option value="special">特别事件</option>
            </select></label>
            <label class="field">日期<input id="relationshipEntryDate" type="date" required /></label>
          </div>
          <label class="field">一句话标题<input id="relationshipEntryName" maxlength="60" required placeholder="例如：第一次真正把话说开" /></label>
          <label class="field">事情和当时的感受<textarea id="relationshipEntryDetails" rows="6" maxlength="1200" placeholder="发生了什么，我当时怎么想……"></textarea></label>
          <label class="field">后来 / 我们怎么和好<textarea id="relationshipEntryRepair" rows="4" maxlength="800" placeholder="如果没有后续，也可以先空着。"></textarea></label>
          <p class="relationship-entry-note">关系记录会保存在当前设备；开启双人云同步后会同步给你们两个人。</p>
          <div class="relationship-entry-actions"><button type="button" class="text-button" id="cancelRelationshipEntry">取消</button><button type="submit" class="primary-button">保存这条记录</button></div>
        </form>
      </section>`;
    document.body.appendChild(layer);
    layer.querySelector('#relationshipEntryBackdrop').addEventListener('click', closeEditor);
    layer.querySelector('#closeRelationshipEntry').addEventListener('click', closeEditor);
    layer.querySelector('#cancelRelationshipEntry').addEventListener('click', closeEditor);
    layer.querySelector('#relationshipEntryForm').addEventListener('submit', saveForm);
    layer.querySelector('#relationshipEntryType').addEventListener('change', updatePrompt);
  }

  function updatePrompt() {
    const type = document.querySelector('#relationshipEntryType')?.value || 'daily';
    const details = document.querySelector('#relationshipEntryDetails');
    const repairLabel = document.querySelector('#relationshipEntryRepair')?.closest('label');
    if (details) details.placeholder = TYPES[type]?.prompt || TYPES.daily.prompt;
    if (repairLabel) repairLabel.hidden = !['fight', 'repair', 'special'].includes(type);
  }

  function openEditor(id = '') {
    buildEditor();
    const entry = sortedEntries().find((item) => item.id === id);
    editingId = entry?.id || '';
    const layer = document.querySelector('#relationshipEntryLayer');
    const panel = layer.querySelector('.relationship-entry-dialog');
    document.querySelector('#relationshipEntryTitle').textContent = entry ? '编辑这条记录' : '记录一件事';
    document.querySelector('#relationshipEntryId').value = entry?.id || '';
    document.querySelector('#relationshipEntryType').value = entry?.type || 'daily';
    document.querySelector('#relationshipEntryDate').value = entry?.date || new Date().toISOString().slice(0, 10);
    document.querySelector('#relationshipEntryName').value = entry?.title || '';
    document.querySelector('#relationshipEntryDetails').value = entry?.details || '';
    document.querySelector('#relationshipEntryRepair').value = entry?.repair || '';
    updatePrompt();
    lastFocus = document.activeElement;
    if (api?.openDialog) api.openDialog(layer, panel);
    else { layer.hidden = false; layer.classList.add('is-open'); panel.classList.add('is-open'); }
  }

  function closeEditor() {
    const layer = document.querySelector('#relationshipEntryLayer');
    const panel = layer?.querySelector('.relationship-entry-dialog');
    if (!layer || !panel) return;
    if (api?.closeDialog) api.closeDialog(layer, panel);
    else { layer.hidden = true; layer.classList.remove('is-open'); panel.classList.remove('is-open'); }
    lastFocus?.focus?.({ preventScroll: true });
    editingId = '';
  }

  function saveForm(event) {
    event.preventDefault();
    const title = document.querySelector('#relationshipEntryName').value.trim();
    const date = document.querySelector('#relationshipEntryDate').value;
    const type = document.querySelector('#relationshipEntryType').value;
    if (!title || !date || !TYPES[type]) return;
    const now = new Date().toISOString();
    const existing = entries.find((item) => item.id === editingId);
    const entry = {
      id: existing?.id || `relationship-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      title,
      date,
      details: document.querySelector('#relationshipEntryDetails').value.trim(),
      repair: document.querySelector('#relationshipEntryRepair').value.trim(),
      author: window.OURS_CONFIG?.myName || '',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    entries = [...entries.filter((item) => item.id !== entry.id), entry];
    try {
      saveEntries();
      closeEditor();
      render();
      window.OURS_APP?.showToast?.('这件事已经收进我们的关系日志。');
    } catch (error) {
      window.OURS_APP?.showToast?.(error.message);
    }
  }

  function removeEntry(id) {
    const entry = entries.find((item) => item.id === id);
    if (!entry) return;
    if (!window.confirm(`删除“${entry.title}”？这条本机记录和云端同步后的记录都会被移除。`)) return;
    entries = entries.filter((item) => item.id !== id);
    try {
      saveEntries();
      render();
      window.OURS_APP?.showToast?.('记录已删除。');
    } catch (error) {
      window.OURS_APP?.showToast?.(error.message);
    }
  }

  function bind() {
    document.querySelector('#openRelationshipEntry')?.addEventListener('click', () => openEditor());
    document.querySelector('#relationshipLogFilters')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-relationship-filter]');
      if (!button) return;
      activeFilter = button.dataset.relationshipFilter;
      render();
    });
    document.querySelector('#relationshipTimeline')?.addEventListener('click', (event) => {
      if (event.target.closest('[data-relationship-new]')) { openEditor(); return; }
      const edit = event.target.closest('[data-relationship-edit]');
      if (edit) { openEditor(edit.dataset.relationshipEdit); return; }
      const remove = event.target.closest('[data-relationship-delete]');
      if (remove) removeEntry(remove.dataset.relationshipDelete);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !document.querySelector('#relationshipEntryLayer')?.hidden) closeEditor();
    });
    document.addEventListener('ours:data-changed', (event) => {
      if (event.detail?.source !== 'cloud') return;
      entries = readEntries();
      render();
    });
  }

  function openList() {
    window.OURS_APP_SHELL?.navigate('memories', 'relationshipLog');
    window.setTimeout(() => section.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  }

  bind();
  render();
  window.OURS_RELATIONSHIP_LOG = { openEditor, openList, reload: () => { entries = readEntries(); render(); }, getEntries: () => [...entries] };
})();