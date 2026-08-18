/* =========================================================
   ПРИЛОЖЕНИЕ "БЮДЖЕТ"
   Вся логика в одном файле, разбита на понятные блоки.

   ГЛАВНЫЙ ПРИНЦИП АРХИТЕКТУРЫ:
   Все данные (транзакции и цели) хранятся в ОДНОМ месте — в объекте `state`.
   Любая функция, которой нужны данные, читает их из `state`.
   Любое изменение данных проходит через функции `saveState()` /
   `addTransaction()` / `addGoal()` и т.д. — то есть у данных один "источник
   правды". Это защищает от ситуации, когда в разных частях кода число
   считается по-разному и они расходятся между собой.
   ========================================================= */

// -------------------- КАТЕГОРИИ --------------------
// Список категорий расходов/доходов. Если захочешь добавить свою —
// достаточно дописать строку сюда, форма обновится сама.
const CATEGORIES = [
  { id: 'food', label: 'Еда' },
  { id: 'transport', label: 'Транспорт' },
  { id: 'housing', label: 'Жильё' },
  { id: 'entertainment', label: 'Развлечения' },
  { id: 'salary', label: 'Зарплата' },
  { id: 'other', label: 'Другое' },
];

// Ключ, под которым данные лежат в localStorage
const STORAGE_KEY = 'budget-app-state-v1';

// -------------------- СОСТОЯНИЕ (ЕДИНЫЙ ИСТОЧНИК ДАННЫХ) --------------------
// transactions — массив операций: { id, type, amount, category, date, comment }
// goals        — массив целей:    { id, name, target, saved }
let state = loadState();

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return { transactions: [], goals: [], recurring: [] };
  }
  try {
    const parsed = JSON.parse(raw);
    return {
      transactions: parsed.transactions || [],
      goals: parsed.goals || [],
      // recurring — регулярные ежемесячные платежи:
      // { id, name, type, amount, category, day, lastGeneratedMonth }
      // lastGeneratedMonth хранит '2025-06' — месяц, за который платёж
      // уже был добавлен в операции, чтобы не задваивать его.
      recurring: parsed.recurring || [],
    };
  } catch (e) {
    // Если данные повреждены — не роняем приложение, начинаем с чистого листа
    console.error('Не удалось прочитать сохранённые данные:', e);
    return { transactions: [], goals: [], recurring: [] };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// Простой генератор уникального id (достаточно для локального приложения)
function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// -------------------- ФОРМАТИРОВАНИЕ --------------------
function formatMoney(value) {
  // Форматируем число в привычный вид "12 345 ₽" с помощью встроенного Intl
  const rounded = Math.round(value * 100) / 100;
  const formatted = new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: 2,
  }).format(Math.abs(rounded));
  const sign = rounded < 0 ? '−' : '';
  return `${sign}${formatted} ₽`;
}

function formatDateShort(isoDate) {
  const d = new Date(isoDate);
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

function categoryLabel(categoryId) {
  const found = CATEGORIES.find((c) => c.id === categoryId);
  return found ? found.label : categoryId;
}

function todayIso() {
  const d = new Date();
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60000);
  return local.toISOString().slice(0, 10);
}

function isSameMonth(isoDate, refDate) {
  const d = new Date(isoDate);
  return d.getFullYear() === refDate.getFullYear() && d.getMonth() === refDate.getMonth();
}

// Ключ месяца вида "2025-06" — удобно сравнивать и хранить
function monthKey(refDate = new Date()) {
  return `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}`;
}

// Сколько дней в месяце (нужно для платежей на 29-31 число —
// в феврале, например, платёж "на 31 число" сдвигаем на последний день месяца)
function daysInMonth(refDate = new Date()) {
  return new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0).getDate();
}

// -------------------- ВЫЧИСЛЕНИЯ НАД ДАННЫМИ --------------------
// Эти функции ничего не меняют — они просто читают state и что-то считают.
// Держим их отдельно, чтобы не дублировать одну и ту же математику в разных местах.

