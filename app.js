// 저장, 화면 표시, 버튼 동작을 맡는 파일입니다. 계산은 calc.js에 있습니다.

const STORAGE_KEY = "budget-app";
const $ = (id) => document.getElementById(id);

let data = loadData();
let currentMonth = toDateText(new Date()).slice(0, 7);
let currentScreen = "home";
let editingExpenseId = null; // 수정 중인 지출. 새로 입력할 때는 null
let editingFixedId = null;   // 수정 중인 고정비
let editingCategory = null;  // 이름을 수정 중인 분류

// ---------- 저장 ----------

function loadData() {
  const text = localStorage.getItem(STORAGE_KEY);
  if (text === null) return emptyData();
  try {
    const saved = updateOldCategories(JSON.parse(text));
    if (isValidData(saved)) return saved;
  } catch (error) {
    console.error(error);
  }
  // 읽을 수 없는 데이터는 지우지 않고 다른 이름으로 남겨 둡니다.
  localStorage.setItem(STORAGE_KEY + "-broken-" + Date.now(), text);
  localStorage.removeItem(STORAGE_KEY);
  alert("저장된 기록을 읽을 수 없어 빈 가계부로 시작합니다. 백업 파일이 있으면 가져오기를 해 주세요.");
  return emptyData();
}

function saveData(newData) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
  } catch (error) {
    alert("저장하지 못했습니다. 브라우저의 저장 공간을 확인해 주세요.");
    return false;
  }
  data = newData;
  render();
  return true;
}

// 복사본을 고친 뒤 저장합니다. 저장에 실패하면 원래 데이터가 그대로 남습니다.
function changeData(change) {
  const copy = JSON.parse(JSON.stringify(data));
  change(copy);
  return saveData(copy);
}

function changeMonth(change) {
  return changeData((copy) => {
    copy.months[currentMonth] = getMonth(copy, currentMonth);
    change(copy.months[currentMonth]);
  });
}

function makeId() {
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}

// ---------- 화면 표시 ----------

