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

  // Keep the original storage format readable without rewriting or deleting old entries.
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

  window.OURS_RELATIONSHIP_LOG = {
    getEntries: readEntries,
    reload: () => window.OURS_TIME.render(),
    openList: () => window.OURS_APP_SHELL.navigate('memories'),
    openEditor: id => window.OURS_TIME.edit(id ? 'log-' + id : null),
  };
})();