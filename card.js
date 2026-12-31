// 카드사 엑셀의 내용을 지출로 바꾸는 파일입니다. 화면(HTML)은 건드리지 않습니다.

// 카드사마다 다른 제목 줄의 칸 이름입니다. 새 카드사는 여기에 추가합니다.
const CARD_COMPANIES = {
  hyundai: {
    name: "현대카드",
    columns: {
      date: "이용일",
      merchant: "이용가맹점",
      amount: "이용금액",      // 처음 결제한 금액
      installment: "할부/회차",
      charged: "결제원금",     // 이번 달 청구 금액. 부분 취소한 금액은 이미 빠져 있습니다
      fee: "수수료(이자)",
    },
  },
};

function removeSpaces(value) {
  return String(value ?? "").replace(/\s/g, "");
}

// "2026년 12월 29일", "2026-12-29", 엑셀 날짜 숫자 → "2026-12-29". 날짜가 아니면 null
function readCardDate(value) {
  let text = "";
  if (typeof value === "number") {
    // 엑셀은 날짜를 1899-12-30부터 센 날수로 저장합니다.
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    if (!Number.isNaN(date.getTime())) text = date.toISOString().slice(0, 10);
  } else {
    const match = removeSpaces(value).match(/^(\d{4})[년.\/-](\d{1,2})[월.\/-](\d{1,2})[일.]?$/);
    if (match) text = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  }
  return isDateText(text) ? text : null;
}

// "-29,900" → -29900. 금액이 아니면 null
function readCardAmount(value) {
  const text = removeSpaces(value).replace(/,|원$/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const amount = Math.trunc(Number(text));
  return isAmount(Math.abs(amount)) ? amount : null;
}

// 할부 회차를 "3/3"처럼 돌려줍니다. 일시불이면 "", 회차를 알 수 없는 할부면 "할부"
function readInstallment(value) {
  if (typeof value === "number" && value > 366) {
    // 엑셀이 "3/3"을 3월 3일로 바꿔 저장한 경우입니다.
    const [, month, day] = readCardDate(value).split("-").map(Number);
    return `${month}/${day}`;
  }
  const text = removeSpaces(value);
  if (["", "-", "0", "일시불"].includes(text)) return "";
  return /^\d+\/\d+$/.test(text) ? text : "할부";
}

// 제목의 "2027년 01월 이용대금명세서" → "2027-01". 없으면 null
function readBillMonth(rows) {
  for (const cell of rows.flat()) {
    const match = removeSpaces(cell).match(/(\d{4})년(\d{1,2})월(이용대금|명세|청구|결제)/);
    if (match) return `${match[1]}-${match[2].padStart(2, "0")}`;
  }
  return null;
}

// 할부금이 나가는 달. 명세서의 달을 모르면 결제한 달부터 회차만큼 셉니다.
function findInstallmentMonth(billMonth, date, installment) {
  return billMonth || moveMonth(date.slice(0, 7), (parseInt(installment, 10) || 1) - 1);
}

// 엑셀의 줄들을 읽어 지출(items), 취소(canceled), 못 읽은 줄 수(unreadable)로 나눕니다.
// 제목 줄을 찾지 못하면 다른 카드사의 양식이므로 null을 돌려줍니다.
function readCardRows(rows, companyId) {
  const { columns } = CARD_COMPANIES[companyId];
  const names = Object.values(columns);
  const headerIndex = rows.findIndex((row) => {
    const cells = row.map(removeSpaces);
    return names.every((name) => cells.includes(name));
  });
  if (headerIndex === -1) return null;

  const header = rows[headerIndex].map(removeSpaces);
  const billMonth = readBillMonth(rows.slice(0, headerIndex));
  const result = { items: [], canceled: [], unreadable: 0 };

  rows.slice(headerIndex + 1).forEach((row) => {
    const cell = (key) => row[header.indexOf(columns[key])];
    const merchant = String(cell("merchant") ?? "").trim().replace(/\s+/g, " ");
    const date = readCardDate(cell("date"));
    if (date === null) {
      // 소계, 합계, 빈 줄은 거래가 아닙니다.
      const isTransaction = merchant !== "" && !/소계|합계/.test(removeSpaces(merchant)) &&
        removeSpaces(merchant) !== columns.merchant;
      if (isTransaction) result.unreadable += 1;
      return;
    }

    const amount = readCardAmount(cell("amount"));
    const charged = readCardAmount(cell("charged"));
    if (merchant === "" || amount === null || charged === null) {
      result.unreadable += 1;
      return;
    }
    if (amount <= 0 || charged <= 0) {
      result.canceled.push({ date, merchant, amount, charged });
      return;
    }

    const card = { company: companyId, date, merchant, amount }; // 다시 올렸을 때 같은 거래인지 확인하는 정보
    const installment = readInstallment(cell("installment"));
    if (installment === "") {
      // 일시불은 결제한 날에, 취소한 금액을 뺀 청구 금액으로 적습니다.
      const notes = charged === amount ? [] : [`이용금액 ${formatWon(amount)} 중 청구된 금액`];
      result.items.push({ date, merchant, notes, amount: charged, card });
      return;
    }

    // 할부는 돈이 나가는 달의 1일에, 이번 회차 금액(수수료 포함)만 적습니다.
    const month = findInstallmentMonth(billMonth, date, installment);
    const fee = Math.max(readCardAmount(cell("fee")) || 0, 0);
    const round = installment === "할부" ? month : installment;
    const notes = [`할부${installment === "할부" ? "" : " " + installment} · ${date} 결제 · 전체 ${formatWon(amount)}`];
    if (fee > 0) notes.push(`수수료 ${formatWon(fee)} 포함`);
    result.items.push({ date: month + "-01", merchant, notes, amount: charged + fee, card: { ...card, round } });
  });
  return result;
}

// 할부는 회차까지 같아야 같은 내역입니다. 회차 없이 저장한 것은 전체 금액을 이미 적은 것으로 봅니다.
function isSameCard(saved, card) {
  return saved.company === card.company && saved.date === card.date &&
    saved.merchant === card.merchant && saved.amount === card.amount &&
    (saved.round === undefined || saved.round === card.round);
}

// 이미 저장한 거래를 표시하고, 전에 고른 분류를 채웁니다.
function prepareCardItems(items, data) {
  const names = data.categories.map((category) => category.name);
  const defaultCategory = names.includes("기타") ? "기타" : names[0];
  const fromCard = data.expenses.filter((expense) => expense.card);
  const remaining = [...fromCard];

  return items.map((item) => {
    // 같은 날 같은 가게에서 같은 금액을 두 번 쓸 수도 있으므로 한 건씩 짝을 맞춥니다.
    const index = remaining.findIndex((expense) => isSameCard(expense.card, item.card));
    const isDuplicate = index !== -1;
    if (isDuplicate) remaining.splice(index, 1);

    const isTypedAlready = !isDuplicate && data.expenses.some((expense) =>
      !expense.card && expense.date === item.date && expense.amount === item.amount);
    const last = fromCard.findLast((expense) =>
      expense.card.merchant === item.merchant && names.includes(expense.category));

    const notes = [...item.notes];
    if (isDuplicate) notes.push("이미 올린 내역이라 제외했어요");
    if (isTypedAlready) notes.push("같은 날 같은 금액의 지출이 이미 있어요");
    return {
      date: item.date,
      amount: item.amount,
      category: last ? last.category : defaultCategory,
      memo: item.merchant.slice(0, 50),
      card: item.card,
      notes, isDuplicate,
    };
  });
}
