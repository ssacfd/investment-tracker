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
const DEFAULT_COLUMN_MAPPING = {
  eurColumns: Array.from({ length: 10 }, (_, index) => index + 1),
  inrColumns: Array.from({ length: 17 }, (_, index) => index + 11),
  rateColumn: 30,
};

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
  const namedMonth = text.match(/^([a-z]{3,9})[\s./_-]*(\d{4})$/i);
  if (namedMonth) {
    const parsed = new Date(`${namedMonth[1]} 1, ${namedMonth[2]} UTC`);
    if (!Number.isNaN(parsed.valueOf())) {
      return { year: parsed.getUTCFullYear(), month: parsed.getUTCMonth() + 1, day: 1 };
    }
  }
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
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  if (
    date.getUTCFullYear() !== parts.year
    || date.getUTCMonth() !== parts.month - 1
    || date.getUTCDate() !== parts.day
  ) return null;
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function endOfMonth(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
}

function columnLetter(index) {
  let number = index + 1;
  let label = "";
  while (number > 0) {
    const remainder = (number - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    number = Math.floor((number - 1) / 26);
  }
  return label;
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

function matrixAmount(value, label, rowNumber) {
  return text(value) === "" ? 0 : positiveNumber(value, label, rowNumber);
}

function signedMatrixAmount(value, label, rowNumber) {
  if (text(value) === "") return 0;
  const parsed = typeof value === "number" ? value : Number(text(value).replace(/,/g, ""));
  if (!Number.isFinite(parsed)) throw new Error(`Row ${rowNumber}: ${label} must be a number.`);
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

function parseLegacyWorkbook(workbook) {
  const monthlySheetName = workbook.SheetNames.find((name) => name.trim().toLowerCase() === "monthly");
  if (!monthlySheetName) {
    throw new Error('Workbook must contain a "Monthly" sheet. Download the template for the required columns.');
  }
  const monthlyTable = readTable(workbook.Sheets[monthlySheetName]);
  validateColumns(monthlyTable, REQUIRED_MONTHLY_COLUMNS, "Monthly");

  const monthly = [];
  const seenSnapshots = new Set();
  const investmentNames = new Map();
  const currencyByInvestment = new Map();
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
    const existingCurrency = currencyByInvestment.get(investment);
    if (existingCurrency && existingCurrency !== currency) {
      throw new Error(`Monthly row ${rowNumber}: ${investment} must use the same currency for every monthly row.`);
    }
    currencyByInvestment.set(investment, currency);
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
      const { currency, inrPerEur } = currencyAndRate(record, rowNumber);
      if (currency !== currencyByInvestment.get(investment)) {
        throw new Error(`Transactions row ${rowNumber}: ${investment} transactions must use the same currency as its Monthly rows.`);
      }
      if (date > endOfMonth(latestMonthByInvestment.get(investment))) {
        throw new Error(`Transactions row ${rowNumber}: add a Monthly snapshot for ${investment} on or after this transaction date.`);
      }
      const amount = positiveNumber(record.amount, "amount", rowNumber, { allowZero: false });
      const costBasis = type === "sale"
        ? positiveNumber(record.cost_basis, "cost basis sold", rowNumber)
        : 0;
      transactions.push({
        date,
        investment,
        type,
        amount,
        originalAmount: amount,
        originalCurrency: currency,
        currency,
        inrPerEur,
        costBasis,
        originalCostBasis: costBasis,
      });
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

function sheetNamed(workbook, names) {
  const targets = new Set(names.map((name) => name.toLowerCase()));
  const name = workbook.SheetNames.find((entry) => targets.has(entry.trim().toLowerCase()));
  return name ? workbook.Sheets[name] : null;
}

export function getWorkbookColumnOptions(buffer) {
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  const sheet = sheetNamed(workbook, ["Summary_Invested"]);
  if (!sheet) return null;
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true, blankrows: true });
  const headers = rows[0] ?? [];
  const selectableIndices = new Set([
    ...DEFAULT_COLUMN_MAPPING.eurColumns,
    ...DEFAULT_COLUMN_MAPPING.inrColumns,
    DEFAULT_COLUMN_MAPPING.rateColumn,
    ...headers.map((header, index) => text(header) ? index : -1).filter((index) => index > 0),
  ]);
  const columns = [...selectableIndices].sort((a, b) => a - b).map((index) => ({
    index,
    letter: columnLetter(index),
    name: text(headers[index]) || "(blank header)",
  }));
  return {
    columns,
    defaults: {
      eurColumns: [...DEFAULT_COLUMN_MAPPING.eurColumns],
      inrColumns: [...DEFAULT_COLUMN_MAPPING.inrColumns],
      rateColumn: DEFAULT_COLUMN_MAPPING.rateColumn,
    },
  };
}

function normalizeColumnMapping(mapping) {
  const selected = mapping ?? DEFAULT_COLUMN_MAPPING;
  if (!Array.isArray(selected.eurColumns) || !Array.isArray(selected.inrColumns)) {
    throw new Error("Select the EUR and INR amount columns.");
  }
  const eurColumns = selected.eurColumns;
  const inrColumns = selected.inrColumns;
  const allAmountColumns = [...eurColumns, ...inrColumns];
  if (allAmountColumns.length === 0) throw new Error("Select at least one EUR or INR amount column.");
  if (allAmountColumns.some((index) => !Number.isInteger(index) || index < 1)) {
    throw new Error("Amount columns must be selected from columns B onward.");
  }
  if (new Set(eurColumns).size !== eurColumns.length || new Set(inrColumns).size !== inrColumns.length) {
    throw new Error("A column cannot be selected more than once for the same currency.");
  }
  if (eurColumns.some((index) => inrColumns.includes(index))) {
    throw new Error("A column cannot be selected for both EUR and INR amounts.");
  }
  if (!Number.isInteger(selected.rateColumn) || selected.rateColumn < 1) {
    throw new Error("Select the column containing the INR-per-EUR exchange rate.");
  }
  if (allAmountColumns.includes(selected.rateColumn)) {
    throw new Error("The exchange-rate column cannot also be an EUR or INR amount column.");
  }
  return { eurColumns, inrColumns, rateColumn: selected.rateColumn };
}

function readWideSheet(sheet, sheetName, columnMapping, { optional = false, allowNegativeAmounts = false } = {}) {
  if (!sheet) return null;
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true, blankrows: true });
  if (rows.length < 2 && !optional) throw new Error(`${sheetName} sheet needs a header row and at least one month of data.`);

  const headers = rows[0] ?? [];
  const investments = [];
  const seen = new Set();
  for (const [currency, columns] of [["EUR", columnMapping.eurColumns], ["INR", columnMapping.inrColumns]]) {
    for (const column of columns) {
      const name = text(headers[column]);
      if (!name) continue;
      const key = `${currency}\u0000${name.toLocaleLowerCase()}`;
      if (seen.has(key)) throw new Error(`${sheetName} has duplicate ${currency} investment header "${name}".`);
      seen.add(key);
      investments.push({ name, key, currency, column });
    }
  }
  investments.sort((a, b) => a.column - b.column);
  if (!investments.length) {
    throw new Error(`${sheetName} has no investment names in the selected EUR or INR columns.`);
  }

  const months = new Map();
  for (let index = 1; index < rows.length; index += 1) {
    const cells = rows[index] ?? [];
    if (cells.every((cell) => text(cell) === "")) continue;
    const month = normalizedMonth(cells[0]);
    if (!month) throw new Error(`${sheetName} row ${index + 1}: enter a valid month in column A.`);
    if (months.has(month)) throw new Error(`${sheetName} row ${index + 1}: ${month} appears more than once.`);
    const exchangeValue = cells[columnMapping.rateColumn];
    const inrPerEur = exchangeValue === "" || exchangeValue == null
      ? NaN
      : positiveNumber(exchangeValue, `INR per EUR exchange rate (column ${columnLetter(columnMapping.rateColumn)})`, index + 1, { allowZero: false });
    const entered = new Set();
    const values = new Map();
    for (const investment of investments) {
      if (text(cells[investment.column]) !== "") entered.add(investment.key);
      values.set(investment.key, (allowNegativeAmounts ? signedMatrixAmount : matrixAmount)(
        cells[investment.column],
        `${investment.name} amount`,
        index + 1,
      ));
    }
    if (investments.some((investment) => (
      investment.currency === "INR" && values.get(investment.key) !== 0
    )) && !Number.isFinite(inrPerEur)) {
      throw new Error(`${sheetName} row ${index + 1}: enter the INR per EUR exchange rate in column ${columnLetter(columnMapping.rateColumn)}.`);
    }
    months.set(month, { month, inrPerEur, values, entered });
  }
  if (!months.size && !optional) throw new Error(`${sheetName} sheet has no month rows.`);
  return { investments, months };
}