function getTotalBalance() {
  return state.transactions.reduce((sum, tx) => {
    return sum + (tx.type === 'income' ? tx.amount : -tx.amount);
  }, 0);
}

function getMonthTransactions(refDate = new Date()) {
  return state.transactions.filter((tx) => isSameMonth(tx.date, refDate));
}

function getMonthTotals(refDate = new Date()) {
  const monthTx = getMonthTransactions(refDate);
  const income = monthTx
    .filter((tx) => tx.type === 'income')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const expense = monthTx
    .filter((tx) => tx.type === 'expense')
    .reduce((sum, tx) => sum + tx.amount, 0);
  return { income, expense };
}

function getTotalSaved() {
  return state.goals.reduce((sum, g) => sum + g.saved, 0);
}

function getFreeMoney() {
  return getTotalBalance() - getTotalSaved();
}

function getExpenseByCategory(refDate = new Date()) {
  const monthTx = getMonthTransactions(refDate).filter((tx) => tx.type === 'expense');
  const totals = {};
  for (const tx of monthTx) {
    totals[tx.category] = (totals[tx.category] || 0) + tx.amount;
  }
  // Возвращаем отсортированным по убыванию суммы — сверху самые "прожорливые" категории
  return Object.entries(totals)
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);
}

// =========================================================
// ДЕЙСТВИЯ НАД ДАННЫМИ (единственное место, где state меняется)
// =========================================================

function addTransaction({ type, amount, category, date, comment }) {
  state.transactions.push({
    id: makeId(),
    type,
    amount,
    category,
    date,
    comment: comment || '',
  });
  saveState();
}

function deleteTransaction(id) {
  state.transactions = state.transactions.filter((tx) => tx.id !== id);
  saveState();
}

function addGoal({ name, target }) {
  state.goals.push({
    id: makeId(),
    name,
    target,
    saved: 0,
  });
  saveState();
}

function deleteGoal(id) {
  state.goals = state.goals.filter((g) => g.id !== id);
  saveState();
}

function addToGoal(id, amount) {
  const goal = state.goals.find((g) => g.id === id);
  if (!goal) return;
  goal.saved += amount;
  saveState();
}

function addRecurring({ name, type, amount, category, day }) {
  state.recurring.push({
    id: makeId(),
    name,
    type,
    amount,
    category,
    day,
    lastGeneratedMonth: null, // ещё ни разу не добавлялся в операции
  });
  saveState();
}

function deleteRecurring(id) {
  state.recurring = state.recurring.filter((r) => r.id !== id);
  saveState();
}

// Проверяем каждый регулярный платёж: если для текущего месяца он ещё
// не был добавлен в операции и его число уже наступило — добавляем.
// Вызывается при каждом запуске приложения, поэтому платежи появляются
// сами, без ручных действий пользователя.
function generateDueTransactions() {
  const today = new Date();
  const currentMonth = monthKey(today);
  let changed = false;

  for (const r of state.recurring) {
    if (r.lastGeneratedMonth === currentMonth) continue; // уже добавлен в этом месяце

    const dueDay = Math.min(r.day, daysInMonth(today));
    if (today.getDate() < dueDay) continue; // число ещё не наступило

    const dateIso = `${currentMonth}-${String(dueDay).padStart(2, '0')}`;
    state.transactions.push({
      id: makeId(),
      type: r.type,
      amount: r.amount,
      category: r.category,
      date: dateIso,
      comment: `Регулярный платёж: ${r.name}`,
    });
    r.lastGeneratedMonth = currentMonth;
    changed = true;
  }

  if (changed) saveState();
}