// 메모에 <, > 같은 글자가 있어도 HTML로 실행되지 않게 바꿉니다.
function escapeHtml(text) {
  const letters = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return text.replace(/[&<>"']/g, (letter) => letters[letter]);
}

function money(number) {
  return `<span class="${number < 0 ? "minus" : ""}">${formatWon(number)}</span>`;
}

function row(name, number, className = "") {
  return `<div class="row ${className}"><span>${name}</span>${money(number)}</div>`;
}

function render() {
  const [year, month] = currentMonth.split("-");
  $("month-title").textContent = `${year}년 ${Number(month)}월`;

  document.querySelectorAll(".screen").forEach((screen) => {
    screen.hidden = screen.id !== "screen-" + currentScreen;
  });
  document.querySelectorAll("nav button").forEach((button) => {
    if (button.dataset.screen === currentScreen) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });

  const result = calculate(data, currentMonth);
  renderHome(result);
  renderPlan(result);
  renderExpenses(result);
  renderFixed(result);
  renderReport(result);
}

function renderHome(result) {
  const guide = result.salary === 0
    ? '<div class="card">먼저 아래 <b>월 계획</b>에서 월급과 예산을 입력해 주세요.</div>' : "";
  $("home-summary").innerHTML = `${guide}
    <div class="card main-card">
      <p>생활비 남은 금액</p>
      <p class="big">${money(result.livingLeft)}</p>
      <progress class="${result.livingLeft < 0 ? "over" : ""}" aria-label="생활비 사용 비율" max="${result.livingBudget || 1}" value="${result.spent}"></progress>
      <p class="hint">예산 ${formatWon(result.livingBudget)} 중 ${formatWon(result.spent)} 사용</p>
    </div>
    <div class="card">
      <p>남는 돈</p>
      <p class="big">${money(result.leftover)}</p>
      <p class="hint">월급에서 고정비, 저축, 생활비 예산, 용돈을 뺀 금액</p>
    </div>`;
  $("recent-list").innerHTML = expenseItems(sortedExpenses().slice(0, 5), false);
}

function renderPlan(result) {
  const month = getMonth(data, currentMonth);
  const values = {
    "salary-0": month.salaries[0], "salary-1": month.salaries[1],
    "savings": month.savings, "living-budget": month.livingBudget,
    "allowance-0": month.allowances[0], "allowance-1": month.allowances[1],
  };
  for (const id in values) {
    // 지금 입력 중인 칸은 건드리지 않습니다.
    if ($(id) !== document.activeElement) $(id).value = values[id] ? formatNumber(values[id]) : "";
  }
  $("plan-summary").innerHTML =
    row("월급 합계", result.salary) +
    row("고정비 (고정비 화면에서 입력)", -result.fixedPlan) +
    row("저축", -result.savings) +
    row("생활비 예산", -result.livingBudget) +
    row("용돈 합계", -result.allowance) +
    row("남는 돈", result.leftover, "total");
}

// 최근 날짜가 위로 오게 합니다. 같은 날이면 나중에 입력한 것이 위입니다.
function sortedExpenses() {
  return getExpenses(data, currentMonth).reverse().sort((a, b) => b.date.localeCompare(a.date));
}

function expenseItems(expenses, withButtons) {
  if (expenses.length === 0) return '<li class="empty">아직 지출이 없어요.</li>';
  return expenses.map((expense) => `
    <li>
      <span class="icon" aria-hidden="true">${escapeHtml(findIcon(data.categories, expense.category))}</span>
      <span class="name">${escapeHtml(expense.memo || expense.category)}
        <small>${Number(expense.date.slice(5, 7))}월 ${Number(expense.date.slice(8))}일 · ${escapeHtml(expense.category)}</small>
      </span>
      <b>${formatWon(expense.amount)}</b>
      ${withButtons ? itemButtons(expense.id) : ""}
    </li>`).join("");
}

function itemButtons(id) {
  return `<span class="item-buttons">
    <button type="button" data-action="edit" data-id="${escapeHtml(id)}">수정</button>
    <button type="button" data-action="delete" data-id="${escapeHtml(id)}">삭제</button>
  </span>`;
}

function renderExpenses(result) {
  $("expense-total").innerHTML = `합계 ${formatWon(result.spent)} · 생활비 남은 금액 ${money(result.livingLeft)}`;
  $("expense-list").innerHTML = expenseItems(sortedExpenses(), true);
  renderCategorySelect($("expense-category").value);
  renderCategoryList();
}

// 수정 중인 분류는 그 줄이 입력칸으로 바뀝니다.
function renderCategoryList() {
  $("category-list").innerHTML = data.categories.map((category) => {
    const icon = escapeHtml(category.icon);
    const name = escapeHtml(category.name);
    if (category.name === editingCategory) {
      return `<li>
        <form id="category-edit-form" class="category-line">
          <input class="icon-input" id="edit-category-icon" aria-label="아이콘" value="${icon}" data-icon="${icon}" placeholder="${DEFAULT_ICON}" autocomplete="off">
          <input class="name-input" id="edit-category-name" aria-label="분류 이름" value="${name}" maxlength="10" autocomplete="off" required>
          <button type="submit" class="primary">저장</button>
          <button type="button" data-action="cancel" aria-label="취소">✕</button>
        </form>
      </li>`;
    }
    return `<li>
      <span class="icon" aria-hidden="true">${icon}</span>
      <span class="name">${name}</span>
      ${itemButtons(category.name)}
    </li>`;
  }).join("");
}

// 지출 입력칸의 분류 목록을 채우고 selected를 고른 상태로 만듭니다.
function renderCategorySelect(selected) {
  const names = data.categories.map((category) => category.name);
  // 이미 삭제한 분류의 지출을 수정할 때는 그 분류도 고를 수 있게 합니다.
  const editing = data.expenses.find((item) => item.id === editingExpenseId);
  if (editing && !names.includes(editing.category)) names.push(editing.category);

  $("expense-category").innerHTML = names
    .map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("");
  $("expense-category").value = names.includes(selected) ? selected : names[0];
}

function renderFixed(result) {
  const fixed = getMonth(data, currentMonth).fixed;
  $("fixed-list").innerHTML = fixed.map((item) => `
    <li>
      <input type="checkbox" data-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)} 납부" ${item.paid ? "checked" : ""}>
      <span class="name">${escapeHtml(item.name)}
        <small>${item.paid ? "실제 납부 " + formatWon(item.actual) : "아직 안 냄"}</small>
      </span>
      <b>${formatWon(item.amount)}</b>
      ${itemButtons(item.id)}
    </li>`).join("") || '<li class="empty">아직 고정비가 없어요.</li>';
  $("fixed-summary").innerHTML =
    row("계획 합계", result.fixedPlan) + row("지금까지 낸 금액", result.fixedPaid);
}

function renderReport(result) {
  const today = toDateText(new Date()).slice(0, 7);
  const isEstimate = currentMonth >= today || result.unpaidCount > 0;
  const unpaid = result.unpaidCount > 0
    ? `<p class="hint">아직 안 낸 고정비 ${result.unpaidCount}건은 계획 금액으로 계산했어요.</p>` : "";
  $("report").innerHTML = `
    <div class="card main-card">
      <p>${isEstimate ? "최종 남은 금액 (예상)" : "최종 남은 금액"}</p>
      <p class="big">${money(result.finalLeft)}</p>
      ${unpaid}
      ${row("남는 돈", result.leftover)}
      ${row("생활비 남은 금액", result.livingLeft)}
      ${row("고정비 차액 (계획 - 실제)", result.fixedDifference)}
    </div>
    <div class="card">
      <b>생활비</b>
      ${row("예산", result.livingBudget)}
      ${row("실제 지출", result.spent)}
      ${row("차이", result.livingLeft, "total")}
    </div>
    <div class="card">
      <b>고정비</b>
      ${row("계획", result.fixedPlan)}
      ${row(result.unpaidCount ? "실제 (안 낸 것은 계획 금액)" : "실제", result.fixedActual)}
      ${row("차이", result.fixedDifference, "total")}
    </div>
    <div class="card">
      <b>월급과 나눈 돈</b>
      ${row("월급 합계", result.salary)}
      ${row("저축", result.savings)}
      ${row("용돈 지급", result.allowance)}
    </div>`;
}

// ---------- 화면과 달 이동 ----------

document.querySelector("nav").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  currentScreen = button.dataset.screen;
  render();
  window.scrollTo(0, 0);
});