function checkMatchingInvestments(expected, actual, sheetName) {
  if (!actual) return;
  const expectedHeaders = expected.investments.map(({ column, key }) => `${column}:${key}`).sort();
  const actualHeaders = actual.investments.map(({ column, key }) => `${column}:${key}`).sort();
  if (expectedHeaders.length !== actualHeaders.length || expectedHeaders.some((value, index) => value !== actualHeaders[index])) {
    throw new Error(`${sheetName} must use the same investment names in the same columns as Summary_Invested.`);
  }
}

function eurAmount(amount, currency, inrPerEur) {
  if (amount === 0) return 0;
  return currency === "INR" ? amount / inrPerEur : amount;
}

function isCashInvestment(investment) {
  return investment.name.toLocaleLowerCase() === "cash";
}

function countryExposure(investment) {
  if (investment.currency === "INR") {
    return { weights: [{ country: "India", weight: 100 }], reference: "INR-denominated holding assumed to be India" };
  }
  const name = investment.name.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (name.includes("emergingmarket") || name.includes("msciem")) {
    return {
      weights: [
        { country: "Taiwan", weight: 27.2 },
        { country: "China", weight: 20.28 },
        { country: "South Korea", weight: 18.14 },
        { country: "India", weight: 13.87 },
        { country: "Brazil", weight: 4.09 },
        { country: "Other emerging markets", weight: 16.42 },
      ],
      reference: "MSCI Emerging Markets Index factsheet (Nov 2026)",
      url: "https://www.msci.com/documents/10199/255599/msci-emerging-markets-index-usd-net.pdf",
    };
  }
  if (name.includes("msciexusa") || name.includes("worldexusa")) {
    return {
      weights: [
        { country: "Japan", weight: 20.89 },
        { country: "United Kingdom", weight: 12.96 },
        { country: "Canada", weight: 12.6 },
        { country: "Switzerland", weight: 8.71 },
        { country: "France", weight: 8.42 },
        { country: "Other developed markets", weight: 36.42 },
      ],
      reference: "MSCI World ex USA Index factsheet",
      url: "https://www.msci.com/documents/10199/255599/msci-world-ex-usa-index-net.pdf",
    };
  }
  if (name.includes("msciworld")) {
    return {
      weights: [
        { country: "United States", weight: 72.85 },
        { country: "Japan", weight: 5.67 },
        { country: "United Kingdom", weight: 3.52 },
        { country: "Canada", weight: 3.42 },
        { country: "Switzerland", weight: 2.37 },
        { country: "Other developed markets", weight: 12.17 },
      ],
      reference: "MSCI World Index factsheet (Jun 2026)",
      url: "https://www.msci.com/documents/10199/255599/msci-world-index.pdf?t=jun2026cache",
    };
  }
  if (name.includes("sp500") || name.includes("sandp500")) {
    return { weights: [{ country: "United States", weight: 100 }], reference: "S&P 500 index assumed" };
  }
  return { weights: [{ country: "Unallocated", weight: 100 }], reference: null };
}

