/* common.js — утилиты, общие для всех листов персонажей.
   Подключается ПОСЛЕ character.js (нужен CHARACTER.id) и ДО скриптов страницы. */

/* ------------------------------------------------------------------ *
 * Хранилище.
 * Все ключи получают префикс персонажа: localStorage привязан к origin,
 * а не к пути, поэтому без префикса два листа на одном домене затирали
 * бы друг другу хиты, ячейки и книгу заклинаний.
 * ------------------------------------------------------------------ */
const Store = {
  _full(key) {
    return `${CHARACTER.id}:${key}`;
  },

  get(key, fallback) {
    let raw = null;
    try {
      raw = localStorage.getItem(this._full(key));
    } catch (e) {
      console.warn('localStorage недоступен, данные не сохранятся:', e);
      return fallback;
    }
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw);
    } catch (e) {
      console.warn(`Повреждённые данные в "${key}", взяты значения по умолчанию:`, e);
      return fallback;
    }
  },

  set(key, value) {
    try {
      localStorage.setItem(this._full(key), JSON.stringify(value));
      return true;
    } catch (e) {
      console.warn(`Не удалось сохранить "${key}":`, e);
      return false;
    }
  },

  /* Число из хранилища; мусор вместо числа — значение по умолчанию. */
  number(key, fallback) {
    const value = Number(this.get(key, fallback));
    return Number.isFinite(value) ? value : fallback;
  },

  remove(key) {
    try { localStorage.removeItem(this._full(key)); } catch (e) { /* игнорируем */ }
  },

  /* Сырой доступ — только для экспорта/импорта, где нужен текст как есть. */
  raw(key) {
    try { return localStorage.getItem(this._full(key)); } catch (e) { return null; }
  },

  setRaw(key, value) {
    localStorage.setItem(this._full(key), value);
  }
};

/* ------------------------------------------------------------------ *
 * Уровень персонажа и ячейки заклинаний.
 *
 * В character.js записаны только уровень по умолчанию (level) и тип
 * заклинателя (caster). Игрок меняет уровень кнопкой в шапке, значение
 * живёт в хранилище, а ячейки и предельный круг книги считаются отсюда
 * по таблице 2024 года — руками их больше не правят.
 *
 *   caster: 'full' — бард, друид, жрец, чародей, волшебник;
 *   caster: 'half' — артефактор: таблица полного заклинателя на половине
 *                    уровня с округлением вверх (у него ячейки с 1 уровня).
 *
 * Скрипт выполняется в каждой странице сразу после character.js, поэтому
 * CHARACTER.slots и CHARACTER.maxSpellLevel везде уже готовые.
 * ------------------------------------------------------------------ */
const Level = (() => {
  const KEY = 'char_level';
  const MIN = 1;
  const MAX = 20;

  // Ячейки полного заклинателя: строка — уровень, столбцы — круги 1…9.
  const FULL_CASTER = [
    null,
    [2],
    [3],
    [4, 2],
    [4, 3],
    [4, 3, 2],
    [4, 3, 3],
    [4, 3, 3, 1],
    [4, 3, 3, 2],
    [4, 3, 3, 3, 1],
    [4, 3, 3, 3, 2],
    [4, 3, 3, 3, 2, 1],
    [4, 3, 3, 3, 2, 1],
    [4, 3, 3, 3, 2, 1, 1],
    [4, 3, 3, 3, 2, 1, 1],
    [4, 3, 3, 3, 2, 1, 1, 1],
    [4, 3, 3, 3, 2, 1, 1, 1],
    [4, 3, 3, 3, 2, 1, 1, 1, 1],
    [4, 3, 3, 3, 3, 1, 1, 1, 1],
    [4, 3, 3, 3, 3, 2, 1, 1, 1],
    [4, 3, 3, 3, 3, 2, 2, 1, 1],
  ];

  function clamp(value) {
    const n = Math.round(Number(value));
    return Number.isFinite(n) ? Math.min(MAX, Math.max(MIN, n)) : null;
  }

  function slotsFor(caster, level) {
    const row = caster === 'half' ? Math.ceil(level / 2) : level;
    const slots = {};
    (FULL_CASTER[row] || []).forEach((max, i) => {
      slots[i + 1] = { name: `${i + 1} круг`, max };
    });
    return slots;
  }

  const fallback = clamp(CHARACTER.level) || MIN;
  const current = clamp(Store.get(KEY, fallback)) || fallback;

  if (CHARACTER.caster) {
    CHARACTER.slots = slotsFor(CHARACTER.caster, current);
    CHARACTER.maxSpellLevel = Object.keys(CHARACTER.slots).length;
  }

  return {
    MIN,
    MAX,
    clamp,
    get: () => current,
    /* Новое значение увидят страницы, загруженные после записи: оболочка
       сама перезагружает открытые вкладки. */
    set: value => Store.set(KEY, clamp(value)),
  };
})();