// Добавить регулярный платёж за текущий месяц прямо сейчас, не дожидаясь
// его числа — например, если пользователь настраивает платежи задним числом
function addRecurringNow(id) {
  const r = state.recurring.find((item) => item.id === id);
  if (!r) return;

  const today = new Date();
  const currentMonth = monthKey(today);
  if (r.lastGeneratedMonth === currentMonth) return; // и так уже добавлен

  const dueDay = Math.min(r.day, daysInMonth(today));
  const dateIso = `${currentMonth}-${String(dueDay).padStart(2, '0')}`;

  state.transactions.push({
    id: makeId(),
    type: r.type,
    amount: r.amount,
    category: r.category,
    date: dateIso,
    comment: `Регулярный платёж: ${r.name}`,
  });
  r.lastGeneratedMonth = currentMonth;
  saveState();
}

// =========================================================
// РЕНДЕР (отрисовка интерфейса на основе текущего state)
// Правило: рендер-функции только ЧИТАЮТ state и обновляют DOM.
// Они не содержат бизнес-логики — вся математика уже посчитана выше.
// =========================================================

function renderSummary() {
  const monthNames = new Date().toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
  document.getElementById('currentMonth').textContent = monthNames;

  document.getElementById('totalBalance').textContent = formatMoney(getTotalBalance());

  const { income, expense } = getMonthTotals();
  document.getElementById('monthIncome').textContent = formatMoney(income);
  document.getElementById('monthExpense').textContent = formatMoney(expense);

  document.getElementById('freeMoney').textContent = formatMoney(getFreeMoney());
}

function renderCategoryOptions() {
  // Заполняем оба выпадающих списка категорий — в форме операции
  // и в форме регулярного платежа — одним и тем же набором категорий
  const selects = [
    document.getElementById('category'),
    document.getElementById('recurringCategory'),
  ];
  for (const select of selects) {
    select.innerHTML = '';
    for (const cat of CATEGORIES) {
      const opt = document.createElement('option');
      opt.value = cat.id;
      opt.textContent = cat.label;
      select.appendChild(opt);
    }
  }
}

function renderTransactions() {
  const list = document.getElementById('txList');
  const empty = document.getElementById('txEmpty');
  const countEl = document.getElementById('listCount');
  const template = document.getElementById('txItemTemplate');

  list.innerHTML = '';

  // Показываем последние операции сверху
  const sorted = [...state.transactions].sort((a, b) => (a.date < b.date ? 1 : -1));

  countEl.textContent = sorted.length;
  empty.classList.toggle('is-visible', sorted.length === 0);

  for (const tx of sorted) {
    const node = template.content.cloneNode(true);
    const li = node.querySelector('.tx-item');
    li.classList.add(tx.type === 'income' ? 'is-income' : 'is-expense');

    node.querySelector('.tx-item__category').textContent = categoryLabel(tx.category);
    node.querySelector('.tx-item__comment').textContent = tx.comment;
    node.querySelector('.tx-item__amount').textContent =
      (tx.type === 'income' ? '+' : '−') + formatMoney(tx.amount);
    node.querySelector('.tx-item__date').textContent = formatDateShort(tx.date);

    node.querySelector('.tx-item__delete').addEventListener('click', () => {
      deleteTransaction(tx.id);
      renderAll();
    });

    list.appendChild(node);
  }
}

function renderGoals() {
  const list = document.getElementById('goalList');
  const empty = document.getElementById('goalEmpty');
  const template = document.getElementById('goalItemTemplate');

  list.innerHTML = '';
  empty.classList.toggle('is-visible', state.goals.length === 0);

  for (const goal of state.goals) {
    const node = template.content.cloneNode(true);
    const percent = goal.target > 0 ? Math.min(100, (goal.saved / goal.target) * 100) : 0;

    node.querySelector('.goal-item__name').textContent = goal.name;
    node.querySelector('.goal-item__progress-fill').style.width = percent + '%';
    node.querySelector('.goal-item__amounts').textContent =
      `${formatMoney(goal.saved)} из ${formatMoney(goal.target)}`;
    node.querySelector('.goal-item__percent').textContent = Math.round(percent) + '%';

    node.querySelector('.goal-item__delete').addEventListener('click', () => {
      deleteGoal(goal.id);
      renderAll();
    });

    const addInput = node.querySelector('.goal-item__add-input');
    node.querySelector('.goal-item__add-btn').addEventListener('click', () => {
      const value = parseFloat(addInput.value);
      if (!value || value <= 0) return;
      addToGoal(goal.id, value);
      renderAll();
    });

    list.appendChild(node);
  }
}