function goToMonth(monthKey) {
  currentMonth = monthKey;
  resetExpenseForm();
  resetFixedForm();
  resetCategoryForm();
  render();
}

$("prev-month").addEventListener("click", () => goToMonth(moveMonth(currentMonth, -1)));
$("next-month").addEventListener("click", () => goToMonth(moveMonth(currentMonth, 1)));

// ---------- 금액 입력칸에 쉼표 넣기 ----------

document.querySelectorAll(".amount").forEach((input) => {
  input.addEventListener("input", () => {
    // 쉼표가 생겨도 커서가 같은 숫자 옆에 있도록, 커서 뒤의 숫자 개수를 기억합니다.
    const digitsAfter = input.value.slice(input.selectionStart).replace(/\D/g, "").length;
    input.value = /\d/.test(input.value) ? formatNumber(parseAmount(input.value)) : "";
    let position = input.value.length;
    for (let count = 0; count < digitsAfter && position > 0; ) {
      position -= 1;
      if (/\d/.test(input.value[position])) count += 1;
    }
    input.setSelectionRange(position, position);
  });
});

// ---------- 월 계획 ----------

$("plan-form").addEventListener("input", () => {
  changeMonth((month) => {
    month.salaries = [parseAmount($("salary-0").value), parseAmount($("salary-1").value)];
    month.savings = parseAmount($("savings").value);
    month.livingBudget = parseAmount($("living-budget").value);
    month.allowances = [parseAmount($("allowance-0").value), parseAmount($("allowance-1").value)];
  });
});

// ---------- 지출 ----------

function resetExpenseForm() {
  editingExpenseId = null;
  $("expense-form").reset();
  renderCategorySelect(data.categories[0].name);
  const today = toDateText(new Date());
  $("expense-date").value = today.startsWith(currentMonth) ? today : currentMonth + "-01";
  $("expense-form-title").textContent = "지출 입력";
  $("expense-cancel").hidden = true;
}

