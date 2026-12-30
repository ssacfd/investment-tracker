import * as XLSX from "@e965/xlsx";

const REQUIRED_MONTHLY_COLUMNS = [
  "month",
  "investment",
  "contribution",
  "value",
  "currency",
  "inr_per_eur",
  "country",
];
const REQUIRED_TRANSACTION_COLUMNS = [
  "date",
  "investment",
  "type",
  "amount",
  "currency",
  "inr_per_eur",
  "cost_basis",
];

function headerKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function dateParts(value) {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return { year: value.getUTCFullYear(), month: value.getUTCMonth() + 1, day: value.getUTCDate() };
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) return { year: parsed.y, month: parsed.m, day: parsed.d || 1 };
  }

  const text = String(value ?? "").trim();
  const iso = text.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?/);
  if (iso) return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3] || 1) };
  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) return { year: Number(slash[3]), month: Number(slash[1]), day: Number(slash[2]) };

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.valueOf())) {
    return { year: parsed.getUTCFullYear(), month: parsed.getUTCMonth() + 1, day: parsed.getUTCDate() };
  }
  return null;
}

function normalizedMonth(value) {
  const parts = dateParts(value);
  if (!parts || parts.month < 1 || parts.month > 12) return null;
  return `${parts.year}-${String(parts.month).padStart(2, "0")}`;
}

function normalizedDate(value) {
  const parts = dateParts(value);
  if (!parts || parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31) return null;
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function endOfMonth(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
}

function readTable(sheet) {
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true, blankrows: false });
  if (!rows.length) return { headers: [], rows: [] };
  const headers = rows[0].map(headerKey);
  return {
    headers,
    rows: rows.slice(1).map((cells, index) => {
      const record = {};
      headers.forEach((header, column) => {
        if (header) record[header] = cells[column] ?? "";
      });
      return { record, rowNumber: index + 2 };
    }).filter(({ record }) => Object.values(record).some((value) => String(value).trim() !== "")),
  };
}

function validateColumns(table, required, sheetName) {
  const missing = required.filter((column) => !table.headers.includes(column));
  if (missing.length) {
    throw new Error(`${sheetName} sheet is missing columns: ${missing.join(", ")}.`);
  }
}

function text(value) {
  return String(value ?? "").trim();
}

function positiveNumber(value, label, rowNumber, { allowZero = true } = {}) {
  const enteredValue = String(value ?? "").trim();
  if (!enteredValue) throw new Error(`Row ${rowNumber}: ${label} is required.`);
  const parsed = typeof value === "number" ? value : Number(enteredValue.replace(/,/g, ""));
  if (!Number.isFinite(parsed) || (allowZero ? parsed < 0 : parsed <= 0)) {
    throw new Error(`Row ${rowNumber}: ${label} must be ${allowZero ? "zero or greater" : "greater than zero"}.`);
  }
  return parsed;
}

function currencyAndRate(record, rowNumber) {
  const currency = text(record.currency).toUpperCase();
  if (!["EUR", "INR"].includes(currency)) {
    throw new Error(`Row ${rowNumber}: currency must be EUR or INR.`);
  }
  const rate = record.inr_per_eur === "" || record.inr_per_eur == null
    ? (currency === "EUR" ? 1 : NaN)
    : positiveNumber(record.inr_per_eur, "INR per EUR rate", rowNumber, { allowZero: false });
  if (currency === "INR" && !Number.isFinite(rate)) {
    throw new Error(`Row ${rowNumber}: enter the INR per EUR exchange rate for INR amounts.`);
  }
  return { currency, inrPerEur: rate };
}