/* Ключи, из которых состоит сохранение. Общие для всех листов плюс те,
   что персонаж объявил сам в character.js. */
const SAVE_KEYS = [
  'char_level',
  'my_hp',
  'my_max_hp',
  'my_temp_hp',
  'money',
  'active_tab',
  'spellbook_data'
].concat(CHARACTER.extraSaveKeys || []);

/* ------------------------------------------------------------------ *
 * Разовый перенос данных из версии без префиксов.
 *
 * Тонкость: оба листа раньше писали в ОДНИ И ТЕ ЖЕ ключи (my_hp,
 * spellbook_data и т.д.), а localStorage привязан к origin, а не к пути.
 * На timoshenkost.github.io под этими ключами лежат данные Ониксы — и если
 * дать мигрировать всем подряд, Стиви утащит себе чужие хиты и книгу.
 *
 * Поэтому каждый персонаж объявляет в character.js, НА КАКОМ origin лежит
 * именно его старое сохранение (legacyOrigin). Перенос срабатывает только
 * там; в остальных местах лист стартует чистым, а данные переносятся
 * кнопкой 💾 — это надёжнее и не зависит от угадывания.
 * ------------------------------------------------------------------ */
function migrateLegacyKeys() {
  const FLAG = 'legacy_migrated';
  if (Store.get(FLAG, false)) return;

  // location.host для file:// — пустая строка, это и есть «локально с диска».
  if (CHARACTER.legacyOrigin === undefined) return;
  if (CHARACTER.legacyOrigin !== location.host) return;

  let moved = 0;
  try {
    SAVE_KEYS.forEach(key => {
      const legacy = localStorage.getItem(key);
      if (legacy === null) return;
      if (localStorage.getItem(Store._full(key)) !== null) return;
      Store.setRaw(key, legacy);
      moved++;
    });
  } catch (e) {
    console.warn('Перенос старых данных не удался:', e);
  }

  Store.set(FLAG, true);
  return moved;
}

/* ------------------------------------------------------------------ *
 * Экранирование: данные попадают в HTML через innerHTML, поэтому любой
 * апостроф или угловая скобка в названии не должны ломать разметку.
 * ------------------------------------------------------------------ */
function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

/* ------------------------------------------------------------------ *
 * Уведомления
 * ------------------------------------------------------------------ */
function showNotice(message) {
  let container = document.getElementById('notification-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'notification-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3100);
}

/* ------------------------------------------------------------------ *
 * Модальные окна вместо системных confirm()/prompt().
 * ------------------------------------------------------------------ */
