// 계산과 데이터 검사만 하는 파일입니다. 화면(HTML)은 건드리지 않습니다.

// 처음 시작할 때의 분류입니다. 이후에는 지출 화면의 "분류 설정"에서 바꿉니다.
const DEFAULT_CATEGORIES = [
  { name: "식비", icon: "🛒" },
  { name: "생필품", icon: "🧻" },
  { name: "외식", icon: "🍽️" },
  { name: "교통", icon: "🚌" },
  { name: "기타", icon: "📦" },
];
const DEFAULT_FIXED_CATEGORIES = ["주거", "통신", "보험", "구독", "대출", "기타"]; // 고정비 분류는 이름만 있습니다.
const DEFAULT_ICON = "💳"; // 아이콘을 알 수 없는 분류에 표시합니다.

function emptyData() {
  return { version: 1, categories: [...DEFAULT_CATEGORIES], fixedCategories: [...DEFAULT_FIXED_CATEGORIES], months: {}, expenses: [] };
}

function emptyMonth() {
  return { salaries: [0, 0], savings: 0, livingBudget: 0, allowances: [0, 0], fixed: [] };
}

// ---------- 금액과 날짜 ----------

function formatNumber(number) {
  return (number || 0).toLocaleString("ko-KR"); // -0이 "-0"으로 보이지 않게 합니다
}

function formatWon(number) {
  return formatNumber(number) + "원";
}

// "1,234원" → 1234. 소수점 아래는 버리고, 최대 12자리까지만 받습니다.
function parseAmount(text) {
  const digits = text.split(".")[0].replace(/\D/g, "").slice(0, 12);
  return Number(digits);
}