function parseWideWorkbook(workbook, selectedColumnMapping) {
  const columnMapping = normalizeColumnMapping(selectedColumnMapping);
  const invested = readWideSheet(sheetNamed(workbook, ["Summary_Invested"]), "Summary_Invested", columnMapping);
  const current = readWideSheet(sheetNamed(workbook, ["Current_Value"]), "Current_Value", columnMapping);
  if (!invested || !current) {
    throw new Error('Workbook must contain "Summary_Invested" and "Current_Value" sheets.');
  }
  checkMatchingInvestments(invested, current, "Current_Value");

  const withdrawalsSheet = sheetNamed(workbook, ["withdrawls", "withdrawals"]);
  const saleCostBasisSheet = sheetNamed(workbook, ["Sale_Cost_Basis"]);
  const incomeFeesSheet = sheetNamed(workbook, ["Income_Fees"]);
  const reinvestedSheet = sheetNamed(workbook, ["Profits_Reinvested", "Reinvested"]);
  const withdrawals = readWideSheet(withdrawalsSheet, "withdrawls", columnMapping, { optional: true });
  const saleCostBasis = readWideSheet(saleCostBasisSheet, "Sale_Cost_Basis", columnMapping, { optional: true });
  const incomeFees = readWideSheet(incomeFeesSheet, "Income_Fees", columnMapping, { optional: true, allowNegativeAmounts: true });
  const reinvestedSheetName = reinvestedSheet
    ? workbook.SheetNames.find((name) => workbook.Sheets[name] === reinvestedSheet) ?? "Profits_Reinvested"
    : "Profits_Reinvested";
  const reinvested = readWideSheet(reinvestedSheet, reinvestedSheetName, columnMapping, { optional: true });
  checkMatchingInvestments(invested, withdrawals, "withdrawls");
  checkMatchingInvestments(invested, saleCostBasis, "Sale_Cost_Basis");
  checkMatchingInvestments(invested, incomeFees, "Income_Fees");
  checkMatchingInvestments(invested, reinvested, "Profits_Reinvested");

  if (reinvested) {
    for (const [month, row] of reinvested.months) {
      const investedRow = invested.months.get(month);
      for (const investment of reinvested.investments) {
        if (isCashInvestment(investment)) continue;
        const amount = row.values.get(investment.key);
        const contribution = investedRow?.values.get(investment.key) ?? 0;
        if (amount > contribution + 0.005) {
          throw new Error(`Profit reinvested for ${investment.name} in ${month} exceeds Summary_Invested.`);
        }
      }
    }
  }

  const namesByKey = new Map();
  const duplicateNames = new Set();
  for (const investment of invested.investments) {
    if ([...namesByKey.values()].some((name) => name.toLocaleLowerCase() === investment.name.toLocaleLowerCase())) {
      duplicateNames.add(investment.name.toLocaleLowerCase());
    }
    namesByKey.set(investment.key, investment.name);
  }
  const displayName = (investment) => duplicateNames.has(investment.name.toLocaleLowerCase())
    ? `${investment.name} (${investment.currency})`
    : investment.name;
  const latestValuationDateByInvestment = new Map();
  for (const month of current.months.keys()) {
    const date = endOfMonth(month);
    for (const investment of current.investments) {
      const name = displayName(investment);
      const previousDate = latestValuationDateByInvestment.get(name);
      if (!previousDate || date > previousDate) latestValuationDateByInvestment.set(name, date);
    }
  }

  const monthly = [];
  const contributionUnitsByInvestment = new Map();
  const cashInvestments = current.investments.filter(isCashInvestment);
  const latestCashMonth = [...current.months.keys()].sort().at(-1);
  const cashRow = latestCashMonth ? current.months.get(latestCashMonth) : null;
  const cashBalanceEur = cashRow
    ? cashInvestments.reduce((sum, investment) => sum + eurAmount(
      cashRow.values.get(investment.key) ?? 0,
      investment.currency,
      cashRow.inrPerEur,
    ), 0)
    : 0;
  for (const [month, currentRow] of current.months) {
    const investedRow = invested.months.get(month);
    for (const investment of invested.investments) {
      if (isCashInvestment(investment)) continue;
      const contributionAmount = investedRow?.values.get(investment.key) ?? 0;
      const reinvestedRow = reinvested?.months.get(month);
      const reinvestedAmount = Math.min(reinvestedRow?.values.get(investment.key) ?? 0, contributionAmount);
      const contributionEur = investedRow
        ? eurAmount(contributionAmount, investment.currency, investedRow.inrPerEur)
        : 0;
      const reinvestedContributionEur = reinvestedRow
        ? eurAmount(reinvestedAmount, investment.currency, investedRow?.inrPerEur)
        : 0;
      const {
        weights: countryWeights,
        reference: countryReference,
        url: countryReferenceUrl,
      } = countryExposure(investment);
      const name = displayName(investment);
      monthly.push({
        month,
        investment: name,
        contribution: contributionEur,
        reinvestedContribution: reinvestedContributionEur,
        originalCurrency: investment.currency,
        originalContribution: contributionAmount,
        originalReinvestedContribution: reinvestedAmount,
        originalInrPerEur: investment.currency === "INR"
          ? Number.isFinite(currentRow.inrPerEur)
            ? currentRow.inrPerEur
            : Number.isFinite(investedRow?.inrPerEur) ? investedRow.inrPerEur : null
          : null,
        value: eurAmount(
          currentRow.values.get(investment.key),
          investment.currency,
          currentRow.inrPerEur,
        ),
        originalValue: currentRow.values.get(investment.key),
        currency: "EUR",
        inrPerEur: 1,
        country: countryWeights.length === 1 ? countryWeights[0].country : "Multiple countries",
        countryWeights,
        countryReference,
        countryReferenceUrl,
      });
      contributionUnitsByInvestment.set(
        name,
        (contributionUnitsByInvestment.get(name) ?? 0) + contributionAmount,
      );
    }
  }
  for (const [month, investedRow] of invested.months) {
    if (current.months.has(month)) continue;
    for (const investment of invested.investments) {
      if (isCashInvestment(investment)) continue;
      const contributionAmount = investedRow.values.get(investment.key);
      const reinvestedRow = reinvested?.months.get(month);
      const reinvestedAmount = Math.min(reinvestedRow?.values.get(investment.key) ?? 0, contributionAmount);
      const { weights: countryWeights, reference: countryReference, url: countryReferenceUrl } = countryExposure(investment);
      const name = displayName(investment);
      monthly.push({
        month,
        investment: name,
        contribution: eurAmount(contributionAmount, investment.currency, investedRow.inrPerEur),
        reinvestedContribution: reinvestedRow
          ? eurAmount(reinvestedAmount, investment.currency, investedRow.inrPerEur)
          : 0,
        originalCurrency: investment.currency,
        originalContribution: contributionAmount,
        originalReinvestedContribution: reinvestedAmount,
        originalInrPerEur: investment.currency === "INR" ? investedRow.inrPerEur : null,
        value: null,
        originalValue: null,
        hasValue: false,
        currency: "EUR",
        inrPerEur: 1,
        country: countryWeights.length === 1 ? countryWeights[0].country : "Multiple countries",
        countryWeights,
        countryReference,
        countryReferenceUrl,
      });
      contributionUnitsByInvestment.set(
        name,
        (contributionUnitsByInvestment.get(name) ?? 0) + contributionAmount,
      );
    }
  }

  const transactions = [];
  const soldBasisUnitsByInvestment = new Map();
  if (withdrawals) {
    for (const [month, row] of withdrawals.months) {
      const monthEnd = endOfMonth(month);
      for (const investment of withdrawals.investments) {
        if (isCashInvestment(investment)) continue;
        const amount = row.values.get(investment.key);
        const costBasisRow = saleCostBasis?.months.get(month);
        const costBasis = costBasisRow?.values.get(investment.key);
        const name = displayName(investment);
        if (amount === 0) {
          if (costBasis > 0) {
            throw new Error(`Sale_Cost_Basis has a cost basis for ${name} in ${month}, but withdrawls has no sale proceeds.`);
          }
          continue;
        }
        if (costBasisRow?.entered.has(investment.key)) {
          soldBasisUnitsByInvestment.set(
            name,
            (soldBasisUnitsByInvestment.get(name) ?? 0) + costBasis,
          );
        }
        transactions.push({
          date: monthEnd,
          investment: name,
          type: "sale",
          amount: eurAmount(amount, investment.currency, row.inrPerEur),
          originalAmount: amount,
          originalCurrency: investment.currency,
          currency: "EUR",
          inrPerEur: 1,
          costBasis: costBasisRow?.entered.has(investment.key)
            ? eurAmount(costBasis, investment.currency, costBasisRow.inrPerEur)
            : null,
          originalCostBasis: costBasisRow?.entered.has(investment.key) ? costBasis : null,
        });
      }
    }
  }

  if (incomeFees) {
    for (const [month, row] of incomeFees.months) {
      for (const investment of incomeFees.investments) {
        if (isCashInvestment(investment)) continue;
        const amount = row.values.get(investment.key);
        if (amount === 0) continue;
        transactions.push({
          date: endOfMonth(month),
          investment: displayName(investment),
          type: amount > 0 ? "income" : "fee",
          amount: eurAmount(amount, investment.currency, row.inrPerEur),
          originalAmount: amount,
          originalCurrency: investment.currency,
          currency: "EUR",
          inrPerEur: 1,
          costBasis: null,
        });
      }
    }
  }

  for (const transaction of transactions) {
    if (transaction.date > latestValuationDateByInvestment.get(transaction.investment)) {
      throw new Error(`Add a Current_Value snapshot for ${transaction.investment} on or after ${transaction.date}.`);
    }
  }

  if (saleCostBasis) {
    for (const [month, row] of saleCostBasis.months) {
      for (const investment of saleCostBasis.investments) {
        if (isCashInvestment(investment)) continue;
        if (row.values.get(investment.key) > 0
          && (withdrawals?.months.get(month)?.values.get(investment.key) ?? 0) === 0) {
          throw new Error(`Sale_Cost_Basis has a cost basis for ${investment.name} in ${month}, but withdrawls has no sale proceeds.`);
        }
      }
    }
  }

  for (const [investment, basisUnits] of soldBasisUnitsByInvestment) {
    if (basisUnits > (contributionUnitsByInvestment.get(investment) ?? 0) + 0.005) {
      throw new Error(`Sale_Cost_Basis for ${investment} exceeds its recorded contributions in Summary_Invested.`);
    }
  }

  return { monthly, transactions, cashBalanceEur };
}

