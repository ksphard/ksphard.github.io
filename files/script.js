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
    return { transactions: [], goals: [] };
  }
  try {
    const parsed = JSON.parse(raw);
    return {
      transactions: parsed.transactions || [],
      goals: parsed.goals || [],
    };
  } catch (e) {
    // Если данные повреждены — не роняем приложение, начинаем с чистого листа
    console.error('Не удалось прочитать сохранённые данные:', e);
    return { transactions: [], goals: [] };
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
  const select = document.getElementById('category');
  select.innerHTML = '';
  for (const cat of CATEGORIES) {
    const opt = document.createElement('option');
    opt.value = cat.id;
    opt.textContent = cat.label;
    select.appendChild(opt);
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

function initTypeSwitch() {
  const buttons = document.querySelectorAll('.segmented__btn');
  const hiddenInput = document.getElementById('transactionType');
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

// =========================================================
// СТАРТ ПРИЛОЖЕНИЯ
// =========================================================
function init() {
  renderCategoryOptions();
  initTabs();
  initTypeSwitch();
  initTransactionForm();
  initGoalForm();
  renderAll();

  // Регистрируем service worker для офлайн-работы, если браузер поддерживает
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // Если что-то пошло не так — приложение продолжит работать и без офлайн-режима
    });
  }
}

document.addEventListener('DOMContentLoaded', init);