// Date → "2026-12-23" (사용자 기기의 날짜 기준)
function toDateText(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

// moveMonth("2026-12", 1) → "2027-01"
function moveMonth(monthKey, step) {
  const [year, month] = monthKey.split("-").map(Number);
  return toDateText(new Date(year, month - 1 + step, 1)).slice(0, 7);
}

// ---------- 월 계획 ----------

// 고정비 목록을 복사합니다. 새 달에는 아직 안 냈으므로 납부 체크는 풉니다.
function copyFixed(fixed) {
  return fixed.map((item) => ({ ...item, paid: false, actual: 0 }));
}

// 저장된 계획이 있으면 그것을, 없으면 가장 가까운 이전 달을 복사해서 돌려줍니다.
function getMonth(data, monthKey) {
  if (data.months[monthKey]) return data.months[monthKey];

  const previousKey = Object.keys(data.months).filter((key) => key < monthKey).sort().pop();
  if (!previousKey) return emptyMonth();

  const copy = JSON.parse(JSON.stringify(data.months[previousKey]));
  copy.fixed = copyFixed(copy.fixed);
  return copy;
}

// ---------- 돈 계산 ----------

function sum(numbers) {
  return numbers.reduce((total, number) => total + number, 0);
}

function getExpenses(data, monthKey) {
  return data.expenses.filter((expense) => expense.date.startsWith(monthKey + "-"));
}

// 분류별 지출 합계를 금액이 큰 순서로 돌려줍니다. share는 전체 지출에서 차지하는 비율(0~1)입니다.
function sumByCategory(expenses) {
  const total = sum(expenses.map((expense) => expense.amount));
  const names = [...new Set(expenses.map((expense) => expense.category))];
  return names.map((name) => {
    const items = expenses.filter((expense) => expense.category === name);
    const amount = sum(items.map((expense) => expense.amount));
    return { name, amount, count: items.length, share: amount / total };
  }).sort((a, b) => b.amount - a.amount);
}

function calculate(data, monthKey) {
  const month = getMonth(data, monthKey);

  const salary = sum(month.salaries);
  const allowance = sum(month.allowances);
  const fixedPlan = sum(month.fixed.map((item) => item.amount));
  // 아직 안 낸 고정비는 계획 금액대로 낼 것으로 봅니다.
  const fixedActual = sum(month.fixed.map((item) => (item.paid ? item.actual : item.amount)));
  const fixedPaid = sum(month.fixed.map((item) => (item.paid ? item.actual : 0)));
  const unpaidCount = month.fixed.filter((item) => !item.paid).length;
  const spent = sum(getExpenses(data, monthKey).map((expense) => expense.amount));

  const leftover = salary - fixedPlan - month.savings - month.livingBudget - allowance;
  const livingLeft = month.livingBudget - spent;
  const fixedDifference = fixedPlan - fixedActual;

  return {
    salary, allowance, fixedPlan, fixedActual, fixedPaid, unpaidCount, spent,
    savings: month.savings,
    livingBudget: month.livingBudget,
    leftover, livingLeft, fixedDifference,
    finalLeft: leftover + livingLeft + fixedDifference,
  };
}

// ---------- 데이터 검사 (저장된 데이터, 가져온 파일) ----------

function isAmount(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 999999999999;
}

function isDateText(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  // 2월 30일 같은 없는 날짜를 걸러냅니다.
  return year >= 1900 && toDateText(new Date(year, month - 1, day)) === value;
}

function hasUniqueIds(items) {
  return items.every((item) => typeof item.id === "string" && item.id !== "") &&
    new Set(items.map((item) => item.id)).size === items.length;
}

function isAmountPair(value) {
  return Array.isArray(value) && value.length === 2 && value.every(isAmount);
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidMonth(month) {
  return isObject(month) &&
    isAmountPair(month.salaries) && isAmountPair(month.allowances) &&
    isAmount(month.savings) && isAmount(month.livingBudget) &&
    Array.isArray(month.fixed) &&
    month.fixed.every((item) => isObject(item) &&
      isName(item.category) &&
      isAmount(item.amount) && isAmount(item.actual) && typeof item.paid === "boolean") &&
    hasUniqueIds(month.fixed);
}

// 분류 이름으로 아이콘을 찾습니다.
function findIcon(categories, name) {
  const category = categories.find((item) => item.name === name) ||
    DEFAULT_CATEGORIES.find((item) => item.name === name);
  return category ? category.icon : DEFAULT_ICON;
}

// 예전에 저장한 기록과 백업 파일의 분류를 지금 형식으로 바꿉니다.
function updateOldCategories(data) {
  if (!isObject(data)) return data;
  if (data.categories === undefined) data.categories = [...DEFAULT_CATEGORIES];
  if (Array.isArray(data.categories)) {
    // 아이콘 없이 이름만 저장하던 때의 분류: "식비" → { name: "식비", icon: "🛒" }
    data.categories = data.categories.map((item) =>
      (typeof item === "string" ? { name: item, icon: findIcon([], item) } : item));
  }

  // 예전 고정비에는 이름이 있었습니다. 분류를 따로 고르지 않은 항목은 이름을 분류로 옮깁니다.
  if (data.fixedCategories === undefined) data.fixedCategories = [...DEFAULT_FIXED_CATEGORIES];
  if (isObject(data.months)) {
    Object.values(data.months).forEach((month) => {
      if (!isObject(month) || !Array.isArray(month.fixed)) return;
      month.fixed.forEach((item) => {
        if (!isObject(item)) return;
        if (item.category === undefined) item.category = "기타";
        if (item.category === "기타" && isName(item.name)) {
          item.category = item.name.trim();
          if (Array.isArray(data.fixedCategories) && !data.fixedCategories.includes(item.category)) {
            data.fixedCategories.push(item.category);
          }
        }
        delete item.name;
      });
    });
  }
  return data;
}

function isName(value) {
  return typeof value === "string" && value.trim() !== "";
}

function isValidCategories(categories) {
  return Array.isArray(categories) && categories.length > 0 &&
    categories.every((item) => isObject(item) && isName(item.name) && isName(item.icon) && item.icon.length <= 20) &&
    new Set(categories.map((item) => item.name)).size === categories.length;
}

function isValidFixedCategories(names) {
  return Array.isArray(names) && names.length > 0 && names.every(isName) && new Set(names).size === names.length;
}

// 엑셀로 올린 지출에만 있는 원래 거래 정보입니다.
function isValidCard(card) {
  return isObject(card) && isName(card.company) && isName(card.merchant) &&
    isDateText(card.date) && isAmount(card.amount) &&
    (card.round === undefined || isName(card.round)); // 할부 회차
}

function isValidData(data) {
  return isObject(data) && data.version === 1 &&
    isValidCategories(data.categories) && isValidFixedCategories(data.fixedCategories) &&
    isObject(data.months) &&
    Object.entries(data.months).every(([key, month]) => isDateText(key + "-01") && isValidMonth(month)) &&
    Array.isArray(data.expenses) &&
    data.expenses.every((expense) => isObject(expense) &&
      isDateText(expense.date) && isAmount(expense.amount) && expense.amount > 0 &&
      isName(expense.category) && typeof expense.memo === "string" &&
      (expense.card === undefined || isValidCard(expense.card))) &&
    hasUniqueIds(data.expenses);
}