$("expense-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const expense = {
    id: editingExpenseId || makeId(),
    date: $("expense-date").value,
    amount: parseAmount($("expense-amount").value),
    category: $("expense-category").value,
    memo: $("expense-memo").value.trim(),
  };
  if (!isDateText(expense.date)) return alert("날짜를 확인해 주세요.");
  if (expense.amount === 0) return alert("금액은 1원 이상 입력해 주세요.");

  const monthKey = expense.date.slice(0, 7);
  const saved = changeData((copy) => {
    const index = copy.expenses.findIndex((item) => item.id === expense.id);
    if (index >= 0) copy.expenses[index] = expense;
    else copy.expenses.push(expense);
    // 이전 달에서 이어받은 계획을 이 달의 기록으로 확정합니다.
    const hasEarlierPlan = Object.keys(copy.months).some((key) => key < monthKey);
    if (hasEarlierPlan) copy.months[monthKey] = getMonth(copy, monthKey);
  });
  if (!saved) return;
  if (monthKey !== currentMonth) goToMonth(monthKey); // 저장한 지출이 보이는 달로 이동
  else resetExpenseForm();
});

$("expense-cancel").addEventListener("click", resetExpenseForm);

$("expense-list").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const expense = data.expenses.find((item) => item.id === button.dataset.id);

  if (button.dataset.action === "edit") {
    editingExpenseId = expense.id;
    $("expense-date").value = expense.date;
    $("expense-amount").value = formatNumber(expense.amount);
    renderCategorySelect(expense.category);
    $("expense-memo").value = expense.memo;
    $("expense-form-title").textContent = "지출 수정";
    $("expense-cancel").hidden = false;
    window.scrollTo(0, 0);
  } else if (confirm(`${expense.memo || expense.category} ${formatWon(expense.amount)}을 삭제할까요?`)) {
    const deleted = changeData((copy) => {
      copy.expenses = copy.expenses.filter((item) => item.id !== expense.id);
    });
    if (deleted && editingExpenseId === expense.id) resetExpenseForm();
  }
});

// ---------- 분류 설정 ----------

// 글자에서 이모지만 골라냅니다. 👨‍👩‍👧처럼 여러 개가 합쳐진 이모지도 하나로 셉니다.
function findEmojis(text) {
  const letters = [...new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(text)];
  return letters.map((letter) => letter.segment)
    .filter((letter) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(letter) && letter.length <= 20);
}

// 아이콘 칸에는 이모지 하나만 남깁니다. 새로 입력한 이모지가 있으면 그것으로 바꿉니다.
function keepOneEmoji(input) {
  const emojis = findEmojis(input.value);
  const icon = emojis.find((emoji) => emoji !== input.dataset.icon) || emojis[0] || "";
  input.dataset.icon = icon;
  if (input.value !== icon) input.value = icon;
}

$("category-settings").addEventListener("input", (event) => {
  // 한글처럼 글자를 조합하는 중에는 건드리지 않습니다.
  if (event.target.matches(".icon-input") && !event.isComposing) keepOneEmoji(event.target);
});
$("category-settings").addEventListener("compositionend", (event) => {
  if (event.target.matches(".icon-input")) keepOneEmoji(event.target);
});
$("category-settings").addEventListener("focusin", (event) => {
  if (event.target.matches(".icon-input")) event.target.select();
});

function resetCategoryForm() {
  editingCategory = null;
  $("category-form").reset();
  $("category-icon").dataset.icon = "";
  renderCategoryList();
}

// 새 분류를 추가할 때는 oldName이 null입니다.
function saveCategory(oldName, iconText, nameText) {
  const icon = findEmojis(iconText)[0] || DEFAULT_ICON;
  const newName = nameText.trim().replace(/\s+/g, " ");
  if (newName === "") return alert("분류 이름을 입력해 주세요.");
  if (newName !== oldName && data.categories.some((category) => category.name === newName)) return alert("이미 있는 분류입니다.");

  const selected = $("expense-category").value;
  const saved = changeData((copy) => {
    if (oldName === null) {
      copy.categories.push({ name: newName, icon });
      return;
    }
    // 이름을 바꾸면 이미 적은 지출의 분류 이름도 함께 바꿉니다.
    const category = copy.categories.find((item) => item.name === oldName);
    category.name = newName;
    category.icon = icon;
    copy.expenses.forEach((expense) => {
      if (expense.category === oldName) expense.category = newName;
    });
  });
  if (!saved) return;
  if (selected === oldName) renderCategorySelect(newName);
  resetCategoryForm();
}

$("category-form").addEventListener("submit", (event) => {
  event.preventDefault();
  saveCategory(null, $("category-icon").value, $("category-name").value);
});

