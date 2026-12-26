(() => {
  const config = window.OURS_CONFIG;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));

  const money = (value) => `¥ ${Number(value).toLocaleString('zh-CN')}`;

  const parseLocalDate = (value) => {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day);
  };

  const startOfToday = () => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  };

  const formatDate = (date) => new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: 'long', day: 'numeric',
  }).format(date);

  const dateSerial = (date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
  const dayDiff = (a, b) => dateSerial(a) - dateSerial(b);

  function updateDates() {
    const today = startOfToday();
    const start = config.relationshipStart ? parseLocalDate(config.relationshipStart) : today;
    const hasBirthday = config.birthday.month && config.birthday.day;
    const days = Math.max(1, dayDiff(today, start) + 1);
    const now = new Date();
    let birthday = new Date(now.getFullYear(), config.birthday.month - 1, config.birthday.day);
    if (birthday < today) birthday = new Date(now.getFullYear() + 1, config.birthday.month - 1, config.birthday.day);

    $('#togetherDays').textContent = config.relationshipStart ? `DAY ${days}` : '—';
    $('#todayLabel').textContent = formatDate(today);
    $('#daysNumber').textContent = config.relationshipStart ? String(days) : '—';
    $('#birthdayDays').textContent = hasBirthday ? String(Math.max(0, dayDiff(birthday, today))) : '—';
    if ($('#mobileTogetherDays')) $('#mobileTogetherDays').textContent = $('#daysNumber').textContent;
    if ($('#mobileBirthdayDays')) $('#mobileBirthdayDays').textContent = $('#birthdayDays').textContent;
    $('#startDateLabel').textContent = !config.relationshipStart?'还没设置纪念日':`从 ${formatDate(start)} 开始`;
    $('#birthdayDateLabel').textContent = !hasBirthday?'还没设置生日':`${formatDate(birthday)} · 生日倒计时`;
  }

  function updateClock() {
    const now = new Date();
    $('#liveTime').textContent = now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  let toastTimer = 0;
  function dismissToast() {
    window.clearTimeout(toastTimer);
    $('#toast').classList.remove('is-visible');
  }
  document.addEventListener('ours:section',dismissToast);
  document.addEventListener('pointerdown',dismissToast,true);
  document.addEventListener('keydown',dismissToast,true);
  function showToast(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 2600);
  }
  let audioContext = null;
  let ambientGain = null;
  let soundOn = false;

  async function toggleSound() {
    const button = $('#soundToggle');
    try {
      if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        ambientGain = audioContext.createGain();
        ambientGain.gain.value = 0.0001;
        ambientGain.connect(audioContext.destination);
        [82.41, 123.47, 164.81].forEach((frequency, index) => {
          const oscillator = audioContext.createOscillator();
          const gain = audioContext.createGain();
          oscillator.type = index === 1 ? 'triangle' : 'sine';
          oscillator.frequency.value = frequency;
          gain.gain.value = index === 2 ? 0.28 : 0.4;
          oscillator.connect(gain);
          gain.connect(ambientGain);
          oscillator.start();
        });
      }
      await audioContext.resume();
      soundOn = !soundOn;
      const now = audioContext.currentTime;
      ambientGain.gain.cancelScheduledValues(now);
      ambientGain.gain.exponentialRampToValueAtTime(soundOn ? 0.018 : 0.0001, now + 0.8);
      button.classList.toggle('is-on', soundOn);
      button.setAttribute('aria-pressed', String(soundOn));
      button.innerHTML = `SOUND <i></i>`;
    } catch {
      showToast('当前浏览器暂时不能播放环境音。');
    }
  }

  function bindNavigation() {
    const toggle = $('#menuToggle');
    const menu = $('#mobileMenu');
    const setOpen = (open) => {
      if (!open && menu.contains(document.activeElement)) toggle.focus({ preventScroll: true });
      document.body.classList.toggle('menu-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      menu.setAttribute('aria-hidden', String(!open));
      menu.inert = !open;
    };
    toggle.addEventListener('click', () => setOpen(!document.body.classList.contains('menu-open')));
    $$('a, button', menu).forEach((item) => item.addEventListener('click', () => {
      if (item.id !== 'openProfileMobile') setOpen(false);
    }));
    setOpen(false);
  }
  const CART_KEY = 'ours-supper-cart-v2';
  const LAST_ORDER_KEY = 'ours-supper-last-order-v2';
  const CUSTOM_DISH_KEY = 'ours-custom-dishes-v1';
  let activeCategory = '全部';
  let activeDishId = null;
  let modalQuantity = 1;
  let cart = loadCart();
  let customDishes = loadCustomDishes();
  let editingDishId = null;
  let pendingDishImage = '';
  let deleteConfirmTimer = 0;
  const layerFocus = new WeakMap();

  function loadCart() {
    try {
      const value = JSON.parse(window.OURS_DEVICE.getItem(CART_KEY));
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {}
    return {};
  }

  function loadCustomDishes() {
    try {
      const saved = JSON.parse(window.OURS_DEVICE.getItem(CUSTOM_DISH_KEY));
      if (Array.isArray(saved)) {
        return saved.filter((dish) => dish && dish.id && dish.name && dish.category).map((dish) => ({
          ...dish,
          custom: true,
          price: Math.max(0, Number(dish.price) || 0),
          ingredients: Array.isArray(dish.ingredients) ? dish.ingredients : [],
          steps: Array.isArray(dish.steps) ? dish.steps : [],
        }));
      }
    } catch {}
    return [];
  }

  function saveCustomDishes() {
    try {
      window.OURS_DEVICE.setItem(CUSTOM_DISH_KEY, JSON.stringify(customDishes));
      document.dispatchEvent(new CustomEvent('ours:data-changed', { detail: { source: 'dish' } }));
      return true;
    } catch {
      return false;
    }
  }

  function getBuiltInDishes() {
    const extra = Array.isArray(window.OURS_EXTRA_MENU) ? window.OURS_EXTRA_MENU : [];
    return [...config.menu, ...extra];
  }

  function getAllDishes() {
    return [...getBuiltInDishes(), ...customDishes];
  }
  function saveCart() {
    try { window.OURS_DEVICE.setItem(CART_KEY, JSON.stringify(cart)); } catch {}
  }

  function getCartCount() {
    return Object.values(cart).reduce((sum, quantity) => sum + Number(quantity || 0), 0);
  }

  const prepTime = value => String(value || '').replace(/\s*MIN$/i,' 分钟').replace(/\s*HR$/i,' 小时');
  const shortPrep = dish => {
    const match = prepTime(dish.time).match(/^\s*(\d+(\.\d+)?)\s*(分钟|分|小时)$/);
    return Boolean(match && Number(match[1]) * (match[3] === '小时' ? 60 : 1) <= 20);
  };
  let menuCards = [];
  let renderedCustom = null;
  function filterDishes() {
    const words = $('#menuSearch').value.trim().toLowerCase().split(/\s+/);
    let count = 0;
    for (const {card,dish,terms} of menuCards) {
      const matches = activeCategory === '全部' || dish.category === activeCategory ||
        (activeCategory === '快手菜' && shortPrep(dish)) ||
        (activeCategory === '想吃' && window.OURS_FEATURES_API.dishState(dish.id).craving);
      const visible = matches && words.every(word=>terms.includes(word));
      if (visible) count++;
      if (card.hidden === visible) card.hidden = !visible;
    }
    const empty = $('#menuEmpty');
    empty.hidden = Boolean(count);
    $('#chefPick').disabled = count===0;
    if (!count) {
      const saved = activeCategory === '想吃' && !words[0];
      empty.querySelector('strong').textContent = saved ? '想吃的菜会留在这儿' : '没有找到合适的菜';
      empty.querySelector('span').textContent = saved ? '点一下菜名旁的爱心，下次更好找。' : '换个分类，试试搜食材或口味。';
    }
  }

  function renderDishes() {
    if (menuCards.length && renderedCustom === customDishes) {
      filterDishes();
      return;
    }
    renderedCustom = customDishes;
    const dishes = getAllDishes();
    const icon = window.OURS_APP_SHELL.icon;
    const grid = $('#dishGrid');
    grid.innerHTML = dishes.map(dish => `
      <article class="dish-card ${dish.custom ? 'is-custom' : ''}" data-dish-id="${escapeHTML(dish.id)}">
        <button class="dish-open" type="button" data-action="recipe" aria-label="查看${escapeHTML(dish.name)}的菜谱">
          <span class="dish-visual">
            <img src="${escapeHTML(dish.image)}" width="392" height="392" alt="" decoding="async" loading="lazy">
          </span>
          <span class="dish-copy">
            <span class="dish-title-row"><strong>${escapeHTML(dish.name)}</strong></span>
            <span class="dish-desc">${escapeHTML(dish.flavor)}</span>
            <span class="dish-foot"><small>${icon('clock')}${escapeHTML(prepTime(dish.time))}</small></span>
          </span>
        </button>
        <button class="dish-heart" type="button" data-action="crave" aria-label="想吃${escapeHTML(dish.name)}" aria-pressed="false">${icon('us')}</button>
        <div class="dish-stepper">
          <button class="dish-minus" data-action="minus" type="button" aria-label="减少一份${escapeHTML(dish.name)}" hidden>−</button>
          <output hidden></output>
          <button class="dish-add" type="button" data-action="add" aria-label="加一份${escapeHTML(dish.name)}">${icon('plus')}</button>
        </div>
      </article>`).join('');
    menuCards = Array.from(grid.children,(card,i) => {
      const dish = dishes[i];
      const terms = [dish.name,dish.en,dish.category,dish.flavor,...dish.ingredients].join(' ').toLowerCase();
      return {card,dish,terms};
    });
    filterDishes();
    updateQuantities();
    document.dispatchEvent(new CustomEvent('ours:dishes-rendered'));
  }

  function updateQuantities() {
    for (const {card,dish} of menuCards) {
      const count = Number(cart[dish.id]) || 0;
      if (card.dataset.quantity === String(count)) continue;
      card.dataset.quantity = count;
      const output = $('output', card);
      output.textContent = String(count);
      output.hidden = !count;
      $('.dish-minus',card).hidden = !count;
    }
  }

  const layerTimers = new WeakMap();
  function openLayer(layer, panel) {
    clearTimeout(layerTimers.get(layer));
    layerTimers.delete(layer);
    layerFocus.set(layer, document.activeElement);
    layer.hidden = false;
    if (panel) panel.scrollTop = 0;
    document.body.classList.add('modal-open');
    window.requestAnimationFrame(() => {
      if (layerTimers.has(layer)) return;
      layer.classList.add('is-open');
      panel?.classList.add('is-open');
      panel?.setAttribute('aria-hidden', 'false');
      const focusTarget = panel?.querySelector('.close-button, button, input');
      focusTarget?.focus({ preventScroll: true });
    });
  }

  function closeLayer(layer, panel) {
    if (panel?.contains(document.activeElement)) document.activeElement.blur();
    layer.classList.remove('is-open');
    panel?.classList.remove('is-open');
    panel?.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    const target = layerFocus.get(layer);
    layerTimers.set(layer, window.setTimeout(() => {
      layer.hidden = true;
      layerTimers.delete(layer);
      if (!document.body.classList.contains('modal-open')) target?.focus?.({ preventScroll: true });
    }, reducedMotion ? 0 : 210));
  }

  function openDish(id) {
    const dish = getAllDishes().find((item) => item.id === id);
    if (!dish) return;
    activeDishId = id;
    $('#dishDialog').scrollTop = 0;
    modalQuantity = 1;
    $('#dishModalImage').src = dish.image;
    $('#dishModalImage').alt = dish.name;
    $('#dishModalCategory').textContent = dish.category;
    $('#dishModalNumber').textContent = dish.number;
    $('#dishModalTitle').textContent = dish.name;
    $('#dishModalTitle').dataset.dishId = id;
    $('#dishModalDesc').textContent = dish.desc;
    $('#dishModalTime').textContent = prepTime(dish.time);
    $('#dishModalServes').textContent = dish.serves + ' 人份';
    $('#dishModalFlavor').textContent = dish.flavor;
    $('#dishModalIngredients').innerHTML = dish.ingredients.map((item) => `<li>${escapeHTML(item)}</li>`).join('');
    $('#dishModalSteps').innerHTML = dish.steps.map((item) => `<li>${escapeHTML(item)}</li>`).join('');
    $('#modalQuantity').textContent = '1';
    $('#editDish').hidden = !dish.custom;
    openLayer($('#dishLayer'), $('#dishDialog'));
    document.dispatchEvent(new CustomEvent('ours:dish-opened', { detail: { id } }));
  }

  function closeDish() {
    closeLayer($('#dishLayer'), $('#dishDialog'));
    activeDishId = null;
  }

  function addToCart(id, quantity = 1) {
    const dish = getAllDishes().find((item) => item.id === id);
    if (!dish) return;
    cart[id] = Number(cart[id] || 0) + quantity;
    saveCart();
    renderCart();
    $('#orderFab').classList.add('is-visible', 'is-popping');
    window.setTimeout(() => $('#orderFab').classList.remove('is-popping'), 420);
    if (document.body.dataset.appRoute !== 'life') showToast(dish.name + ' 已加入点菜单');
  }
  function setActiveCategory(category) {
    activeCategory = category;
    $$('button[data-category]', $('#menuFilters')).forEach((button) => {
      const selected = button.dataset.category === category;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    renderDishes();
  }

  function splitRecipeLines(value) {
    return value.split(/\r?\n|；|;/).map((item) => item.trim()).filter(Boolean);
  }

  function openDishEditor(id = null) {
    const dish = id ? customDishes.find((item) => item.id === id) : null;
    const form = $('#dishEditorForm');
    form.reset();
    editingDishId = dish ? dish.id : null;
    pendingDishImage = dish?.image || '';
    $('#dishEditorTitle').textContent = dish ? '编辑我们的菜谱' : '自定义菜品';
    $('#dishName').value = dish?.name || '';
    $('#dishCategory').value = dish?.category || '主菜';
    $('#dishPrice').value = String(dish?.price ?? 68);
    $('#dishEn').value = dish?.en || '';
    $('#dishTime').value = dish?.time || '';
    $('#dishFlavor').value = dish?.flavor || '';
    $('#dishDesc').value = dish?.desc || '';
    $('#dishEditorIngredients').value = (dish?.ingredients || []).join('\n');
    $('#dishEditorSteps').value = (dish?.steps || []).join('\n');
    $('#dishImagePreview').src = dish?.image || 'assets/dish-custom.svg';
    $('#dishSourceUrl').value = dish?.sourceUrl || '';
    $('#dishSourcePlatform').value = dish?.sourcePlatform || '';
    $('#recipeImportText').value = '';
    $('#recipeImportStatus').textContent = dish?.sourceUrl ? `已保存来源：${dish.sourcePlatform || '外部链接'}` : '等待粘贴内容';
    $('#openRecipeSource').hidden = !dish?.sourceUrl;
    $('#dishImage').value = '';
    const deleteButton = $('#deleteCustomDish');
    deleteButton.hidden = !dish;
    deleteButton.classList.remove('is-confirming');
    deleteButton.textContent = '删除这道菜';
    window.clearTimeout(deleteConfirmTimer);
    openLayer($('#dishEditorLayer'), $('#dishEditor'));
  }

  function closeDishEditor() {
    closeLayer($('#dishEditorLayer'), $('#dishEditor'));
    editingDishId = null;
    pendingDishImage = '';
    window.clearTimeout(deleteConfirmTimer);
  }

  function compressDishImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        reject(new Error('请选择图片文件。'));
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        reject(new Error('照片太大了，请选择 8MB 以内的图片。'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('照片读取失败。'));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error('这张照片暂时无法处理。'));
        image.onload = () => {
          const maxSide = 1100;
          const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          const context = canvas.getContext('2d');
          context.fillStyle = '#11120f';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  function saveDishFromForm(event) {
    event.preventDefault();
    const name = $('#dishName').value.trim();
    const category = $('#dishCategory').value;
    const ingredients = splitRecipeLines($('#dishEditorIngredients').value);
    const steps = splitRecipeLines($('#dishEditorSteps').value);
    if (!name || !ingredients.length || !steps.length) {
      showToast('菜名、食材和做法都要写一点点。');
      return;
    }

    const existing = editingDishId ? customDishes.find((dish) => dish.id === editingDishId) : null;
    const id = existing?.id || `custom-${Date.now()}`;
    const dish = {
      id,
      number: existing?.number || `C${customDishes.length + 1}`,
      category,
      name,
      en: $('#dishEn').value.trim().toUpperCase() || 'OUR CUSTOM RECIPE',
      price: Math.max(0, Number($('#dishPrice').value) || 0),
      image: pendingDishImage || existing?.image || 'assets/dish-custom.svg',
      time: $('#dishTime').value.trim() || '随心',
      serves: '2',
      flavor: $('#dishFlavor').value.trim() || '我们的味道',
      badge: '我们的菜谱',
      desc: $('#dishDesc').value.trim() || '这是我们自己写进菜单里的一道菜。',
      sourceUrl: $('#dishSourceUrl').value.trim(),
      sourcePlatform: $('#dishSourcePlatform').value.trim(),
      ingredients,
      steps,
      custom: true,
    };

    const snapshot = JSON.stringify(customDishes);
    if (existing) {
      const index = customDishes.findIndex((item) => item.id === existing.id);
      customDishes[index] = dish;
    } else {
      customDishes.push(dish);
    }

    if (!saveCustomDishes()) {
      customDishes = JSON.parse(snapshot);
      showToast('保存失败，可能是照片占用的空间太大了。');
      return;
    }

    renderedCustom = null;
    $('#menuSearch').value = '';
    setActiveCategory('全部');
    renderCart();
    closeDishEditor();
    showToast(existing ? '菜谱已经更新。' : '新菜已经写进我们的菜单。');
    window.setTimeout(() => openDish(id), reducedMotion ? 0 : 360);
  }

  function deleteEditingDish() {
    if (!editingDishId) return;
    const id = editingDishId;
    const dishesSnapshot = JSON.stringify(customDishes);
    const cartSnapshot = JSON.stringify(cart);
    customDishes = customDishes.filter((dish) => dish.id !== id);
    delete cart[id];
    if (!saveCustomDishes()) {
      customDishes = JSON.parse(dishesSnapshot);
      cart = JSON.parse(cartSnapshot);
      showToast('删除失败，请稍后再试。');
      return;
    }
    saveCart();
    renderedCustom = null;
    $('#menuSearch').value = '';
    setActiveCategory('全部');
    renderCart();
    closeDishEditor();
    closeDish();
    showToast('这道菜已经从我们的菜单里拿掉了。');
  }

  function bindDishEditor() {
    $('#addCustomDish').addEventListener('click', () => openDishEditor());
    $('#editDish').addEventListener('click', () => {
      const id = activeDishId;
      if (!id) return;
      closeDish();
      window.setTimeout(() => openDishEditor(id), reducedMotion ? 0 : 350);
    });
    $('#closeDishEditor').addEventListener('click', closeDishEditor);
    $('#cancelDishEditor').addEventListener('click', closeDishEditor);
    $('#editorBackdrop').addEventListener('click', closeDishEditor);
    $('#dishEditorForm').addEventListener('submit', saveDishFromForm);

    $('#dishImage').addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const preview = $('#dishImagePreview');
      preview.classList.add('is-loading');
      try {
        pendingDishImage = await compressDishImage(file);
        preview.src = pendingDishImage;
        showToast('照片已经准备好。');
      } catch (error) {
        pendingDishImage = '';
        showToast(error.message || '照片处理失败。');
      } finally {
        preview.classList.remove('is-loading');
      }
    });

    $('#deleteCustomDish').addEventListener('click', (event) => {
      const button = event.currentTarget;
      if (button.classList.contains('is-confirming')) {
        deleteEditingDish();
        return;
      }
      button.classList.add('is-confirming');
      button.textContent = '再点一次确认删除';
      window.clearTimeout(deleteConfirmTimer);
      deleteConfirmTimer = window.setTimeout(() => {
        button.classList.remove('is-confirming');
        button.textContent = '删除这道菜';
      }, 2600);
    });
  }
  function bindMenu() {
    const search = $('#menuSearch');
    search.addEventListener('input', filterDishes);
    search.addEventListener('keydown',event => {
      if (event.key === 'Enter') search.blur();
    });
    $('#resetMenu').addEventListener('click', () => {
      search.value = '';
      setActiveCategory('全部');
      $('#menuFilters').scrollLeft = 0;
    });
    $('#menuFilters').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-category]');
      if (!button) return;
      setActiveCategory(button.dataset.category);
      const strip = $('#menuFilters');
      const bounds = strip.getBoundingClientRect();
      const tab = button.getBoundingClientRect();
      if (tab.left < bounds.left || tab.right > bounds.right) {
        strip.scrollBy({left:tab.left - bounds.left + (tab.width - bounds.width)/2, behavior:reducedMotion?'instant':'smooth'});
      }
      const top = $('.menu-toolbar').getBoundingClientRect().top;
      const start = $('#menu').getBoundingClientRect().top;
      if (start < top-4) $('#menu').scrollIntoView({block:'start',behavior:'instant'});
    });

    $('#dishGrid').addEventListener('click', (event) => {
      const control = event.target.closest('[data-action]');
      const card = event.target.closest('.dish-card');
      if (!control || !card) return;
      const id = card.dataset.dishId;
      switch (control.dataset.action) {
        case 'add': addToCart(id); break;
        case 'minus': updateCartItem(id,'minus'); break;
        case 'crave': window.OURS_FEATURES_API.toggleCraving(id); break;
        default: openDish(id);
      }
    });

    const pickRandomDish = () => {
      const found = menuCards.filter(row => !row.card.hidden);
      if(!found.length) return showToast('没有符合条件的菜，试试放宽筛选。');
      const allDishes = found.map(row => row.dish);
      const dish = allDishes[Math.floor(Math.random() * allDishes.length)];
      openDish(dish.id);
    };
    $('#chefPick').addEventListener('click', pickRandomDish);
    $('#surpriseHero')?.addEventListener('click', pickRandomDish);
    $('#herPick')?.addEventListener('click', pickRandomDish);

    $('#closeDish').addEventListener('click', closeDish);
    $('#dishBackdrop').addEventListener('click', closeDish);
    $('#modalMinus').addEventListener('click', () => {
      modalQuantity = Math.max(1, modalQuantity - 1);
      $('#modalQuantity').textContent = String(modalQuantity);
    });
    $('#modalPlus').addEventListener('click', () => {
      modalQuantity = Math.min(9, modalQuantity + 1);
      $('#modalQuantity').textContent = String(modalQuantity);
    });
    $('#modalAddDish').addEventListener('click', () => {
      if (!activeDishId) return;
      addToCart(activeDishId, modalQuantity);
      closeDish();
      if (document.body.dataset.appRoute==='today') window.OURS_APP_SHELL.navigate('life','menu');
    });
  }
  function renderCart() {
    const entries = Object.entries(cart)
      .map(([id, quantity]) => ({ dish: getAllDishes().find((item) => item.id === id), quantity: Number(quantity) }))
      .filter((entry) => entry.dish && entry.quantity > 0);

    const count = entries.reduce((sum, entry) => sum + entry.quantity, 0);
    const total = entries.reduce((sum, entry) => sum + entry.dish.price * entry.quantity, 0);
    updateQuantities();
    $('#orderFabCount').textContent = String(count);
    document.body.classList.toggle('has-order',count > 0);
    $('#orderFab').classList.toggle('has-items', count > 0);
    $('#orderEmpty').hidden = entries.length > 0;
    const lines = $('#orderLines');
    const focusId = document.activeElement?.closest('[data-cart-id]')?.dataset.cartId;
    const action = document.activeElement?.dataset.cartAction;
    lines.innerHTML = entries.map(({ dish, quantity }) => `
      <div class="order-line" data-cart-id="${escapeHTML(dish.id)}">
        <img src="${escapeHTML(dish.image)}" alt="" />
        <div class="order-line-copy"><strong>${escapeHTML(dish.name)}</strong><small>${escapeHTML(dish.category)}</small></div>
        <div class="line-quantity"><button type="button" data-cart-action="minus" aria-label="减少一份">−</button><span>${quantity}</span><button type="button" data-cart-action="plus" aria-label="增加一份">＋</button></div>
        <button class="line-remove" type="button" data-cart-action="remove" aria-label="移除${escapeHTML(dish.name)}">×</button>
      </div>
    `).join('');
    if (focusId && action) lines.querySelector('[data-cart-id="' + CSS.escape(focusId) + '"] [data-cart-action="' + CSS.escape(action) + '"]')?.focus({preventScroll:true});
    $('#orderTotal').textContent = money(total);
    $('#orderSummary').hidden = entries.length === 0;
    return { entries, count, total };
  }

  function resetOrderView() {
    $('#orderBody').hidden = false;
    $('#orderSummary').hidden = Object.keys(cart).length === 0;
    $('#orderSuccess').hidden = true;
    $('#orderTitle').textContent='这顿吃什么';
  }

  function openOrder() {
    const auth=window.OURS_CLOUD?.getAuth();
    $('#cookChoice').hidden=!auth?.paired;
    for(const o of $('#mealCook').options){
      o.textContent=window.OURS_NAMES.name(o.value)+(o.value===auth?.couple?.role?'（我）':'（对方）');
    }
    $('#submitOrder').textContent=auth?.paired && auth.syncEnabled?'确认并同步':'保存菜单';
    $('#orderFab').setAttribute('aria-expanded', 'true');
    $('#orderDrawer').classList.remove('is-success');
    resetOrderView();
    renderCart();
    openLayer($('#orderLayer'), $('#orderDrawer'));
  }

  function closeOrder() {
    $('#orderFab').setAttribute('aria-expanded', 'false');
    const saved = !$('#orderSuccess').hidden && document.body.dataset.appRoute==='life';
    if (saved) {
      const heading=$('#appViewTitle-life');
      heading.tabIndex=-1;
      layerFocus.set($('#orderLayer'),heading);
    }
    closeLayer($('#orderLayer'), $('#orderDrawer'));
    if (saved) window.scrollTo({top:0,behavior:'instant'});
  }

  function updateCartItem(id, action) {
    if (!cart[id]) return;
    if (action === 'plus') cart[id] += 1;
    if (action === 'minus') cart[id] -= 1;
    if (action === 'remove' || cart[id] <= 0) delete cart[id];
    saveCart();
    renderCart();
  }
  function buildOrderText(items, note, total, number) {
    const lines = items.map(({ dish, quantity }) => `${dish.name} × ${quantity}`).join('\n');
    return `OURS · 点菜单\n订单 ${number}\n\n${lines}\n\n${note ? `备注：${note}\n` : ''}一起吃饭吧。`;
  }

  function submitOrder() {
    const { entries, total } = renderCart();
    if (!entries.length) return;
    const previous = window.OURS_STORE.getJSON(LAST_ORDER_KEY, null);
    if (previous?.stage && previous.stage !== 'ready' && !confirm('上次点单还没完成，确认用这份新菜单替换吗？')) return;
    const note = $('#orderNote').value.trim();
    const mealTime = $('#mealTime').value;
    const number = `NO. ${String(Date.now()).slice(-4)}`;
    const order = {
      number, note, mealTime, cook:$('#cookChoice').hidden?'owner':$('#mealCook').value, requestedBy:window.OURS_CLOUD?.getAuth()?.couple?.role || 'local', stage:'sent', total, items: entries.map(({ dish, quantity }) => ({ id: dish.id, name: dish.name, quantity, price: dish.price })),
      createdAt: new Date().toISOString(),
    };
    try { window.OURS_DEVICE.setItem(LAST_ORDER_KEY, JSON.stringify(order)); }
    catch { showToast('点菜单没有保存，请检查设备存储空间。'); return; }
    cart = {};
    saveCart();
    renderCart();
    $('#mealTime').value = '';
    $('#mealCook').value='owner';
    $('#orderNote').value = '';
    document.dispatchEvent(new CustomEvent('ours:data-changed', { detail: { source: 'order' } }));
    $('#orderNumber').textContent = number;
    $('#orderSuccessCopy').textContent = buildOrderText(entries, note, total, number + (mealTime ? '\n用餐时间 ' + mealTime : ''));
    $('#orderBody').hidden = true;
    $('#orderSummary').hidden = true;
    $('#orderSuccess').hidden = false;
    $('#orderTitle').textContent='这顿饭的菜单';
    $('#orderDrawer').scrollTop = 0;
    $('#viewSavedMeal').focus({preventScroll:true});
    $('#orderDrawer').classList.add('is-success');
    burstConfetti(window.innerWidth - 90, window.innerHeight - 100);
  }

  function repeatOrder(order) {
    const available = new Set(getAllDishes().map(dish=>dish.id));
    const items = order.items.filter(item => available.has(item.id));
    if (!items.length) return showToast('这些菜已不在菜单里了。');
    if (getCartCount() && !confirm('把上次的菜也加到当前点菜单里？')) return;
    for (const item of items) cart[item.id] = (Number(cart[item.id]) || 0) + (Number(item.quantity) || 1);
    saveCart();
    if (!$('#orderNote').value) $('#orderNote').value = order.note || '';
    openOrder();
    if (items.length < order.items.length) showToast('只加入了目前菜单里还有的菜。');
  }

  async function copyOrder() {
    const text = $('#orderSuccessCopy').textContent;
    try {
      await navigator.clipboard.writeText(text);
      showToast('点菜单已复制，可以分享了。');
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      showToast('点菜单已复制。');
    }
  }

  function bindOrder() {
    document.addEventListener('ours:route-changed',()=>{
      if(!$('#orderLayer').hidden) closeOrder();
    });
    $('#orderFab').addEventListener('click', openOrder);
    $('#closeOrder').addEventListener('click', closeOrder);
    $('#orderBackdrop').addEventListener('click', closeOrder);
    $('#emptyOrderBack').addEventListener('click', () => {
      closeOrder();
      $('#menu').scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
    });
    $('#orderLines').addEventListener('click', (event) => {
      const button = event.target.closest('[data-cart-action]');
      const line = event.target.closest('.order-line');
      if (!button || !line) return;
      updateCartItem(line.dataset.cartId, button.dataset.cartAction);
    });
    $('#submitOrder').addEventListener('click', submitOrder);
    $('#viewSavedMeal').addEventListener('click',closeOrder);
    $('#copyOrder').addEventListener('click', copyOrder);
    $('#newOrder').addEventListener('click', () => {
      $('#orderDrawer').classList.remove('is-success');
      $('#orderNote').value = '';
      resetOrderView();
      renderCart();
      closeOrder();
      window.setTimeout(() => $('#menu').scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' }), 180);
    });
  }
  function burstConfetti(x, y) {
    if (reducedMotion) return;
    const layer = document.createElement('div');
    layer.className = 'confetti-layer';
    const colors = ['#d9b36f', '#efe2c7', '#8b322c', '#7088a4'];
    for (let index = 0; index < 26; index += 1) {
      const piece = document.createElement('i');
      piece.style.setProperty('--x', `${x}px`);
      piece.style.setProperty('--y', `${y}px`);
      piece.style.setProperty('--dx', `${(Math.random() - 0.5) * 320}px`);
      piece.style.setProperty('--dy', `${-60 - Math.random() * 220}px`);
      piece.style.setProperty('--r', `${Math.random() * 540}deg`);
      piece.style.background = colors[index % colors.length];
      layer.appendChild(piece);
    }
    document.body.appendChild(layer);
    window.setTimeout(() => layer.remove(), 1800);
  }

  const HEART_KEY = 'ours-supper-heart-v2';

  function bindHeart() {
    const button = $('#heartButton');
    const count = $('#heartCount');
    const hearts=window.OURS_HEARTS;
    const read=()=>window.OURS_STORE.getJSON(HEART_KEY,0);
    function render(){
      count.textContent=String(hearts.total(read()));
    }
    render();
    document.addEventListener('ours:data-changed',render);
    window.addEventListener('storage',event=>{if(event.key===window.OURS_DEVICE.keyFor(HEART_KEY))render()});
    button.addEventListener('click', (event) => {
      try{
        if(!window.OURS_STORE.setJSON(HEART_KEY,hearts.add(read())))throw Error();
      }catch{return showToast('爱心未保存，请检查本机存储。')}
      document.dispatchEvent(new CustomEvent('ours:data-changed',{detail:{source:'heart'}}));
      button.classList.remove('is-pulsing');
      void button.offsetWidth;
      button.classList.add('is-pulsing');
      if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
        const heart=document.createElement('span');
        heart.className='sent-heart';
        heart.textContent='♥';
        heart.setAttribute('aria-hidden','true');
        button.append(heart);
        setTimeout(()=>heart.remove(),900);
      }
    });
  }
  function openInstallSheet() {
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    $('#installCopy').textContent = isIOS
      ? '在 Safari 底部点“分享”，再选择“添加到主屏幕”。以后从桌面就能直接回到我们的小家。'
      : '在浏览器菜单中选择“安装应用”或“添加到主屏幕”。安装后支持离线打开。';
    openLayer($('#installLayer'), $('.install-sheet'));
  }

  function bindInstall() {
    const handleInstall = async () => {
      if (!deferredInstallPrompt) {
        openInstallSheet();
        return;
      }
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      $('#installLayer').hidden = true;
    };

    $('#installApp').addEventListener('click', handleInstall);
    $('#installAppFooter').addEventListener('click', handleInstall);
    $('#installNow').addEventListener('click', async () => {
      if (!deferredInstallPrompt) {
        openInstallSheet();
        return;
      }
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      closeLayer($('#installLayer'), $('.install-sheet'));
    });
    $('#closeInstall').addEventListener('click', () => closeLayer($('#installLayer'), $('.install-sheet')));
    $('#installBackdrop').addEventListener('click', () => closeLayer($('#installLayer'), $('.install-sheet')));

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      $('#installApp').classList.add('is-ready');
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      showToast('OURS 已经放进手机了。');
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
    if (!secure) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(new URL('service-worker.js', document.baseURI)).catch(() => {});
    });
  }
  function bindKeyboard() {
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (!$('#dishEditorLayer').hidden) closeDishEditor();
      else if (!$('#dishLayer').hidden) closeDish();
      else if (!$('#orderLayer').hidden) closeOrder();
      else if (!$('#installLayer').hidden) closeLayer($('#installLayer'), $('.install-sheet'));
      else if (document.body.classList.contains('menu-open')) $('#menuToggle').click();
    });
  }

  function init() {
    document.title = `OURS — ${config.myName || '我'} × ${config.herName || '对方'}`;
    updateDates();
    updateClock();
    const renderRouteData = (route) => {
      if (route === 'life') { renderDishes(); renderCart(); }
    };
    renderRouteData(window.OURS_APP_SHELL?.currentRoute?.() || 'today');
    document.addEventListener('ours:route-changed', (event) => renderRouteData(event.detail?.route));
    document.addEventListener('ours:data-changed', event => {
      if (event.detail?.source !== 'cloud') return;
      const saved = loadCustomDishes();
      if (saved.length || customDishes.length) customDishes = saved;
      cart = loadCart();
      if (window.OURS_APP_SHELL?.currentRoute() === 'life') renderRouteData('life');
    });
    bindNavigation();
    bindMenu();
    bindDishEditor();
    bindOrder();
    bindHeart();
    bindInstall();
    bindKeyboard();
    // The route shell already reveals the active view. No global per-frame pointer work.
    document.querySelectorAll('.reveal,[data-reveal]').forEach(el=>el.classList.add('is-visible'));
    registerServiceWorker();
    $('#soundToggle').addEventListener('click', toggleSound);
    window.setInterval(updateDates, 60000);
    window.setInterval(updateClock, 30000);
    window.OURS_APP = {
      getAllDishes, prepTime, repeatOrder, filterDishes, updateDates,
      getCart: () => ({ ...cart }),
      showToast,
      renderDishes,
      openDish,
      saveCart,
    };
    document.dispatchEvent(new CustomEvent('ours:ready'));
    window.addEventListener('load', () => document.body.classList.add('is-loaded'));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