function renderRecurring() {
  const list = document.getElementById('recurringList');
  const empty = document.getElementById('recurringEmpty');
  const template = document.getElementById('recurringItemTemplate');
  const currentMonth = monthKey();

  list.innerHTML = '';
  empty.classList.toggle('is-visible', state.recurring.length === 0);

  // Показываем по числу месяца, от ближайшего к последнему
  const sorted = [...state.recurring].sort((a, b) => a.day - b.day);

  for (const r of sorted) {
    const node = template.content.cloneNode(true);
    const li = node.querySelector('.recurring-item');
    li.classList.add(r.type === 'income' ? 'is-income' : 'is-expense');

    node.querySelector('.recurring-item__name').textContent = r.name;
    node.querySelector('.recurring-item__meta').textContent =
      `${categoryLabel(r.category)} · ${r.day} числа`;
    node.querySelector('.recurring-item__amount').textContent =
      (r.type === 'income' ? '+' : '−') + formatMoney(r.amount);

    const statusBtn = node.querySelector('.recurring-item__status-btn');
    const alreadyAdded = r.lastGeneratedMonth === currentMonth;

    if (alreadyAdded) {
      statusBtn.textContent = 'Учтено в этом месяце';
      statusBtn.disabled = true;
      statusBtn.classList.add('is-done');
    } else {
      statusBtn.textContent = 'Внести за этот месяц';
      statusBtn.addEventListener('click', () => {
        addRecurringNow(r.id);
        renderAll();
      });
    }

    node.querySelector('.recurring-item__delete').addEventListener('click', () => {
      deleteRecurring(r.id);
      renderAll();
    });

    list.appendChild(node);
  }
}

function renderStats() {
  const list = document.getElementById('statsList');
  const empty = document.getElementById('statsEmpty');
  const monthLabel = document.getElementById('statsMonthLabel');

  monthLabel.textContent = new Date().toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });

  const rows = getExpenseByCategory();
  list.innerHTML = '';
  empty.classList.toggle('is-visible', rows.length === 0);

  const maxAmount = rows.length ? rows[0].amount : 0;

  for (const row of rows) {
    const li = document.createElement('li');
    li.className = 'stats-row';

    const widthPercent = maxAmount > 0 ? (row.amount / maxAmount) * 100 : 0;

    li.innerHTML = `
      <div class="stats-row__top">
        <span class="stats-row__name">${categoryLabel(row.category)}</span>
        <span class="stats-row__amount">${formatMoney(row.amount)}</span>
      </div>
      <div class="stats-row__bar-track">
        <div class="stats-row__bar-fill" style="width:${widthPercent}%"></div>
      </div>
    `;
    list.appendChild(li);
  }
}

function renderAll() {
  renderSummary();
  renderTransactions();
  renderRecurring();
  renderGoals();
  renderStats();
}

// =========================================================
// ОБРАБОТЧИКИ СОБЫТИЙ (связывают интерфейс с действиями)
// =========================================================

function initTabs() {
  const buttons = document.querySelectorAll('.tabs__btn');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => {
        b.classList.remove('is-active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('is-active');
      btn.setAttribute('aria-selected', 'true');

      document.querySelectorAll('.panel').forEach((p) => p.classList.remove('is-active'));
      document.getElementById('panel-' + btn.dataset.tab).classList.add('is-active');
    });
  });
}