export function parseWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  const monthlySheetName = workbook.SheetNames.find((name) => name.trim().toLowerCase() === "monthly");
  if (!monthlySheetName) {
    throw new Error('Workbook must contain a "Monthly" sheet. Download the template for the required columns.');
  }
  const monthlyTable = readTable(workbook.Sheets[monthlySheetName]);
  validateColumns(monthlyTable, REQUIRED_MONTHLY_COLUMNS, "Monthly");

  const monthly = [];
  const seenSnapshots = new Set();
  const investmentNames = new Map();
  const contributionByInvestment = new Map();
  const latestMonthByInvestment = new Map();
  for (const { record, rowNumber } of monthlyTable.rows) {
    const month = normalizedMonth(record.month);
    const enteredInvestment = text(record.investment);
    let investment = enteredInvestment;
    if (!month) throw new Error(`Monthly row ${rowNumber}: enter a valid month or date.`);
    if (!investment) throw new Error(`Monthly row ${rowNumber}: investment name is required.`);
    const investmentKey = investment.toLocaleLowerCase();
    investment = investmentNames.get(investmentKey) ?? investment;
    investmentNames.set(investmentKey, investment);
    const key = `${month}\u0000${investment.toLocaleLowerCase()}`;
    if (seenSnapshots.has(key)) {
      throw new Error(`Monthly row ${rowNumber}: ${investment} already has a snapshot for ${month}.`);
    }
    seenSnapshots.add(key);
    const { currency, inrPerEur } = currencyAndRate(record, rowNumber);
    const contribution = positiveNumber(record.contribution, "contribution", rowNumber);
    monthly.push({
      month,
      investment,
      contribution,
      value: positiveNumber(record.value, "current value", rowNumber),
      currency,
      inrPerEur,
      country: text(record.country) || "Unallocated",
    });
    const contributionEur = currency === "INR" ? contribution / inrPerEur : contribution;
    contributionByInvestment.set(investment, (contributionByInvestment.get(investment) ?? 0) + contributionEur);
    const previousMonth = latestMonthByInvestment.get(investment);
    if (!previousMonth || month > previousMonth) latestMonthByInvestment.set(investment, month);
  }
  if (!monthly.length) throw new Error("Monthly sheet has no investment rows.");

  const transactionSheetName = workbook.SheetNames.find((name) => name.trim().toLowerCase() === "transactions");
  const transactions = [];
  if (transactionSheetName) {
    const transactionTable = readTable(workbook.Sheets[transactionSheetName]);
    validateColumns(transactionTable, REQUIRED_TRANSACTION_COLUMNS, "Transactions");
    for (const { record, rowNumber } of transactionTable.rows) {
      const date = normalizedDate(record.date);
      const enteredInvestment = text(record.investment);
      const investment = investmentNames.get(enteredInvestment.toLocaleLowerCase());
      const type = text(record.type).toLowerCase();
      if (!date) throw new Error(`Transactions row ${rowNumber}: enter a valid date.`);
      if (!enteredInvestment) throw new Error(`Transactions row ${rowNumber}: investment name is required.`);
      if (!investment) throw new Error(`Transactions row ${rowNumber}: ${enteredInvestment} has no matching Monthly investment.`);
      if (!["sale", "withdrawal"].includes(type)) {
        throw new Error(`Transactions row ${rowNumber}: type must be sale or withdrawal.`);
      }
      if (date > endOfMonth(latestMonthByInvestment.get(investment))) {
        throw new Error(`Transactions row ${rowNumber}: add a Monthly snapshot for ${investment} on or after this transaction date.`);
      }
      const { currency, inrPerEur } = currencyAndRate(record, rowNumber);
      const amount = positiveNumber(record.amount, "amount", rowNumber, { allowZero: false });
      const costBasis = type === "sale"
        ? positiveNumber(record.cost_basis, "cost basis sold", rowNumber)
        : 0;
      transactions.push({ date, investment, type, amount, currency, inrPerEur, costBasis });
    }
  }

  const saleCostBasis = new Map();
  for (const transaction of transactions) {
    if (transaction.type !== "sale") continue;
    const costBasisEur = transaction.currency === "INR"
      ? transaction.costBasis / transaction.inrPerEur
      : transaction.costBasis;
    saleCostBasis.set(transaction.investment, (saleCostBasis.get(transaction.investment) ?? 0) + costBasisEur);
  }
  for (const [investment, costBasisEur] of saleCostBasis) {
    if (costBasisEur > (contributionByInvestment.get(investment) ?? 0) + 0.005) {
      throw new Error(`Sales for ${investment} have more cost basis than recorded contributions. Include its full contribution history or check the sale cost basis.`);
    }
  }

  return { monthly, transactions };
}

export function downloadTemplate() {
  const workbook = XLSX.utils.book_new();
  const instructionRows = [
    "Local Investment Tracker — workbook template",
    "Keep all amounts in the currency specified on each row. Importing replaces the portfolio currently saved in this browser.",
    "Monthly: one row per investment per month. Contribution is new money invested that month, not cumulative invested-to-date.",
    "If your current sheets have investment types in columns, reshape them into one row per investment per month in this template.",
    "For INR rows, enter the monthly INR amount equal to 1 EUR. For EUR rows, leave the rate blank or use 1.",
    "Country may be blank; blank countries are reported as Unallocated.",
    "Transactions: use sale for sold holdings and enter cost_basis in the same currency as proceeds. Use withdrawal for money removed from the portfolio.",
    "Record the cost basis sold for each sale. A sale's realised profit is amount minus cost_basis.",
    "A sale is an internal portfolio event for portfolio XIRR. Record money actually taken out as a withdrawal.",
    "Transactions must be dated on or before that investment's latest Monthly snapshot.",
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(instructionRows.map((text) => [text])), "Read Me");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["month", "investment", "contribution", "value", "currency", "inr_per_eur", "country"],
  ]), "Monthly");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ["date", "investment", "type", "amount", "currency", "inr_per_eur", "cost_basis"],
  ]), "Transactions");
  XLSX.writeFile(workbook, "investment-tracker-template.xlsx");
}
