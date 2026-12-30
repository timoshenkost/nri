/* shell.js — оболочка листа: навигация по вкладкам, хиты, экспорт.
   Вкладки берутся ИСКЛЮЧИТЕЛЬНО из CHARACTER.tabs, поэтому страницы одного
   персонажа не могут появиться у другого: ни кнопки, ни iframe, ни загрузки
   файла. Подключается после character.js и common.js. */

(function buildShell() {
  const DEFAULT_HP = Number(CHARACTER.maxHP) || 1;

  /* --- Разметка --------------------------------------------------- */

  const nav = document.createElement('nav');
  nav.innerHTML = `
    ${CHARACTER.tabs.map(tab => `
      <button class="tab-btn" type="button" data-tab="${esc(tab.id)}"
              title="${esc(tab.title)}" aria-label="${esc(tab.title)}">
        ${esc(tab.icon)}${tab.label ? ` <span class="tab-label">${esc(tab.label)}</span>` : ''}
      </button>
    `).join('')}

    <button class="level-btn" id="level-btn" type="button"
            title="Уровень персонажа — нажмите, чтобы изменить"
            aria-label="Уровень персонажа"></button>

    <div class="hp-container">
      <button class="hp-temp" id="hp-temp" type="button" hidden
              title="Временные хиты — тратятся первыми"
              aria-label="Временные хиты">0</button>
      <div class="hp-display-wrapper">
        <button id="hp-current" type="button" title="Ввести урон или лечение числом"
                aria-label="Ввести урон или лечение числом">0</button>
        <span class="hp-divider">/</span>
        <button id="hp-max" type="button" title="Изменить максимум ОЗ"
                aria-label="Изменить максимум хитов">0</button>
      </div>
      <button class="hp-btn heal-btn" id="hp-full" type="button"
              title="Восстановить всё" aria-label="Восстановить все хиты">❤</button>
    </div>

    <button class="data-btn" id="backup-btn" type="button"
            title="Сохранение персонажа" aria-label="Экспорт и импорт данных">💾</button>
  `;

  const purseBar = document.createElement('div');
  purseBar.className = 'purse-bar';
  purseBar.innerHTML = `
    <button id="purse-btn" type="button" title="Открыть кошелёк"
            aria-label="Открыть кошелёк" aria-haspopup="dialog">💰</button>
  `;

  const content = document.createElement('div');
  content.className = 'content-container';
  content.innerHTML = CHARACTER.tabs.map(tab => `
    <iframe id="${esc(tab.id)}" data-src="${esc(tab.file)}" title="${esc(tab.title)}"></iframe>
  `).join('');

  const backup = document.createElement('div');
  backup.id = 'backup-overlay';
  backup.className = 'modal-overlay';
  backup.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="Сохранение персонажа">
      <div class="modal-title">Сохранение · ${esc(CHARACTER.name)}</div>
      <div class="modal-text">Скачайте файл или скопируйте текст — так данные переживут чистку браузера.</div>
      <textarea id="backup-text" class="modal-input" spellcheck="false" aria-label="Данные сохранения"></textarea>
      <div class="modal-buttons">
        <button class="modal-btn btn-confirm" id="backup-download" type="button">Скачать</button>
        <label class="file-label" for="backup-file">Открыть файл…</label>
        <input type="file" id="backup-file" accept=".json,application/json" hidden>
      </div>
      <div class="modal-buttons">
        <button class="modal-btn btn-cancel" id="backup-restore" type="button">Загрузить из поля</button>
        <button class="modal-btn btn-cancel" id="backup-close" type="button">Закрыть</button>
      </div>
    </div>
  `;

  const purse = document.createElement('div');
  purse.id = 'purse-overlay';
  purse.className = 'modal-overlay';
  purse.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="Кошелёк">
      <div class="modal-title">Кошелёк · ${esc(CHARACTER.name)}</div>
      <div class="modal-text" id="purse-total"></div>
      <div class="coin-list" id="coin-list"></div>
      <div class="modal-buttons">
        <button class="modal-btn btn-cancel" id="purse-close" type="button">Закрыть</button>
      </div>
    </div>
  `;

  document.body.append(nav, purseBar, content, backup, purse);

  /* --- Общие окна --------------------------------------------------
     Кошелёк и сохранение закрываются одинаково: крестиком, кликом мимо
     карточки и Escape. Если поверх стоит окно ввода, Escape достаётся
     ему, а не тому, что под ним. */

  function bindOverlay(overlay, closeBtnId) {
    const close = () => overlay.classList.remove('is-open');
    document.getElementById(closeBtnId).addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !overlay.classList.contains('is-open')) return;
      const input = document.getElementById('modal-overlay');
      if (input && input.classList.contains('is-open')) return;
      close();
    });
    return close;
  }

  /* --- Хиты --------------------------------------------------------
     Перенос старых данных идёт первым: хиты должны читаться уже после
     него, иначе на первом запуске показались бы значения по умолчанию. */

  const moved = migrateLegacyKeys();
  if (moved) {
    // Перенос мог подхватить данные другого листа, если раньше оба жили на
    // одном origin с общими ключами — просим проверить.
    setTimeout(() => showNotice('Перенесены данные старой версии — проверьте хиты'), 400);
  }

  let maxHP = Math.max(1, Store.number('my_max_hp', DEFAULT_HP));
  let currentHP = Math.max(0, Math.min(Store.number('my_hp', maxHP), maxHP));
  /* Временные хиты — отдельный запас: не ограничен максимумом, тратится
     первым, не восстанавливается лечением и пропадает после отдыха. */
  let tempHP = Math.max(0, Store.number('my_temp_hp', 0));

  const hpCurrentEl = document.getElementById('hp-current');
  const hpMaxEl = document.getElementById('hp-max');
  const hpTempEl = document.getElementById('hp-temp');

  function updateHPUI() {
    hpCurrentEl.textContent = currentHP;
    hpMaxEl.textContent = maxHP;
    hpTempEl.textContent = tempHP;
    hpTempEl.hidden = tempHP === 0;
    hpCurrentEl.style.color = HitPoints.color(currentHP, maxHP);
  }

  function commitHP() {
    Store.set('my_hp', currentHP);
    Store.set('my_max_hp', maxHP);
    Store.set('my_temp_hp', tempHP);
    updateHPUI();
    hpCurrentEl.style.transform = 'scale(1.3)';
    setTimeout(() => { hpCurrentEl.style.transform = 'scale(1)'; }, 100);
  }

  /* Уведомлений нет: результат виден в самой шапке. */
  function applyDamage(amount) {
    ({ current: currentHP, temp: tempHP } = HitPoints.damage(currentHP, tempHP, amount));
    commitHP();
  }

  /* Лечение временные хиты не восстанавливает — так по правилам. */
  function applyHeal(amount) {
    currentHP = Math.min(currentHP + amount, maxHP);
    commitHP();
  }

  function setTempHP(value) {
    tempHP = value;
    commitHP();
  }

  function restoreHP() {
    currentHP = maxHP;
    commitHP();
  }

  /* Отдых, в отличие от кнопки «восстановить всё», сбрасывает и запас. */
  function longRestHP() {
    currentHP = maxHP;
    tempHP = 0;
    commitHP();
  }

  document.getElementById('hp-full').addEventListener('click', restoreHP);

  hpCurrentEl.addEventListener('click', () => {
    HitPoints.promptChange({
      text: `Сейчас ${HitPoints.label(currentHP, tempHP, maxHP)}`,
      onDamage: applyDamage,
      onHeal: applyHeal,
      onTemp: n => {
        const next = HitPoints.higherTemp(tempHP, n);
        if (next !== null) setTempHP(next);
      }
    });
  });

  hpTempEl.addEventListener('click', () => HitPoints.promptTemp(tempHP, setTempHP));

  hpMaxEl.addEventListener('click', () => {
    Modal.prompt({
      title: 'Максимальные ОЗ',
      value: maxHP,
      onConfirm: value => {
        const parsed = parseInt(value, 10);
        if (!Number.isFinite(parsed)) return;
        maxHP = Math.max(1, parsed);
        if (currentHP > maxHP) currentHP = maxHP;
        commitHP();
      }
    });
  });

  /* Длительный отдых может запустить любая вкладка. Оболочка —
     единственное место, которое видит их все, поэтому она восстанавливает
     хиты и рассылает команду остальным: ячейки, заряды облика и прочие
     ресурсы каждая вкладка возвращает себе сама.

     Ответ идёт другим типом сообщения, иначе вкладка-инициатор получила бы
     своё же событие обратно и запустила бы бесконечный круг. */
  window.addEventListener('message', e => {
    if (!e.data || e.data.type !== 'long-rest') return;

    // Метка нужна закрытым вкладкам: они доберут отдых при открытии.
    LongRest.mark();
    longRestHP();
    content.querySelectorAll('iframe').forEach(frame => {
      if (frame.contentWindow) {
        frame.contentWindow.postMessage({ type: 'long-rest-apply' }, '*');
      }
    });
  });

  /* --- Уровень ------------------------------------------------------
     От уровня зависят ячейки заклинаний, а их каждая вкладка считает при
     загрузке. Поэтому после смены уровня открытые вкладки просто
     перезагружаются: всё нужное лежит в хранилище, ничего не теряется. */

  const levelBtn = document.getElementById('level-btn');
  let level = Level.get();

  function updateLevelUI() {
    levelBtn.innerHTML = `<span class="level-num">${level}</span><span class="level-label">ур.</span>`;
  }

  levelBtn.addEventListener('click', () => {
    Modal.prompt({
      title: 'Уровень персонажа',
      text: CHARACTER.caster
        ? `От ${Level.MIN} до ${Level.MAX}. Ячейки заклинаний пересчитаются сами.`
        : `От ${Level.MIN} до ${Level.MAX}.`,
      value: level,
      onConfirm: value => {
        const next = Level.clamp(value);
        if (next === null || next === level) return;
        level = next;
        Level.set(level);
        updateLevelUI();
        content.querySelectorAll('iframe').forEach(frame => {
          if (frame.src) frame.src = frame.src;
        });
        showNotice(`Уровень ${level}`);
      }
    });
  });

  /* --- Кошелёк ------------------------------------------------------
     Все монеты лежат в одном ключе money. Курс из книги правил:
     1 пм = 10 зм = 100 см = 1000 мм, поэтому итог считается в медяках и
     переводится в золото только для показа — иначе горсть меди пропала бы
     при округлении. */

  const COINS = [
    { key: 'pp', short: 'ПМ', name: 'Платиновые', rate: 1000 },
    { key: 'gp', short: 'ЗМ', name: 'Золотые',    rate: 100 },
    { key: 'sp', short: 'СМ', name: 'Серебряные', rate: 10 },
    { key: 'cp', short: 'ММ', name: 'Медные',     rate: 1 }
  ];

  const savedMoney = Store.get('money', {});
  const money = {};
  COINS.forEach(coin => {
    const value = Math.floor(Number(savedMoney && savedMoney[coin.key]));
    money[coin.key] = Number.isFinite(value) && value > 0 ? value : 0;
  });

  const purseTotalEl = document.getElementById('purse-total');
  const coinListEl = document.getElementById('coin-list');

  function totalLabel() {
    const copper = COINS.reduce((sum, coin) => sum + money[coin.key] * coin.rate, 0);
    const gold = Math.floor(copper / 100);
    const rest = copper % 100;
    return rest === 0 ? `${gold} зм` : `${gold},${String(rest).padStart(2, '0')} зм`;
  }

  const balanceButtons = COINS.map(coin => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = `${coin.name} монеты — добавить или потратить`;
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', () => promptCoin(coin.key));
    purseBar.append(button);
    return button;
  });

  function updateMoneyUI() {
    COINS.forEach((coin, i) => {
      const button = balanceButtons[i];
      button.innerHTML = `<b class="coin-mark coin-${coin.key}">${coin.short}</b> ${money[coin.key]}`;
      button.setAttribute('aria-label', `${coin.name}: ${money[coin.key]}. Добавить или потратить`);
    });
    purseTotalEl.innerHTML = `Всего: <b>${esc(totalLabel())}</b>`;
    coinListEl.innerHTML = COINS.map(coin => `
      <div class="coin-row ${money[coin.key] === 0 ? 'is-empty' : ''}">
        <span class="coin-name">
          <b class="coin-mark coin-${esc(coin.key)}">${esc(coin.short)}</b>${esc(coin.name)}
        </span>
        <span class="coin-controls">
          <button class="btn-base resource-btn" type="button"
                  data-coin="${esc(coin.key)}" data-delta="-1"
                  aria-label="Убрать одну: ${esc(coin.name)}">−</button>
          <button class="coin-count" type="button" data-coin-edit="${esc(coin.key)}"
                  title="Ввести число"
                  aria-label="Изменить числом: ${esc(coin.name)}">${money[coin.key]}</button>
          <button class="btn-base resource-btn" type="button"
                  data-coin="${esc(coin.key)}" data-delta="1"
                  aria-label="Добавить одну: ${esc(coin.name)}">+</button>
        </span>
      </div>
    `).join('');
  }

  function commitMoney() {
    Store.set('money', money);
    updateMoneyUI();
  }

  function changeMoney(key, delta) {
    const next = { ...money };
    next[key] += delta;
    const index = COINS.findIndex(coin => coin.key === key);

    // Занимаем у соседнего номинала. Если он тоже в минусе,
    // продолжаем размен вплоть до платины.
    for (let i = index; i > 0 && next[COINS[i].key] < 0; i--) {
      const small = COINS[i];
      const large = COINS[i - 1];
      const rate = large.rate / small.rate;
      const count = Math.ceil(-next[small.key] / rate);
      next[large.key] -= count;
      next[small.key] += count * rate;
    }

    // Если крупных монет не хватило, покрываем остаток мелочью.
    for (let i = 0; i < COINS.length - 1 && next[COINS[i].key] < 0; i++) {
      const large = COINS[i];
      const small = COINS[i + 1];
      next[small.key] += next[large.key] * (large.rate / small.rate);
      next[large.key] = 0;
    }
    if (next.cp < 0) {
      showNotice(`Недостаточно денег. Всего в кошельке: ${totalLabel()}`);
      return;
    }
    Object.assign(money, next);
    commitMoney();
  }

  /* Ввод числом устроен как у хитов: одно окно умеет и добавить, и
     потратить, и выставить точное значение. */
  function promptCoin(key) {
    const coin = COINS.find(c => c.key === key);
    Modal.prompt({
      title: `${coin.name} монеты`,
      text: `Сейчас ${money[key]} ${coin.short}`,
      value: '',
      actions: [
        { label: 'Добавить', className: 'btn-confirm', onClick: v => {
            const n = positiveAmount(v);
            if (n) changeMoney(key, n);
          } },
        { label: 'Потратить', className: 'btn-cancel', onClick: v => {
            const n = positiveAmount(v);
            if (n) changeMoney(key, -n);
          } },
        { label: 'Задать', className: 'btn-cancel', onClick: v => {
            const parsed = parseInt(v, 10);
            if (!Number.isFinite(parsed)) return;
            money[key] = Math.max(0, parsed);
            commitMoney();
          } }
      ]
    });
  }

  bindOverlay(purse, 'purse-close');

  document.getElementById('purse-btn').addEventListener('click', () => {
    purse.classList.add('is-open');
  });

  purse.addEventListener('click', e => {
    const step = e.target.closest('[data-coin]');
    if (step) { changeMoney(step.dataset.coin, Number(step.dataset.delta)); return; }

    const edit = e.target.closest('[data-coin-edit]');
    if (edit) promptCoin(edit.dataset.coinEdit);
  });

  updateMoneyUI();

  /* --- Вкладки ----------------------------------------------------- */

  function openTab(tabId) {
    const frame = document.getElementById(tabId);
    if (!frame) return;

    // src подставляется при первом открытии: незачем грузить все страницы сразу.
    if (!frame.src && frame.dataset.src) frame.src = frame.dataset.src;

    content.querySelectorAll('iframe').forEach(f => f.classList.toggle('active', f === frame));
    nav.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));

    Store.set('active_tab', tabId);
  }

  nav.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => openTab(btn.dataset.tab));
  });

  /* --- Экспорт / импорт -------------------------------------------- */

  const backupText = document.getElementById('backup-text');

  const closeBackup = bindOverlay(backup, 'backup-close');

  document.getElementById('backup-btn').addEventListener('click', () => {
    backupText.value = Backup.collect();
    backup.classList.add('is-open');
  });

  document.getElementById('backup-download').addEventListener('click', () => {
    if (Backup.download(backupText.value)) {
      showNotice('Файл сохранён');
    } else {
      showNotice('Скачивание недоступно — скопируйте текст вручную');
      backupText.select();
    }
  });

  document.getElementById('backup-restore').addEventListener('click', () => {
    Modal.confirm({
      title: 'Заменить данные?',
      text: `Текущий прогресс «${CHARACTER.name}» будет перезаписан содержимым поля.`,
      confirmText: 'Заменить',
      onConfirm: () => {
        const result = Backup.restore(backupText.value);
        if (!result.ok) { showNotice(`Не удалось загрузить: ${result.error}`); return; }
        closeBackup();
        showNotice('Данные загружены, обновляю…');
        setTimeout(() => location.reload(), 700);
      }
    });
  });

  document.getElementById('backup-file').addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      backupText.value = String(reader.result);
      showNotice('Файл прочитан — нажмите «Загрузить из поля»');
    };
    reader.onerror = () => showNotice('Не удалось прочитать файл');
    reader.readAsText(file);
    e.target.value = '';
  });

  /* --- Высота оболочки ----------------------------------------------
     Оболочка не скроллится сама, поэтому её высота обязана точно совпадать
     с видимой областью экрана: лишние пиксели уезжают под панель браузера,
     а добраться до них нечем. Именно так низ вкладки пропадал в Chrome на
     Андроиде — 100dvh там оказывался больше, чем видно на самом деле.
     visualViewport знает настоящую высоту, innerHeight — запасной путь. */

  let shellWidth = window.innerWidth;
  let shellHeight = 0;

  function viewportHeight() {
    const vv = window.visualViewport;
    // При щипковом зуме видно меньше страницы, но сама страница не меньше.
    const zoomed = vv && Math.abs(vv.scale - 1) > 0.01;
    return Math.round(vv && !zoomed ? vv.height : window.innerHeight);
  }

  function fitToViewport() {
    const width = window.innerWidth;
    const height = viewportHeight();
    // Высота резко просела, а ширина та же — это выехавшая клавиатура.
    // Сжимать под неё оболочку не нужно: поле ввода живёт внутри вкладки.
    const keyboard = width === shellWidth && shellHeight && height < shellHeight * 0.75;
    shellWidth = width;
    if (keyboard) return;
    shellHeight = height;
    document.body.style.height = height + 'px';
  }

  fitToViewport();
  window.addEventListener('resize', fitToViewport);
  // Поворот экрана: размеры доезжают не сразу, поэтому с задержкой.
  window.addEventListener('orientationchange', () => setTimeout(fitToViewport, 200));

  /* --- Старт ------------------------------------------------------- */

  updateHPUI();
  updateLevelUI();

  const savedTab = Store.get('active_tab', CHARACTER.tabs[0].id);
  openTab(document.getElementById(savedTab) ? savedTab : CHARACTER.tabs[0].id);
})();