// Переключатель "Доход / Расход" используется в двух формах (операция и
// регулярный платёж), поэтому сделан универсальным: работает с любым
// контейнером и своим скрытым полем, формы не мешают друг другу.
function initTypeSwitch(formId, hiddenInputId) {
  const form = document.getElementById(formId);
  const buttons = form.querySelectorAll('.segmented__btn');
  const hiddenInput = document.getElementById(hiddenInputId);
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      hiddenInput.value = btn.dataset.type;
    });
  });
}

function initTransactionForm() {
  const form = document.getElementById('transactionForm');
  const amountInput = document.getElementById('amount');
  const amountError = document.getElementById('amountError');
  const dateInput = document.getElementById('date');

  dateInput.value = todayIso();

  form.addEventListener('submit', (e) => {
    e.preventDefault();

    const amount = parseFloat(amountInput.value);

    // Валидация: сумма обязана быть положительным числом
    if (!amount || amount <= 0) {
      amountError.textContent = 'Введите сумму больше нуля';
      amountInput.focus();
      return;
    }
    amountError.textContent = '';

    addTransaction({
      type: document.getElementById('transactionType').value,
      amount,
      category: document.getElementById('category').value,
      date: dateInput.value || todayIso(),
      comment: document.getElementById('comment').value.trim(),
    });

    form.reset();
    dateInput.value = todayIso();
    // После сброса формы возвращаем переключатель визуально на "Расход" по умолчанию
    document.querySelectorAll('.segmented__btn').forEach((b) => b.classList.remove('is-active'));
    document.querySelector('.segmented__btn--expense').classList.add('is-active');
    document.getElementById('transactionType').value = 'expense';

    renderAll();
  });
}

function initGoalForm() {
  const form = document.getElementById('goalForm');
  form.addEventListener('submit', (e) => {
    e.preventDefault();

    const name = document.getElementById('goalName').value.trim();
    const target = parseFloat(document.getElementById('goalTarget').value);

    if (!name || !target || target <= 0) return;

    addGoal({ name, target });
    form.reset();
    renderAll();
  });
}

function initRecurringForm() {
  const form = document.getElementById('recurringForm');
  const dayInput = document.getElementById('recurringDay');
  const dayError = document.getElementById('recurringDayError');

  form.addEventListener('submit', (e) => {
    e.preventDefault();

    const name = document.getElementById('recurringName').value.trim();
    const amount = parseFloat(document.getElementById('recurringAmount').value);
    const day = parseInt(dayInput.value, 10);

    if (!day || day < 1 || day > 31) {
      dayError.textContent = 'Число месяца должно быть от 1 до 31';
      dayInput.focus();
      return;
    }
    dayError.textContent = '';

    if (!name || !amount || amount <= 0) return;

    addRecurring({
      name,
      type: document.getElementById('recurringType').value,
      amount,
      category: document.getElementById('recurringCategory').value,
      day,
    });

    form.reset();
    // После сброса формы возвращаем переключатель визуально на "Расход"
    form.querySelectorAll('.segmented__btn').forEach((b) => b.classList.remove('is-active'));
    form.querySelector('.segmented__btn--expense').classList.add('is-active');
    document.getElementById('recurringType').value = 'expense';

    renderAll();
  });
}

// =========================================================
// СТАРТ ПРИЛОЖЕНИЯ
// =========================================================
function init() {
  renderCategoryOptions();
  initTabs();
  initTypeSwitch('transactionForm', 'transactionType');
  initTypeSwitch('recurringForm', 'recurringType');
  initTransactionForm();
  initGoalForm();
  initRecurringForm();
  generateDueTransactions(); // добавляем в операции платежи, чьё число уже наступило
  renderAll();

  // Регистрируем service worker для офлайн-работы, если браузер поддерживает
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // Если что-то пошло не так — приложение продолжит работать и без офлайн-режима
    });
  }
}

document.addEventListener('DOMContentLoaded', init);