export function parseWorkbook(buffer, columnMapping) {
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
  if (sheetNamed(workbook, ["Summary_Invested"]) || sheetNamed(workbook, ["Current_Value"])) {
    return parseWideWorkbook(workbook, columnMapping);
  }
  return parseLegacyWorkbook(workbook);
}

export function downloadTemplate() {
  const workbook = XLSX.utils.book_new();
  const investmentHeaders = [
    "Month",
    ...Array.from({ length: 10 }, (_, index) => `EUR Investment ${index + 1}`),
    ...Array.from({ length: 17 }, (_, index) => `INR Investment ${index + 1}`),
    "Monthly Sum",
    "",
    "EUR to INR",
  ];
  const instructionRows = [
    "Local Investment Tracker — workbook template",
    "Required sheets: Summary_Invested and Current_Value. Optional sheets: withdrawls, Sale_Cost_Basis, Income_Fees, and Profits_Reinvested.",
    "Replace the example investment names in row 1 with the same names in the same columns on every sheet.",
    "Column A is the month. Columns B:K are EUR amounts; columns L:AB are INR amounts. Column AE is INR per EUR (1 EUR equals this many INR).",
    "INR values are divided by the row's AE exchange rate to convert them to EUR.",
    "A column named Cash is excluded from investment performance calculations and shown separately using the latest Current_Value balance.",
    "INR investments are shown in the dashboard table as both their original INR amounts and EUR equivalents.",
    "Summary_Invested contains all purchases for the month, including reinvested purchases, not cumulative totals. Current_Value contains that month's holding values.",
    "Profits_Reinvested marks only the profit portion included in each investment's Summary_Invested purchases. It may contain only months when profit is reinvested; missing months count as zero. Use the same investment columns and currency as Summary_Invested; EUR cost basis for reinvested purchases uses the matching Summary_Invested row's exchange rate.",
    "Profits_Reinvested is not compared with withdrawls or sale proceeds and does not change XIRR. Each amount cannot exceed the matching Summary_Invested purchase.",
    "In withdrawls, enter the full sale proceeds for each investment in the month it was sold.",
    "In Sale_Cost_Basis, enter the original cost of the part sold, in the same currency as that investment's column.",
    "Optional sheets can include only event months and do not need a matching Current_Value row for every event. Each sale, withdrawal, income, or fee must be on or before that investment's latest Current_Value snapshot.",
    "You may omit withdrawls, Sale_Cost_Basis, and Income_Fees. Without Sale_Cost_Basis, realised and unrealised profit are unavailable for investments with sales.",
    "In Income_Fees, enter dividends and interest as positive amounts and fees as negative amounts. The sheet uses the same monthly investment matrix and exchange-rate layout.",
    "Column AC (monthly sum) and AD are ignored. Country estimates use INR currency and recognized index investment names; other EUR investments are Unallocated.",
    "Importing a workbook replaces the portfolio currently saved in this browser.",
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(instructionRows.map((text) => [text])), "Read Me");
  const headerRow = [investmentHeaders];
  for (const sheetName of ["Summary_Invested", "Current_Value", "withdrawls", "Sale_Cost_Basis", "Income_Fees", "Profits_Reinvested"]) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(headerRow), sheetName);
  }
  XLSX.writeFile(workbook, "investment-tracker-template.xlsx");
}