$("category-list").addEventListener("submit", (event) => {
  event.preventDefault();
  saveCategory(editingCategory, $("edit-category-icon").value, $("edit-category-name").value);
});

$("category-list").addEventListener("click", (event) => {
  const { action, id: name } = event.target.closest("button")?.dataset ?? {};

  if (action === "edit") {
    editingCategory = name;
    renderCategoryList();
    $("edit-category-name").focus();
  } else if (action === "cancel") {
    editingCategory = null;
    renderCategoryList();
  } else if (action === "delete") {
    if (data.categories.length === 1) return alert("분류는 하나 이상 있어야 합니다.");
    if (!confirm(`'${name}' 분류를 삭제할까요? 이미 적은 지출은 그대로 남습니다.`)) return;
    changeData((copy) => {
      copy.categories = copy.categories.filter((category) => category.name !== name);
    });
  }
});

// ---------- 고정비 ----------

function resetFixedForm() {
  editingFixedId = null;
  $("fixed-form").reset();
  $("fixed-form-title").textContent = "고정비 추가";
  $("fixed-actual-label").hidden = true;
  $("fixed-cancel").hidden = true;
}

$("fixed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = $("fixed-name").value.trim();
  const amount = parseAmount($("fixed-amount").value);
  if (name === "") return alert("이름을 입력해 주세요.");

  const saved = changeMonth((month) => {
    const item = month.fixed.find((fixed) => fixed.id === editingFixedId);
    if (item) {
      item.name = name;
      item.amount = amount;
      if (item.paid) item.actual = parseAmount($("fixed-actual").value);
    } else {
      month.fixed.push({ id: makeId(), name, amount, paid: false, actual: 0 });
    }
  });
  if (saved) resetFixedForm();
});

$("fixed-cancel").addEventListener("click", resetFixedForm);

$("fixed-list").addEventListener("change", (event) => {
  const checked = event.target.checked;
  const itemId = event.target.dataset.id;
  if (editingFixedId === itemId) resetFixedForm();
  const saved = changeMonth((month) => {
    const item = month.fixed.find((fixed) => fixed.id === itemId);
    item.paid = checked;
    item.actual = checked ? item.amount : 0; // 처음에는 계획대로 낸 것으로 기록
  });
  if (!saved) render(); // 저장 실패 시 체크 표시를 되돌립니다.
});

$("fixed-list").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const item = getMonth(data, currentMonth).fixed.find((fixed) => fixed.id === button.dataset.id);

  if (button.dataset.action === "edit") {
    editingFixedId = item.id;
    $("fixed-name").value = item.name;
    $("fixed-amount").value = formatNumber(item.amount);
    $("fixed-actual").value = formatNumber(item.actual);
    $("fixed-actual-label").hidden = !item.paid;
    $("fixed-form-title").textContent = "고정비 수정";
    $("fixed-cancel").hidden = false;
    window.scrollTo(0, 0);
  } else if (confirm(`${item.name} 항목을 이 달에서 삭제할까요?`)) {
    const deleted = changeMonth((month) => {
      month.fixed = month.fixed.filter((fixed) => fixed.id !== item.id);
    });
    if (deleted && editingFixedId === item.id) resetFixedForm();
  }
});

// ---------- 내보내기 / 가져오기 ----------

$("export-button").addEventListener("click", () => {
  const file = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `가계부-${toDateText(new Date())}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
});

$("import-button").addEventListener("click", () => $("import-file").click());

$("import-file").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  let imported = null;
  try {
    imported = updateOldCategories(JSON.parse(await file.text()));
  } catch (error) {
    console.error(error);
  }
  event.target.value = ""; // 같은 파일을 다시 고를 수 있게 비웁니다.

  if (!isValidData(imported)) return alert("가계부 백업 파일이 아니거나 내용이 잘못됐습니다. 기존 기록은 그대로입니다.");
  if (!confirm("지금 있는 기록을 모두 지우고 파일 내용으로 바꿀까요?")) return;
  if (saveData(imported)) {
    goToMonth(currentMonth);
    alert("가져왔습니다.");
  }
});

// 다른 탭에서 기록을 바꾸면 이 탭에도 반영합니다.
window.addEventListener("storage", (event) => {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  data = loadData();
  goToMonth(currentMonth);
});

goToMonth(currentMonth);
