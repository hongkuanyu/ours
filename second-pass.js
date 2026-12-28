(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const api = window.OURS_FEATURES_API;
  const store = window.OURS_STORE;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
  const todayISO = () => api.todayISO();
  const toast = (message) => api.toast(message);
  const focusReturn = new WeakMap();
  let cookingModeDishId = '';
  let cookingModeStep = 0;
  let timerInterval = 0;
  let resultPhotoBlob = null;
  let resultPhotoUrl = '';
  let lastResult = null;
  let profilePhotoBlob = null;
  let profileRemovePhoto = false;
  let profilePhotoUrl = '';
  let heroObjectUrl = '';

  const realMemories = () => api.getAllMemories().filter((memory) => !memory.seed || memory.updatedAt);

  function openLayer(layer, panel) {
    if (!layer || !panel) return;
    focusReturn.set(layer, document.activeElement);
    api.openDialog(layer, panel);
  }

  function closeLayer(layer, panel) {
    if (!layer || !panel) return;
    api.closeDialog(layer, panel);
    const target = focusReturn.get(layer);
    window.setTimeout(() => target?.focus?.({ preventScroll: true }), reducedMotion ? 0 : 330);
  }

  function hideLayerNow(layer, panel) {
    if (!layer || !panel) return;
    layer.classList.remove('is-open');
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    layer.hidden = true;
    const visible = $('.modal-layer:not([hidden]), .drawer-layer:not([hidden]), .install-layer:not([hidden])');
    document.body.classList.toggle('modal-open', Boolean(visible));
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      return copied;
    }
  }

  async function shareText(title, text) {
    if (navigator.share) {
      try {
        await navigator.share({ title, text });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    toast(await copyText(text) ? '内容已复制，可以发送给对方。' : '复制失败，请手动选择文字。');
  }

  function renderRecent() {
    const memories = realMemories();
    const latestMemory = memories[0];
    const memoryCard = $('#recentMemory');
    if (latestMemory) {
      memoryCard.querySelector('strong').textContent = latestMemory.title;
      memoryCard.querySelector('small').textContent = `${latestMemory.date} · ${latestMemory.location || '我们的回忆'}`;
      memoryCard.onclick = () => api.openMemoryById(latestMemory.id);
    } else {
      memoryCard.querySelector('strong').textContent = '还没有回忆';
      memoryCard.querySelector('small').textContent = '去相册添加第一张照片';
      memoryCard.onclick = () => $('#memories')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    }

    const dishes = api.allDishes();
    const cooking = api.getCooking();
    const logs = dishes.flatMap((dish) => {
      const state = cooking[dish.id];
      if (!state || !Array.isArray(state.logs)) return [];
      return state.logs.map((log) => ({ dish, log }));
    }).sort((a, b) => String(b.log.date).localeCompare(String(a.log.date)));
    const cookingCard = $('#recentCooking');
    if (logs.length) {
      cookingCard.querySelector('strong').textContent = logs[0].dish.name;
      cookingCard.querySelector('small').textContent = `${logs[0].log.date} · ${logs[0].log.rating || '—'} 分`;
      cookingCard.onclick = () => window.OURS_APP?.openDish?.(logs[0].dish.id);
    } else {
      cookingCard.querySelector('strong').textContent = '还没有做菜记录';
      cookingCard.querySelector('small').textContent = '从点菜开始第一道菜';
      cookingCard.onclick = () => $('#menu')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    }

    const completed = api.getWishes()
      .filter((wish) => wish.done)
      .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)));
    const wishCard = $('#recentWish');
    if (completed.length) {
      wishCard.querySelector('strong').textContent = completed[0].title;
      wishCard.querySelector('small').textContent = `完成于 ${completed[0].completedAt || '最近'}`;
      wishCard.onclick = () => completed[0].memoryId
        ? api.openMemoryById(completed[0].memoryId)
        : document.dispatchEvent(new CustomEvent('ours:wish-memory', { detail: { id: completed[0].id } }));
    } else {
      wishCard.querySelector('strong').textContent = '还没有完成记录';
      wishCard.querySelector('small').textContent = '每完成一件事都值得留下';
      wishCard.onclick = () => $('#wishes')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    }

    const now = new Date();
    const todayKey = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const onThisDay = memories.find((memory) => memory.date
      && memory.date.slice(5) === todayKey
      && Number(memory.date.slice(0, 4)) < now.getFullYear());
    const onCard = $('#onThisDayCard');
    if (onThisDay) {
      onCard.hidden = false;
      $('#onThisDayText').textContent = `${onThisDay.date.slice(0, 4)} 年的今天，${onThisDay.title}`;
      onCard.onclick = () => api.openMemoryById(onThisDay.id);
    } else {
      onCard.hidden = true;
    }
  }

  async function renderYearReview() {
    const year = new Date().getFullYear();
    const memories = realMemories().filter((memory) => String(memory.date).startsWith(String(year)));
    const wishes = api.getWishes().filter((wish) => wish.done && String(wish.completedAt || '').startsWith(String(year)));
    const dishes = api.allDishes();
    const cooking = api.getCooking();
    const cooked = dishes.flatMap((dish) => {
      const state = cooking[dish.id];
      if (!state || !Array.isArray(state.logs)) return [];
      return state.logs
        .filter((log) => String(log.date).startsWith(String(year)))
        .map((log) => ({ dish, log }));
    });
    const latestImage = memories[0] ? await api.memoryImage(memories[0]) : '';
    const slides = [];

    slides.push(`
      <article class="review-slide review-slide-intro">
        <span>${year} 年 · 时光</span>
        <strong>${memories.length}</strong>
        <h3>段时光</h3>
        ${latestImage ? `<img class="review-photo" src="${escapeHTML(latestImage)}" alt="${escapeHTML(memories[0].title)}" />` : '<p>写一句话，或留一张照片。</p>'}
      </article>`);

    slides.push(`
      <article class="review-slide">
        <span>愿望</span>
        <strong>${wishes.length}</strong>
        <h3>个愿望已实现</h3>
        <ul>${wishes.slice(0, 5).map((wish) => `<li>${escapeHTML(wish.title)}</li>`).join('') || '<li>想想下一件要一起做的事。</li>'}</ul>
      </article>`);

    slides.push(`
      <article class="review-slide">
        <span>我们的餐桌</span>
        <strong>${cooked.length}</strong>
        <h3>次下厨</h3>
        <ul>${cooked.slice(0, 5).map((item) => `<li>${escapeHTML(item.dish.name)} · ${escapeHTML(item.log.date)}</li>`).join('') || '<li>下一道菜，等你来点。</li>'}</ul>
      </article>`);

    const dates = [
      ...memories.map((memory) => memory.date),
      ...wishes.map((wish) => wish.completedAt),
      ...cooked.map((item) => item.log.date),
    ].filter(Boolean).sort();
    slides.push(`
      <article class="review-slide review-slide-closing">
        <span>这一年</span>
        <h3>${dates.length ? '一起走过的日子' : '下一页，留给我们'}</h3>
        <p>${dates.length ? `从 ${escapeHTML(dates[0])} 到 ${escapeHTML(dates[dates.length - 1])}。` : '记录时光、完成愿望或做一顿饭后，就能在这里回看。'}</p>
      </article>`);

    $('#yearReviewBody').innerHTML = slides.join('');
    $('.year-review-dialog').scrollTop=0;
    openLayer($('#yearReviewLayer'), $('.year-review-dialog'));
  }

  function openWishMemory(wishId) {
    const wish = api.getWishes().find((entry) => entry.id === wishId);
    if (!wish) return;
    if (wish.memoryId) {
      api.openMemoryById(wish.memoryId);
      return;
    }
    api.openMemoryEditor(null, {
      title: `完成愿望：${wish.title}`,
      date: wish.completedAt || todayISO(),
      location: '',
      text: wish.note ? `完成这个愿望时，我们想起：${wish.note}` : '',
      wishId: wish.id,
    });
  }
  // Countdown state belongs to this device, never the shared cooking checklist.
  const timerKey = 'ours-kitchen-timers-v1';
  let timers = readTimers();
  function readTimers() {
    const list = store.getJSON(timerKey, []);
    if (!Array.isArray(list)) return new Map();
    const recent = list.filter(t => typeof t?.id === 'string' && Number.isFinite(t.end)
      && Number.isFinite(t.left) && t.minutes >= 1 && t.minutes <= 90 && t.saved > Date.now() - 86400000);
    return new Map(recent.map(t => [t.id, t]));
  }
  function persistTimers() {
    if (!store.setJSON(timerKey, Array.from(timers.values()))) {
      toast('计时在当前页面继续，关闭后可能无法恢复。');
    }
  }
  function formatTimer(seconds) {
    const safe = Math.max(0, Math.ceil(seconds));
    return [Math.floor(safe / 60), safe % 60].map(n => String(n).padStart(2, '0')).join(':');
  }
  function chosenMinutes() {
    return Math.max(1, Math.min(90, Math.round(Number($('#cookTimerMinutes').value) || 5)));
  }
  function renderTimer() {
    const now = Date.now();
    let changed = false, ticking = false;
    for (const t of timers.values()) {
      if (!t.end) continue;
      if (t.end > now) { ticking = true; continue; }
      t.end = t.left = 0;
      changed = true;
      if (!document.hidden && now - t.saved < (t.minutes + 2) * 60000) {
        const name = api.allDishes().find(d => d.id === t.id)?.name;
        toast((name ? name + ' · ' : '') + '时间到了，检查一下火候。');
        window.OURS_FEEDBACK?.pulse('done');
      }
    }
    if (changed) persistTimers();
    if (ticking && !timerInterval) timerInterval = window.setInterval(renderTimer, 450);
    if (!ticking && timerInterval) { clearInterval(timerInterval); timerInterval = 0; }
    if (!cookingModeDishId) return;
    const t = timers.get(cookingModeDishId);
    const remaining = t ? (t.end ? t.end - now : t.left) : chosenMinutes() * 60000;
    const display = $('#cookTimerDisplay');
    const text = formatTimer(remaining / 1000);
    if (display.textContent !== text) display.textContent = text;
    const state = !t ? 'idle' : t.end ? 'running' : t.left ? 'paused' : 'done';
    if (display.dataset.state === state) return;
    display.dataset.state = state;
    const minutes = $('#cookTimerMinutes');
    minutes.disabled = state === 'running' || state === 'paused';
    if (t) minutes.value = String(t.minutes);
    $('#cookTimerStart').textContent = {idle:'开始计时',running:'暂停',paused:'继续计时',done:'再计一次'}[state];
    $('#cookPause').textContent = state === 'running' ? '保留计时并退出' : '保存并退出';
    $('#cookTimerNote').textContent = {
      idle:'关闭网页后没有系统提醒，请留意时间。',
      running:'退出做饭页后继续倒计时。关闭网页后没有系统提醒。',
      paused:'已暂停。点继续计时，或重置后修改分钟数。',
      done:'时间到了，检查一下火候。'
    }[state];
  }
  function resetCookTimer() {
    timers.delete(cookingModeDishId);
    persistTimers();
    $('#cookTimerMinutes').value = '5';
    renderTimer();
  }
  function startCookTimer() {
    const id = cookingModeDishId;
    if (!id) return;
    const now = Date.now();
    const current = timers.get(id);
    if (current?.end) {
      timers.set(id, {...current, left: Math.max(0, current.end - now), end:0, saved:now});
    } else {
      const minutes = chosenMinutes();
      timers.set(id, {id, minutes, end:now + (current?.left || minutes * 60000), left:0, saved:now});
    }
    persistTimers();
    renderTimer();
    window.OURS_FEEDBACK?.pulse('select');
  }

  function openCookingMode(dishId) {
    const dish = api.allDishes().find((item) => item.id === dishId);
    if (!dish) return;
    cookingModeDishId = dishId;
    const state = api.dishState(dishId);
    const firstOpen = dish.steps.findIndex((step, index) => !state.steps[index]);
    cookingModeStep = firstOpen >= 0 ? firstOpen : Math.max(0, dish.steps.length - 1);
    if (state.status === 'want') {
      state.status = 'practice';
      api.saveCooking();
      api.decorateDishCards();
      api.renderCookingDashboard();
    }
    $('#cookingModeTitle').textContent = dish.name;
    $('#cookModeIngredients').innerHTML = dish.ingredients.map((item) => `<li>${escapeHTML(item)}</li>`).join('');
    $('#cookTimerMinutes').value = String(timers.get(dishId)?.minutes || 5);
    $('#cookTimerDisplay').dataset.state = '';
    renderTimer();
    renderCookingStep();
    openLayer($('#cookingModeLayer'), $('.cooking-mode-dialog'));
    $('.cooking-mode-dialog').scrollTop=0;
    $('.cooking-mode-body').scrollTop=0;
  }

  function renderCookingStep() {
    const dish = api.allDishes().find((item) => item.id === cookingModeDishId);
    if (!dish || !dish.steps.length) return;
    const state = api.dishState(cookingModeDishId);
    const total = dish.steps.length;
    cookingModeStep = Math.max(0, Math.min(cookingModeStep, total - 1));
    const done = Object.values(state.steps).filter(Boolean).length;
    $('#cookModeStepTitle').textContent = state.steps[cookingModeStep] ? `第 ${cookingModeStep + 1} 步 · 已完成` : `第 ${cookingModeStep + 1} 步`;
    $('#cookModeStepText').textContent = dish.steps[cookingModeStep] || '';
    $('#cookModeProgress').textContent = `${done} / ${total} 步`;
    $('#cookModeProgressBar').style.width = `${total ? done / total * 100 : 0}%`;
    $('#cookPrev').disabled = cookingModeStep === 0;
    $('#cookNext').textContent = state.steps[cookingModeStep]
      ? (cookingModeStep === total - 1 ? '这一步已完成' : '下一步 →')
      : (cookingModeStep === total - 1 ? '完成这一步' : '完成并继续 →');
    const finish=$('#cookModeFinish');
    finish.classList.toggle('is-ready',done===total);
    finish.disabled=done!==total;
    finish.textContent=done===total?'完成烹饪':'还剩 '+(total-done)+' 步';
    $('#cookNext').disabled=done===total && cookingModeStep===total-1;
  }

  function markCookingStepDone() {
    const dish = api.allDishes().find((item) => item.id === cookingModeDishId);
    if (!dish) return false;
    const state = api.dishState(cookingModeDishId);
    state.steps[cookingModeStep] = true;
    state.status = 'practice';
    if (!api.saveCooking()) {
      toast('步骤保存失败，请检查浏览器存储空间。');
      return false;
    }
    api.decorateDishCards();
    api.renderCookingDashboard();
    document.dispatchEvent(new CustomEvent('ours:data-changed'));
    return true;
  }

  function closeCookingMode() {
    const active = timers.get(cookingModeDishId)?.end > Date.now();
    closeLayer($('#cookingModeLayer'), $('.cooking-mode-dialog'));
    if (active) toast('计时仍在继续，回到这道菜可以查看。');
  }

  function openCookingResult() {
    const dish = api.allDishes().find((item) => item.id === cookingModeDishId);
    if (!dish) return;
    const state = api.dishState(cookingModeDishId);
    const done = Object.values(state.steps).filter(Boolean).length;
    if (done < dish.steps.length) {
      toast(`还有 ${dish.steps.length - done} 个步骤没有勾选。`);
      return;
    }
    resetCookTimer();
    hideLayerNow($('#cookingModeLayer'), $('.cooking-mode-dialog'));
    resultPhotoBlob = null;
    if (resultPhotoUrl) URL.revokeObjectURL(resultPhotoUrl);
    resultPhotoUrl = '';
    $('#cookingResultTitle').textContent='记录这次做菜';
    $('#cookingResultSuccess').hidden = true;
    $('#cookingResultBody').hidden = false;
    $('#cookingResultBody').innerHTML = `
      <form class="cooking-result-form" id="cookingResultForm">
        <div class="result-form-grid">
          <label class="field">这次做菜的日子<input id="resultCookDate" type="date" value="${todayISO()}" required /></label>
          <label class="field">给自己打个分<select id="resultCookRating"><option value="5">5 · 很好吃</option><option value="4">4 · 不错</option><option value="3">3 · 还可以</option><option value="2">2 · 再练练</option><option value="1">1 · 下次一定</option></select></label>
        </div>
        <label class="field">这次的火候和心得<textarea id="resultCookNotes" rows="3" maxlength="240" placeholder="比如：这次汤汁收得刚好。"></textarea></label>
        <label class="field">这次的真实反馈<textarea id="resultCookFeedback" rows="3" maxlength="160" placeholder="对方怎么说？也可以留空。"></textarea></label>
        <label class="result-photo-field">成品照片（可选）<input id="resultCookPhoto" type="file" accept="image/*" /><img id="resultCookPhotoPreview" src="assets/dish-custom.svg" alt="成品照片预览" /><small>照片将被压缩。${window.OURS_NAMES.visibility()}。</small></label>
        <p class="profile-note" id="resultPhotoStatus" role="status">照片和反馈都可以留空。</p>
        <button class="primary-button result-submit" id="saveCookingResult" type="submit">保存这次做菜 <span>↗</span></button>
      </form>`;
    openLayer($('#cookingResultLayer'), $('.cooking-result-dialog'));
    $('#resultCookDate').focus({ preventScroll: true });
  }

  function compressResultPhoto(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) return reject(new Error('请选择图片文件。'));
      if (file.size > 12 * 1024 * 1024) return reject(new Error('照片太大，请选择 12MB 以内的图片。'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('照片读取失败。'));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error('这张照片暂时无法处理。'));
        image.onload = () => {
          const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          const context = canvas.getContext('2d');
          context.fillStyle = '#f3ece4';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('照片处理失败。')), 'image/jpeg', .82);
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function saveCookingResult(event) {
    event.preventDefault();
    const dish = api.allDishes().find((item) => item.id === cookingModeDishId);
    if (!dish) return;
    const date = $('#resultCookDate').value;
    if (!date) {
      toast('请选择这次做菜的日期。');
      return;
    }
    const button = $('#saveCookingResult');
    if (button.disabled) return;
    button.disabled = true;
    const logId = `${dish.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const photoId = resultPhotoBlob ? `cook-${logId}` : '';
    const state = api.dishState(dish.id);
    const snapshot = JSON.stringify(state);
    if (resultPhotoBlob) {
      try {
        await store.putPhoto(photoId, resultPhotoBlob);
      } catch {
        button.disabled = false;
        toast('成品照片保存失败，请换一张小一点的照片。');
        return;
      }
    }
    const log = {
      id: logId,
      date,
      rating: Number($('#resultCookRating').value) || 5,
      notes: $('#resultCookNotes').value.trim(),
      feedback: $('#resultCookFeedback').value.trim(),
      photoId,
      createdAt: new Date().toISOString(),
    };
    state.logs.unshift(log);
    state.status = 'done';
    state.steps = {};
    if (!api.saveCooking()) {
      Object.keys(state).forEach((key) => delete state[key]);
      Object.assign(state, JSON.parse(snapshot));
      if (photoId) store.deletePhoto(photoId).catch(() => {});
      button.disabled = false;
      toast('做菜记录保存失败，请检查浏览器存储空间。');
      return;
    }
    lastResult = { dish, log };
    resultPhotoBlob = null;
    api.decorateDishCards();
    api.renderCookingDashboard();
    document.dispatchEvent(new CustomEvent('ours:data-changed'));
    window.OURS_FEEDBACK?.pulse('done');
    renderCookingResultSuccess();
  }

  function existingResultMemory() {
    if (!lastResult) return null;
    return api.getAllMemories().find((memory) => memory.cookingLogId === lastResult.log.id) || null;
  }

  function renderCookingResultSuccess() {
    if (!lastResult) return;
    const existing = existingResultMemory();
    $('#cookingResultBody').hidden = true;
    const success = $('#cookingResultSuccess');
    success.hidden = false;
    $('#cookingResultTitle').textContent='这顿饭做好了';
    $('.cooking-result-dialog').scrollTop=0;
    success.innerHTML = `
      <img class="result-cover" src="${escapeHTML(resultPhotoUrl || lastResult.dish.image || 'assets/dish-custom.svg')}" alt="">
      <p>${escapeHTML(lastResult.log.date)}　·　${lastResult.log.rating} 分</p>
      <h3>${escapeHTML(lastResult.dish.name)}</h3>
      <p>${escapeHTML(lastResult.log.notes || '今天的做菜记录已保存。')}</p>
      <button type="button" data-cook-result="memory">${existing ? '查看这顿饭的时光' : '把这顿饭留在时光'}</button>
      <button type="button" data-cook-result="share">分享这次做菜</button>
      <button type="button" data-cook-result="close">先到这里</button>`;
  }

  function openResultAsMemory() {
    if (!lastResult) return;
    const existing = existingResultMemory();
    if (existing) {
      hideLayerNow($('#cookingResultLayer'), $('.cooking-result-dialog'));
      api.openMemoryById(existing.id);
      return;
    }
    const { dish, log } = lastResult;
    const textParts = [
      log.notes ? `这次的心得：${log.notes}` : '',
      log.feedback ? `用餐反馈：${log.feedback}` : '',
    ].filter(Boolean);
    const prefill = {
      title: `${dish.name}，今天做给你吃`,
      date: log.date,
      location: '我们的厨房',
      text: textParts.join('\n') || '今天把这道菜端上了我们的桌，想把这个普通又认真的一天留下来。',
      dishId: dish.id,
      cookingLogId: log.id,
    };
    // The cooking log already owns this photo. Reuse its ID in the memory.
    if (log.photoId) prefill.photoId=log.photoId;
    closeLayer($('#cookingResultLayer'), $('.cooking-result-dialog'));
    window.setTimeout(() => api.openMemoryEditor(null, prefill), reducedMotion ? 0 : 180);
  }

  function renderCookingHistory(dishId) {
    const container = $('#cookingHistory');
    if (!container) return;
    const dish = api.allDishes().find((item) => item.id === dishId);
    const logs = dish ? api.dishState(dish.id).logs : [];
    if (!dish || !logs.length) {
      container.hidden = true;
      container.innerHTML = '';
      return;
    }
    container.hidden = false;
    container.innerHTML = `<div class="cooking-history-head"><h3>做过的日子</h3><small>记录仍在，随时可以补一段回忆。</small></div>${logs.slice(0, 4).map((log) => {
      const memory = api.getAllMemories().find((item) => item.cookingLogId === log.id);
      return `<article class="cooking-history-item"><time>${escapeHTML(log.date)}</time><div><strong>${log.rating || '—'} 分</strong><p>${escapeHTML(log.notes || log.feedback || '这一天的味道，留给以后再想起。')}</p></div><button type="button" data-cooking-log-id="${escapeHTML(log.id)}">${memory ? '查看纪念' : '收进回忆'}</button></article>`;
    }).join('')}`;
  }

  async function openCookingLogMemory(dishId, logId) {
    const dish = api.allDishes().find((item) => item.id === dishId);
    const log = dish ? api.dishState(dish.id).logs.find((item) => item.id === logId) : null;
    if (!dish || !log) return;
    lastResult = { dish, log };
    const existing = existingResultMemory();
    if (existing) {
      api.openMemoryById(existing.id);
      return;
    }
    openResultAsMemory();
  }

  async function shareCookingResult() {
    if (!lastResult) return;
    const { dish, log } = lastResult;
    const text = `OURS · 今天为你下厨\n\n${dish.name}\n${log.date} · ${log.rating} 分\n${log.notes ? `\n${log.notes}` : ''}${log.feedback ? `\n用餐反馈：${log.feedback}` : ''}\n\n认真做完一顿饭，也想把这一天留下来。`;
    await shareText('OURS · 今天为你下厨', text);
  }
  function readProfile() {
    return store.getJSON('ours-profile-v1', {}) || {};
  }

  async function applyHeroProfile() {
    const profile = readProfile();
    if (!profile.photoId) return;
    try {
      const blob = await store.getPhoto(profile.photoId);
      if (!blob) return;
      if (heroObjectUrl) URL.revokeObjectURL(heroObjectUrl);
      heroObjectUrl = URL.createObjectURL(blob);
      const image = $('#heroProfilePhoto');
      if (image) {
        image.src = heroObjectUrl;
        image.alt = '我们的首页合照';
      }
      const caption = $('#heroProfileCaption');
      if (caption) caption.textContent = profile.heroCaption || '我们的封面照片';
      const author = $('#heroProfileAuthor');
      if (author) author.textContent = 'OUR PHOTO · US';
      $('#heroStage')?.classList.add('has-real-photo');
    } catch {}
  }

  let profileAtOpen, profileInitial='', photoGeneration=0;
  const profileValues=()=>JSON.stringify($$('#profileForm input:not([type=file])').map(el=>el.value));
  const isProfileDirty=()=>profilePhotoBlob || profileRemovePhoto || profileInitial!==profileValues();
  function birthdayFields(profile,role) {
    const owner=role==='owner';
    const key=owner?'ownerBirthday':'birthday';
    const id=owner?'profileOwnerBirthday':'profileBirthday';
    return `<fieldset class="profile-birthday">
      <legend>${role===window.OURS_NAMES.role()?'我':'对方'}的生日</legend>
      ${[['Month','月',1,12],['Day','日',1,31],['Year','年（选填）',1900,new Date().getFullYear()]].map(([part,label,min,max])=>
        `<label class="field"><input id="${id+part}" type="number" inputmode="numeric" min="${min}" max="${max}" value="${escapeHTML(profile[key+part]||'')}" placeholder="${label}" aria-label="生日${label}"></label>`).join('')}
    </fieldset>`;
  }
  async function openProfile() {
    const profile=profileAtOpen=readProfile();
    const generation=++photoGeneration;
    profilePhotoBlob = null;
    profileRemovePhoto = false;
    if (profilePhotoUrl) URL.revokeObjectURL(profilePhotoUrl);
    profilePhotoUrl = '';
    const role=window.OURS_NAMES.role();
    const member=role==='member';
    const color=profile.favoriteColor||'#9f4856';
    $('#profileBody').innerHTML = `
      <form id="profileForm" class="profile-form">
        <div class="profile-photo-panel">
          <img class="profile-photo-preview" id="profilePhotoPreview" src="assets/shore-small.webp" alt="封面预览" />
          <div><label class="profile-upload">换照片<input id="profilePhoto" type="file" accept="image/*"></label>
          <button id="removeProfilePhoto" type="button" ${profile.photoId?'':'hidden'}>恢复默认</button>
          <small id="profilePhotoStatus" role="status">${profile.photoId?'读取中…':'默认封面'}</small></div>
        </div>
        <div class="profile-fields">
          <div class="profile-pair">
            ${(member?['member','owner']:['owner','member']).map(who=>{
              const owner=who==='owner';
              const label=who===role?'我':'对方';
              const name=profile[owner?'myName':'herName']||'';
              return `<label class="field">${label}的昵称<input id="${owner?'profileMyName':'profileHerName'}" maxlength="20" value="${escapeHTML(name)}" placeholder="${label}"></label>`;
            }).join('')}
          </div>
          <label class="field">在一起的日期<input id="profileStart" type="date" max="${todayISO()}" value="${escapeHTML(profile.relationshipStart||'')}"></label>
          ${birthdayFields(profile,role)}
          ${birthdayFields(profile,member?'owner':'member')}
          <label class="field">封面寄语<input id="profileHeroCaption" maxlength="40" value="${escapeHTML(profile.heroCaption||'')}" placeholder="在封面留一句话"></label>
          <label class="field profile-tint">爱心颜色<input id="profileColor" type="color" value="${escapeHTML(color)}"></label>
          <p class="profile-note">${window.OURS_CLOUD?.configured===false?'仅保存在这台设备。':window.OURS_NAMES.visibility()+'。'}日期和昵称均可留空。</p>
        </div>
      </form>`;
    $('.profile-save').disabled=false;
    profileInitial=profileValues();
    $('.profile-dialog').scrollTop=0;
    openLayer($('#profileLayer'), $('.profile-dialog'));
    if (profile.photoId) {
      try {
        const blob = await store.getPhoto(profile.photoId);
        if(generation!==photoGeneration)return;
        if (!blob)throw Error();
        profilePhotoUrl = URL.createObjectURL(blob);
        $('#profilePhotoPreview').src = profilePhotoUrl;
        $('#profilePhotoStatus').textContent = '当前照片';
      } catch {
        if(generation===photoGeneration)$('#profilePhotoStatus').textContent='照片暂不可用';
      }
    }
  }

  function closeProfile(saved=false) {
    if(saved!==true && isProfileDirty() && !confirm('放弃这次对小档案的修改？'))return false;
    ++photoGeneration;
    closeLayer($('#profileLayer'), $('.profile-dialog'));
    profilePhotoBlob = null;
    profileRemovePhoto = false;
    if (profilePhotoUrl) URL.revokeObjectURL(profilePhotoUrl);
    profilePhotoUrl = '';
  }

  function compressProfilePhoto(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) return reject(new Error('请选择图片文件。'));
      if (file.size > 15 * 1024 * 1024) return reject(new Error('照片太大，请选择 15MB 以内的图片。'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('照片读取失败。'));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error('这张照片暂时无法处理。'));
        image.onload = () => {
          const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          const context = canvas.getContext('2d');
          context.fillStyle = '#f3ece4';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('照片处理失败。')), 'image/jpeg', .84);
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function saveProfile(event) {
    event.preventDefault();
    const submit=$('.profile-save');
    if(submit.disabled)return;
    const birthdays={};
    for(const owner of [true,false]){
      const prefix=owner?'#profileOwnerBirthday':'#profileBirthday';
      const key=owner?'ownerBirthday':'birthday';
      const m=Number($(prefix+'Month').value)||null;
      const d=Number($(prefix+'Day').value)||null;
      const y=Number($(prefix+'Year').value)||null;
      const date=new Date(y||2000,m-1,d);
      if((m||d||y) && (!m || !d || date.getMonth()!==m-1 || date.getDate()!==d || (y && date>new Date()))){
        $(prefix+(!m?'Month':'Day')).focus();
        toast('请检查生日的月份和日期。');
        return;
      }
      birthdays[key+'Month']=m;
      birthdays[key+'Day']=d;
      birthdays[key+'Year']=y;
    }
    const edited={...profileAtOpen,...birthdays,
      myName:$('#profileMyName').value.trim(),
      herName:$('#profileHerName').value.trim(),
      relationshipStart:$('#profileStart').value,
      heroCaption:$('#profileHeroCaption').value.trim(),
      favoriteColor:$('#profileColor').value,
      updatedAt:new Date().toISOString()
    };
    if(!profileAtOpen.favoriteColor && edited.favoriteColor==='#9f4856')delete edited.favoriteColor;
    const generation=photoGeneration;
    submit.disabled=true;
    if(profileRemovePhoto)edited.photoId='';
    let createdPhotoId='';
    if (profilePhotoBlob) {
      createdPhotoId='profile-cover-'+crypto.randomUUID();
      try {
        await store.putPhoto(createdPhotoId,profilePhotoBlob);
        if(generation!==photoGeneration){await store.deletePhoto(createdPhotoId);return}
        edited.photoId=createdPhotoId;
      } catch {
        submit.disabled=false;
        toast('封面没有保存，请换一张较小的照片。');
        return;
      }
    }
    const previousProfile=readProfile();
    let nextProfile=window.OURS_PROFILE.merge(profileAtOpen,edited,previousProfile);
    if(!nextProfile && confirm('对方刚更新了同一项。要用你填写的内容覆盖这一项吗？')){
      nextProfile=window.OURS_PROFILE.merge(profileAtOpen,edited,previousProfile,'local');
    }
    if(!nextProfile || !store.setJSON('ours-profile-v1',nextProfile)){
      if(createdPhotoId)store.deletePhoto(createdPhotoId).catch(()=>{});
      submit.disabled=false;
      if(nextProfile)toast('档案保存失败，请检查本机空间。');
      return;
    }
    if(createdPhotoId || profileRemovePhoto){
      if(createdPhotoId)window.OURS_DEVICE.removeItem('ours-time-cover');
      else window.OURS_DEVICE.setItem('ours-time-cover','shore');
      if(previousProfile.photoId && previousProfile.photoId!==nextProfile.photoId)store.deletePhoto(previousProfile.photoId).catch(()=>{});
    }
    document.dispatchEvent(new CustomEvent('ours:data-changed',{detail:{source:'profile'}}));
    closeProfile(true);
    toast('小档案已保存。');
  }

  async function buildOrderCardFile(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const context = canvas.getContext('2d');
    const gradient = context.createLinearGradient(0, 0, 1080, 1350);
    gradient.addColorStop(0, '#3b171d');
    gradient.addColorStop(1, '#120e0d');
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = 'rgba(239, 226, 199, .26)';
    context.lineWidth = 2;
    context.strokeRect(60, 60, 960, 1230);
    context.fillStyle = '#d0ad76';
    context.font = '30px Georgia, serif';
    context.fillText('OURS · A LITTLE WORLD FOR TWO', 105, 145);
    context.fillStyle = '#f3ece4';
    context.font = '96px Georgia, serif';
    context.fillText('点菜单', 105, 290);
    context.font = '30px "Microsoft YaHei", sans-serif';
    context.fillStyle = 'rgba(243, 236, 228, .75)';
    const wrapped = text.split('\n').flatMap((line) => {
      const output = [];
      let rest = line;
      while (rest.length > 24) {
        output.push(rest.slice(0, 24));
        rest = rest.slice(24);
      }
      output.push(rest);
      return output;
    });
    wrapped.slice(0, 22).forEach((line, index) => context.fillText(line, 105, 390 + index * 45));
    context.fillStyle = '#d0ad76';
    context.fillRect(105, 1190, 870, 2);
    context.font = '24px "Microsoft YaHei", sans-serif';
    context.fillText('等你入席。', 105, 1242);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return blob ? new File([blob], 'OURS-tonight-menu.png', { type: 'image/png' }) : null;
  }

  async function shareOrder() {
    const text = $('#orderSuccessCopy')?.textContent?.trim();
    if (!text) return;
    try {
      const file = await buildOrderCardFile(text);
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: 'OURS · 点菜单', text: '这顿一起吃。', files: [file] });
        return;
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
    await shareText('OURS · 点菜单', text);
  }

  function focusWish(id) {
    window.OURS_APP_SHELL?.navigate('plans','wishes',{focus:false});
    const item = $(`[data-wish-id="${CSS.escape(id)}"]`);
    if (!item) return;
    requestAnimationFrame(()=>requestAnimationFrame(()=>item.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block:'center' })));
    item.classList.add('is-focused');
    window.setTimeout(() => {
      item.classList.remove('is-focused');
      item.querySelector('button')?.focus({ preventScroll: true });
    }, reducedMotion ? 0 : 650);
  }
  function bindSecondPass() {
    $('#openProfile')?.addEventListener('click', openProfile);
    $('#openProfileMobile')?.addEventListener('click', () => {
      if (document.body.classList.contains('menu-open')) {
        $('#menuToggle')?.click();
        window.setTimeout(() => {
          $('#dockMore')?.focus({ preventScroll: true });
          openProfile();
        }, reducedMotion ? 0 : 90);
      } else {
        openProfile();
      }
    });
    $('#profileLayer')?.addEventListener('click',event=>{
      if(event.target.closest('[data-notification-settings]') && isProfileDirty()){
        event.stopImmediatePropagation();
        toast('请先保存档案，再管理通知。');
      }
    },true);
    $('#closeProfile')?.addEventListener('click', closeProfile);
    $('#profileBackdrop')?.addEventListener('click', closeProfile);
    $('#profileBody')?.addEventListener('submit', (event) => {
      if (event.target.id === 'profileForm') saveProfile(event);
    });
    $('#profileBody')?.addEventListener('change', async (event) => {
      if (event.target.id !== 'profilePhoto') return;
      const file = event.target.files?.[0];
      if (!file) return;
      const generation=++photoGeneration;
      $('.profile-save').disabled=true;
      $('#profilePhotoStatus').textContent='处理照片中…';
      try {
        const blob = await compressProfilePhoto(file);
        if(generation!==photoGeneration)return;
        profilePhotoBlob=blob;
        profileRemovePhoto = false;
        if (profilePhotoUrl) URL.revokeObjectURL(profilePhotoUrl);
        profilePhotoUrl = URL.createObjectURL(profilePhotoBlob);
        $('#profilePhotoPreview').src = profilePhotoUrl;
        $('#removeProfilePhoto').hidden=false;
        $('#profilePhotoStatus').textContent = '新封面已经准备好';
        toast('封面照片已经准备好。');
      } catch (error) {
        if(generation===photoGeneration)$('#profilePhotoStatus').textContent=error.message || '照片处理失败。';
      } finally {
        event.target.value='';
        if(generation===photoGeneration)$('.profile-save').disabled=false;
      }
    });
    $('#profileBody')?.addEventListener('click', (event) => {
      if (!event.target.closest('#removeProfilePhoto')) return;
      profilePhotoBlob = null;
      ++photoGeneration;
      $('.profile-save').disabled=false;
      profileRemovePhoto = true;
      if (profilePhotoUrl) URL.revokeObjectURL(profilePhotoUrl);
      profilePhotoUrl = '';
      $('#profilePhotoPreview').src = 'assets/shore-small.webp';
      $('#removeProfilePhoto').hidden=true;
      $('#profilePhotoStatus').textContent = '保存后会恢复默认封面';
    });

    $('#openYearReview')?.addEventListener('click', () => renderYearReview());
    $('#closeYearReview')?.addEventListener('click', () => closeLayer($('#yearReviewLayer'), $('.year-review-dialog')));
    $('#yearReviewBackdrop')?.addEventListener('click', () => closeLayer($('#yearReviewLayer'), $('.year-review-dialog')));
    $('#shareOrder')?.addEventListener('click', shareOrder);

    $('#closeCookingMode')?.addEventListener('click', closeCookingMode);
    $('#cookingModeBackdrop')?.addEventListener('click', closeCookingMode);
    $('#cookPause')?.addEventListener('click', closeCookingMode);
    $('#cookPrev')?.addEventListener('click', () => {
      cookingModeStep = Math.max(0, cookingModeStep - 1);
      renderCookingStep();
    });
    $('#cookNext')?.addEventListener('click', () => {
      const dish = api.allDishes().find((item) => item.id === cookingModeDishId);
      if (!dish) return;
      const state = api.dishState(cookingModeDishId);
      if (!state.steps[cookingModeStep] && !markCookingStepDone()) return;
      cookingModeStep = Math.min(dish.steps.length - 1, cookingModeStep + 1);
      renderCookingStep();
    });
    $('#cookTimerMinutes').addEventListener('input', () => {
      const id = cookingModeDishId;
      if (timers.has(id) && !timers.get(id).end && !timers.get(id).left) {
        timers.delete(id);
        persistTimers();
      }
      renderTimer();
    });
    $('#cookTimerMinutes').addEventListener('change', e => { e.target.value = String(chosenMinutes()); });
    window.addEventListener('storage', e => {
      if (e.key !== window.OURS_DEVICE.keyFor(timerKey)) return;
      timers = readTimers();
      $('#cookTimerDisplay').dataset.state = '';
      renderTimer();
    });
    renderTimer();
    $('#cookTimerStart')?.addEventListener('click', startCookTimer);
    $('#cookTimerReset')?.addEventListener('click', resetCookTimer);
    $('#cookModeFinish')?.addEventListener('click', openCookingResult);

    $('#closeCookingResult')?.addEventListener('click', () => closeLayer($('#cookingResultLayer'), $('.cooking-result-dialog')));
    $('#cookingResultBackdrop')?.addEventListener('click', () => closeLayer($('#cookingResultLayer'), $('.cooking-result-dialog')));
    $('#cookingResultBody')?.addEventListener('submit', (event) => {
      if (event.target.id === 'cookingResultForm') saveCookingResult(event);
    });
    $('#cookingResultBody')?.addEventListener('change', async (event) => {
      if (event.target.id !== 'resultCookPhoto') return;
      const file = event.target.files?.[0];
      if (!file) return;
      const button=$('#saveCookingResult'), info=$('#resultPhotoStatus');
      button.disabled=true;
      event.target.disabled=true;
      info.textContent='正在处理照片…';
      try {
        const photo=await compressResultPhoto(file);
        if (!button.isConnected) return;
        resultPhotoBlob=photo;
        if (resultPhotoUrl) URL.revokeObjectURL(resultPhotoUrl);
        resultPhotoUrl=URL.createObjectURL(photo);
        $('#resultCookPhotoPreview').src=resultPhotoUrl;
        info.textContent='成品照已就绪。';
      } catch (error) {
        info.textContent=error.message || '这张照片处理失败，请重新选择。';
      } finally {
        button.disabled=false;
        event.target.disabled=false;
      }
    });
    $('#cookingHistory')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-cooking-log-id]');
      const dishId = $('#dishModalTitle').dataset.dishId;
      if (!button || !dishId) return;
      openCookingLogMemory(dishId, button.dataset.cookingLogId);
    });
    $('#cookingResultSuccess')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-cook-result]');
      if (!button) return;
      if (button.dataset.cookResult === 'memory') openResultAsMemory();
      if (button.dataset.cookResult === 'share') shareCookingResult();
      if (button.dataset.cookResult === 'close') closeLayer($('#cookingResultLayer'), $('.cooking-result-dialog'));
    });

    document.addEventListener('ours:start-cooking', (event) => {
      if (event.detail?.id) openCookingMode(event.detail.id);
    });    document.addEventListener('ours:dish-opened', (event) => {
      if (event.detail?.id) renderCookingHistory(event.detail.id);
    });
    document.addEventListener('ours:wish-memory', (event) => {
      if (event.detail?.id) openWishMemory(event.detail.id);
    });
    document.addEventListener('ours:focus-wish', (event) => {
      if (event.detail?.id) focusWish(event.detail.id);
    });
    document.addEventListener('ours:data-changed', () => {
      renderRecent();
      if (lastResult && !$('#cookingResultSuccess').hidden) renderCookingResultSuccess();
      const openDishId = $('#dishModalTitle').dataset.dishId;
      if (openDishId && !$('#dishLayer').hidden) renderCookingHistory(openDishId);
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) renderTimer();
    });

    document.addEventListener('keydown', (event) => {
      const layers = [
        [$('#profileLayer'), $('.profile-dialog')],
        [$('#yearReviewLayer'), $('.year-review-dialog')],
        [$('#cookingResultLayer'), $('.cooking-result-dialog')],
        [$('#cookingModeLayer'), $('.cooking-mode-dialog')],
      ];
      const top = layers.find(([layer]) => layer && !layer.hidden);
      if (event.key === 'Escape' && top) {
        event.preventDefault();
        if(top[0].id==='profileLayer')closeProfile();
        else if(top[0].id==='cookingModeLayer')closeCookingMode();
        else closeLayer(top[0], top[1]);
        return;
      }
      if (event.key !== 'Tab' || !top) return;
      const focusable = $$('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]', top[1])
        .filter((element) => element.offsetParent !== null);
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
  }

  function syncModalScroll() {
    const visible = $('.modal-layer:not([hidden]), .drawer-layer:not([hidden]), .install-layer:not([hidden])');
    document.body.classList.toggle('modal-open', Boolean(visible));
  }

  function initSecondPass() {
    bindSecondPass();
    applyHeroProfile();
    renderRecent();
    syncModalScroll();
    const observer = new MutationObserver(syncModalScroll);
    observer.observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
  }

  window.OURS_SECOND_PASS_API = {
    openCookingMode,
    openProfile,
    renderRecent,
    renderYearReview,
    openResultAsMemory,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSecondPass, { once: true });
  } else {
    initSecondPass();
  }
})();