const Modal = {
  _overlay: null,

  _ensure() {
    if (this._overlay) return this._overlay;

    const overlay = document.createElement('div');
    overlay.id = 'modal-overlay';
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true">
        <div class="modal-title"></div>
        <div class="modal-text"></div>
        <div class="modal-field"></div>
        <div class="modal-buttons"></div>
      </div>
    `;
    document.body.appendChild(overlay);

    overlay.addEventListener('click', e => {
      if (e.target === overlay) this.close();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && overlay.classList.contains('is-open')) this.close();
    });

    this._overlay = overlay;
    return overlay;
  },

  /* actions — список кнопок действия [{label, className, onClick(value)}].
     Если не задан, рисуется одна кнопка confirmText с onConfirm. */
  _open({ title, text = '', field = null, confirmText = 'Да', cancelText = 'Отмена', onConfirm, actions = null }) {
    const overlay = this._ensure();
    overlay.querySelector('.modal-title').textContent = title;
    overlay.querySelector('.modal-text').textContent = text;

    const fieldSlot = overlay.querySelector('.modal-field');
    fieldSlot.innerHTML = '';
    if (field) fieldSlot.appendChild(field);

    const buttons = overlay.querySelector('.modal-buttons');
    buttons.innerHTML = '';

    const list = actions || [{ label: confirmText, className: 'btn-confirm', onClick: onConfirm }];
    list.forEach(action => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'modal-btn ' + (action.className || 'btn-confirm');
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        const value = field ? field.value : undefined;
        this.close();
        if (action.onClick) action.onClick(value);
      });
      buttons.appendChild(btn);
    });

    if (cancelText !== null) {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'modal-btn btn-cancel';
      cancel.textContent = cancelText;
      cancel.addEventListener('click', () => this.close());
      buttons.appendChild(cancel);
    }

    overlay.classList.add('is-open');

    if (field) {
      field.focus();
      if (field.select) field.select();
    } else if (buttons.firstElementChild) {
      buttons.firstElementChild.focus();
    }
  },

  confirm(options) { this._open(options); },

  /* Enter срабатывает как первая кнопка действия. */
  prompt({ title, text = '', value = '', inputType = 'number', confirmText = 'Сохранить', onConfirm, actions = null }) {
    const input = document.createElement('input');
    input.type = inputType;
    input.className = 'modal-input';
    input.inputMode = inputType === 'number' ? 'numeric' : 'text';
    input.value = value;
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const first = this._overlay.querySelector('.modal-buttons .modal-btn');
      if (first) first.click();
    });
    this._open({ title, text, field: input, confirmText, onConfirm, actions });
  },

  close() {
    if (!this._overlay) return;
    this._overlay.classList.remove('is-open');
  }
};

/* ------------------------------------------------------------------ *
 * Перерисовка с сохранением состояния: какие карточки были раскрыты
 * (по data-key), где был скролл и что было в фокусе.
 * ------------------------------------------------------------------ */
function rerender(container, renderFn) {
  const roots = (Array.isArray(container) ? container : [container]).filter(Boolean);

  const openKeys = new Set();
  roots.forEach(root => {
    root.querySelectorAll('details[data-key]').forEach(d => {
      if (d.open) openKeys.add(d.dataset.key);
    });
  });

  const scrollTop = document.documentElement.scrollTop || document.body.scrollTop;
  const active = document.activeElement;
  const activeId = active && active.id ? active.id : null;

  renderFn();

  roots.forEach(root => {
    root.querySelectorAll('details[data-key]').forEach(d => {
      if (openKeys.has(d.dataset.key)) d.open = true;
    });
  });

  if (activeId) {
    const restored = document.getElementById(activeId);
    if (restored && restored.focus) restored.focus({ preventScroll: true });
  }
  window.scrollTo(0, scrollTop);
}

/* ------------------------------------------------------------------ *
 * Поиск. Фильтрует details[data-search] и прячет опустевшие секции.
 * Возвращает функцию, которую надо звать после каждой перерисовки.
 * ------------------------------------------------------------------ */
function initSearch(input, root) {
  const apply = () => {
    const query = input.value.trim().toLowerCase();
    let visible = 0;

    root.querySelectorAll('details[data-search]').forEach(card => {
      const match = query === '' || card.dataset.search.includes(query);
      card.hidden = !match;
      if (match) visible++;
    });

    root.querySelectorAll('.group').forEach(group => {
      group.hidden = !group.querySelector('details:not([hidden])');
    });

    const empty = root.querySelector('.search-empty');
    if (empty) empty.hidden = visible > 0;
  };

  input.addEventListener('input', apply);
  return apply;
}

/* ------------------------------------------------------------------ *
 * Группировка по тегам: один предмет может попасть в несколько разделов,
 * но храниться в файле данных ровно один раз.
 * ------------------------------------------------------------------ */
function groupByTags(items, categoryOrder) {
  const groups = new Map((categoryOrder || []).map(name => [name, []]));
  items.forEach(item => {
    (item.tags || []).forEach(tag => {
      if (!groups.has(tag)) groups.set(tag, []);
      groups.get(tag).push(item);
    });
  });
  return [...groups.entries()].filter(([, list]) => list.length > 0);
}

/* Разбивка уже отсортированного списка на группы подряд идущих элементов
   с одинаковым ключом: заклинания по кругам, реплики по уровню схемы. */
function groupRuns(sorted, keyFn) {
  const groups = [];
  sorted.forEach(item => {
    const key = keyFn(item);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, items: [item] });
  });
  return groups;
}

/* ------------------------------------------------------------------ *
 * Ресурсы «N применений до отдыха».
 * Одна реализация на ячейки заклинаний, слоты обликов, дневные изделия
 * и классовые способности — раньше это был четыре раза переписанный код.
 *
 * Максимум ВСЕГДА берётся из описания (defs), из сохранения читается
 * только остаток: правка character.js видна сразу, без чистки браузера.
 * Если максимум вырос (новый уровень), прибавка сразу доступна — как
 * свежая ячейка, а не как потраченная.
 * ------------------------------------------------------------------ */
const Resources = {
  merge(defs, saved) {
    const merged = {};
    Object.keys(defs).forEach(key => {
      const max = Number(defs[key].max) || 0;
      const stored = saved && saved[key];
      let current = stored && Number.isFinite(Number(stored.current)) ? Number(stored.current) : max;
      const oldMax = stored ? Number(stored.max) : NaN;
      if (Number.isFinite(oldMax) && max > oldMax) current += max - oldMax;
      merged[key] = { max, current: Math.max(0, Math.min(current, max)) };
    });
    return merged;
  },

  restoreAll(state, defs) {
    Object.keys(state).forEach(key => {
      if (!defs[key]) return;
      state[key].max = Number(defs[key].max) || 0;
      state[key].current = state[key].max;
    });
  },

  /* Возвращает true, если значение действительно изменилось. */
  change(state, key, delta) {
    const item = state[key];
    if (!item) return false;
    const next = Math.min(Math.max(0, item.current + delta), item.max);
    if (next === item.current) return false;
    item.current = next;
    return true;
  },

  rowHTML(state, defs, attr) {
    return Object.keys(state).map(key => {
      const item = state[key];
      const def = defs[key];
      const label = def.short || def.name || key;
      return `
        <div class="resource-item ${item.current === 0 ? 'is-empty' : ''}" title="${esc(def.name || label)}">
          <span class="resource-name">${esc(label)}</span>
          <div class="resource-controls">
            <button class="btn-base resource-btn" type="button"
                    ${attr}="${esc(key)}" data-delta="-1"
                    aria-label="Потратить: ${esc(def.name || label)}">−</button>
            <span class="resource-count">${item.current}/${item.max}</span>
            <button class="btn-base resource-btn" type="button"
                    ${attr}="${esc(key)}" data-delta="1"
                    aria-label="Вернуть: ${esc(def.name || label)}">+</button>
          </div>
        </div>
      `;
    }).join('');
  }
};

/* ------------------------------------------------------------------ *
 * Хиты. Правила одни и для персонажа в шапке, и для гомункула Стиви,
 * поэтому считаются они здесь, а хранит значения каждый сам.
 * ------------------------------------------------------------------ */
/* Число из окна ввода: знак не важен, кнопка сама говорит, урон это или
   лечение, прибавить или потратить. 0 — ничего не делать. */
function positiveAmount(raw) {
  const amount = Math.abs(parseInt(raw, 10));
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

const HitPoints = {
  color(current, max) {
    const share = max > 0 ? current / max : 0;
    if (share >= 1) return 'var(--hp-green)';
    if (share > 0.5) return 'var(--text)';
    if (share > 0.25) return 'var(--gold)';
    return 'var(--hp-red)';
  },

  label(current, temp, max) {
    return temp > 0 ? `${current} (+${temp}) / ${max}` : `${current} / ${max}`;
  },

  /* Урон сначала съедает временные хиты. */
  damage(current, temp, amount) {
    const absorbed = Math.min(temp, amount);
    return { current: Math.max(0, current - (amount - absorbed)), temp: temp - absorbed };
  },

  /* Временные хиты не складываются: остаётся тот запас, что больше.
     Возвращает null, если прежний запас оставлен как есть. */
  higherTemp(temp, offered) {
    if (offered > temp) return offered;
    // С виду ничего не произошло, хотя кнопку нажали, — поясняем.
    if (offered > 0) showNotice(`Прежний запас больше — оставлено ${temp}`);
    return null;
  },

  /* Одно окно на урон, лечение и временные хиты. Колбэки получают уже
     разобранное ненулевое число. */
  promptChange({ text, onDamage, onHeal, onTemp }) {
    const act = fn => v => { const n = positiveAmount(v); if (n) fn(n); };
    Modal.prompt({
      title: 'Урон или лечение',
      text,
      value: '',
      actions: [
        { label: 'Урон', className: 'btn-confirm', onClick: act(onDamage) },
        { label: 'Лечение', className: 'btn-cancel', onClick: act(onHeal) },
        { label: 'Временные', className: 'btn-cancel', onClick: act(onTemp) }
      ]
    });
  },

  promptTemp(temp, onSet) {
    Modal.prompt({
      title: 'Временные хиты',
      text: 'Точное значение запаса. 0 — снять.',
      value: temp,
      onConfirm: value => onSet(Math.max(0, parseInt(value, 10) || 0))
    });
  }
};

/* ------------------------------------------------------------------ *
 * Длительный отдых.
 *
 * Оболочка подставляет iframe вкладки только при первом её открытии,
 * поэтому команда отдыха доходит не до всех: закрытая вкладка её просто
 * не слышит, и заряды остаются потраченными. Чтобы отдых не терялся,
 * оболочка ставит метку времени, а страница при загрузке сверяет её со
 * своей и добирает пропущенное.
 * ------------------------------------------------------------------ */
const LongRest = {
  STAMP_KEY: 'long_rest_stamp',

  _seenKey(page) { return `long_rest_seen_${page}`; },

  _stamp() { return Number(Store.get(this.STAMP_KEY, 0)) || 0; },

  /* Отдых случился. Метку двигаем ДО рассылки команды, чтобы открытые
     вкладки записали себе уже новое значение. */
  mark() { Store.set(this.STAMP_KEY, Date.now()); },

  // Страница отработала отдых — запоминаем, на какой метке это было.
  seen(page) { Store.set(this._seenKey(page), this._stamp()); },

  /* Вызывается при загрузке страницы: если отдых был, пока вкладка
     стояла закрытой, восстановление отрабатывает сейчас. */
  catchUp(page, applyFn) {
    const missed = this._stamp() > (Number(Store.get(this._seenKey(page), 0)) || 0);
    if (missed) applyFn();
    this.seen(page);
    return missed;
  },

  /* Всё, что нужно странице с ресурсами до отдыха: слушать команду от
     оболочки и добрать отдых, пропущенный, пока вкладка была закрыта. */
  listen(page, applyFn) {
    window.addEventListener('message', e => {
      if (!e.data || e.data.type !== 'long-rest-apply') return;
      applyFn();
      this.seen(page);
    });
    this.catchUp(page, applyFn);
  },

  /* Кнопка отдыха только сообщает оболочке — та вернёт хиты и разошлёт
     команду всем вкладкам, включая эту. Вне iframe оболочки нет, поэтому
     отрабатываем сами. */
  request(page, applyFn) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'long-rest' }, '*');
    } else {
      this.mark();
      applyFn();
      this.seen(page);
    }
  }
};

/* ------------------------------------------------------------------ *
 * Экспорт / импорт персонажа.
 * ------------------------------------------------------------------ */
const Backup = {
  collect() {
    const payload = {
      _format: 'character-save',
      _version: 2,
      character: CHARACTER.id,
      saved: new Date().toISOString(),
      data: {}
    };
    SAVE_KEYS.forEach(key => {
      const raw = Store.raw(key);
      if (raw !== null) payload.data[key] = raw;
    });
    return JSON.stringify(payload, null, 2);
  },

  download(json) {
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${CHARACTER.id}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch (e) {
      console.warn('Скачивание недоступно:', e);
      return false;
    }
  },

  restore(json) {
    let parsed;
    try {
      parsed = JSON.parse(json);
    } catch (e) {
      return { ok: false, error: 'Это не похоже на JSON.' };
    }

    const payload = parsed && parsed.data;
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'В файле нет сохранения.' };
    }
    if (parsed.character && parsed.character !== CHARACTER.id) {
      return { ok: false, error: `Это сохранение другого персонажа (${parsed.character}).` };
    }

    let restored = 0;
    try {
      SAVE_KEYS.forEach(key => {
        if (typeof payload[key] === 'string') {
          Store.setRaw(key, payload[key]);
          restored++;
        }
      });
    } catch (e) {
      return { ok: false, error: 'Браузер не дал записать данные.' };
    }

    if (restored === 0) return { ok: false, error: 'Не нашлось ни одного знакомого раздела.' };
    return { ok: true, restored };
  }
};
