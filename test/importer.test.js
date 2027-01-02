import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "@e965/xlsx";
import { calculatePortfolio } from "../src/analytics.js";
import { getWorkbookColumnOptions, parseWorkbook } from "../src/importer.js";

function workbookBuffer(monthlyRows, transactionRows = []) {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(monthlyRows), "Monthly");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(transactionRows), "Transactions");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
}

function matrixSheet(investedRows, {
  eur = ["Euro fund"],
  inr = ["India ETF"],
  eurStart = 1,
  inrStart = 11,
  rateColumn = 30,
} = {}) {
  const width = Math.max(31, rateColumn + 1, eurStart + eur.length, inrStart + inr.length);
  const headers = Array(width).fill("");
  headers[0] = "Month";
  eur.forEach((name, index) => { headers[index + eurStart] = name; });
  inr.forEach((name, index) => { headers[index + inrStart] = name; });
  headers[28] = "Monthly Sum";
  headers[rateColumn] = "EUR to INR";
  const rows = [headers];
  for (const { month, eurAmounts = [], inrAmounts = [], rate = 90 } of investedRows) {
    const row = Array(width).fill("");
    row[0] = month;
    eurAmounts.forEach((amount, index) => { row[index + eurStart] = amount; });
    inrAmounts.forEach((amount, index) => { row[index + inrStart] = amount; });
    row[rateColumn] = rate;
    rows.push(row);
  }
  return XLSX.utils.aoa_to_sheet(rows);
}

function wideWorkbook({ includeSales = false, includeCostBasis = false, includeIncomeFees = false } = {}) {
  const workbook = XLSX.utils.book_new();
  const monthly = [
    { month: "2024-01", eurAmounts: [100], inrAmounts: [9000] },
    { month: "2024-02", eurAmounts: [50], inrAmounts: [0] },
  ];
  const values = [
    { month: "2024-01", eurAmounts: [120], inrAmounts: [9900] },
    { month: "2024-02", eurAmounts: [180], inrAmounts: [10800] },
  ];
  XLSX.utils.book_append_sheet(workbook, matrixSheet(monthly), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet(values), "Current_Value");
  if (includeSales) {
    XLSX.utils.book_append_sheet(workbook, matrixSheet([
      { month: "2024-01" },
      { month: "2024-02", eurAmounts: [30], inrAmounts: [1800] },
    ]), "withdrawls");
  }
  if (includeCostBasis) {
    XLSX.utils.book_append_sheet(workbook, matrixSheet([
      { month: "2024-01" },
      { month: "2024-02", eurAmounts: [20], inrAmounts: [1500] },
    ]), "Sale_Cost_Basis");
  }
  if (includeIncomeFees) {
    XLSX.utils.book_append_sheet(workbook, matrixSheet([
      { month: "2024-01" },
      { month: "2024-02", eurAmounts: [5], inrAmounts: [-900] },
    ]), "Income_Fees");
  }
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
}

const monthlyHeaders = ["month", "investment", "contribution", "value", "currency", "inr_per_eur", "country"];
const transactionHeaders = ["date", "investment", "type", "amount", "currency", "inr_per_eur", "cost_basis"];

test("imports monthly INR snapshots and sale cost basis", () => {
  const data = parseWorkbook(workbookBuffer([
    monthlyHeaders,
    ["2024-01", "India fund", 900, 990, "INR", 90, "India"],
    ["2024-02", "India fund", 0, 1000, "INR", 90, "India"],
  ], [
    transactionHeaders,
    ["2024-02-15", "India fund", "sale", 180, "INR", 90, 150],
  ]));

  assert.deepEqual(data.monthly[0], {
    month: "2024-01",
    investment: "India fund",
    contribution: 900,
    value: 990,
    currency: "INR",
    inrPerEur: 90,
    country: "India",
  });
  assert.equal(data.transactions[0].costBasis, 150);
});

test("rejects INR rows with no exchange rate", () => {
  assert.throws(() => parseWorkbook(workbookBuffer([
    monthlyHeaders,
    ["2024-01", "India fund", 900, 990, "INR", "", "India"],
  ])), /enter the INR per EUR exchange rate/);
});

test("rejects duplicate investment snapshots for the same month", () => {
  assert.throws(() => parseWorkbook(workbookBuffer([
    monthlyHeaders,
    ["2024-01", "India fund", 900, 990, "INR", 90, "India"],
    ["2024-01-31", "India fund", 0, 1000, "INR", 90, "India"],
  ])), /already has a snapshot/);
});

test("rejects transactions without a matching monthly investment", () => {
  assert.throws(() => parseWorkbook(workbookBuffer([
    monthlyHeaders,
    ["2024-01", "India fund", 900, 990, "INR", 90, "India"],
  ], [
    transactionHeaders,
    ["2024-01-15", "Unknown fund", "withdrawal", 10, "EUR", 1, ""],
  ])), /has no matching Monthly investment/);
});

test("rejects mixed currencies for one legacy investment", () => {
  assert.throws(() => parseWorkbook(workbookBuffer([
    monthlyHeaders,
    ["2024-01", "India fund", 100, 100, "EUR", 1, "India"],
    ["2024-02", "India fund", 9000, 9900, "INR", 90, "India"],
  ])), /must use the same currency for every monthly row/);
});

test("rejects legacy transactions whose currency differs from the investment", () => {
  assert.throws(() => parseWorkbook(workbookBuffer([
    monthlyHeaders,
    ["2024-01", "India fund", 9000, 9900, "INR", 90, "India"],
  ], [
    transactionHeaders,
    ["2024-01-15", "India fund", "sale", 10, "EUR", 1, 10],
  ])), /transactions must use the same currency as its Monthly rows/);
});

test("rejects impossible transaction calendar dates", () => {
  assert.throws(() => parseWorkbook(workbookBuffer([
    monthlyHeaders,
    ["2024-02", "Index fund", 100, 110, "EUR", 1, "Unallocated"],
  ], [
    transactionHeaders,
    ["2024-02-31", "Index fund", "sale", 10, "EUR", 1, 10],
  ])), /enter a valid date/);
});

test("imports the existing matrix workbook with only its two required sheets", () => {
  const data = parseWorkbook(wideWorkbook());
  assert.equal(data.monthly.length, 4);
  const india = data.monthly.find((row) => row.investment === "India ETF" && row.month === "2024-01");
  assert.equal(india.contribution, 100);
  assert.equal(india.value, 110);
  assert.equal(india.country, "India");
  const euro = data.monthly.find((row) => row.investment === "Euro fund" && row.month === "2024-02");
  assert.equal(euro.contribution, 50);
  assert.equal(euro.value, 180);
  const analysis = calculatePortfolio(data.monthly);
  const analyzedEuro = analysis.assets.find((asset) => asset.investment === "Euro fund");
  assert.equal(analyzedEuro.contributionEur, 150);
  assert.equal(analyzedEuro.valueEur, 180);
  assert.deepEqual(data.transactions, []);
});

test("uses a workbook-wide custom mapping for currency and exchange-rate columns", () => {
  const workbook = XLSX.utils.book_new();
  const layout = {
    eur: ["Euro fund"],
    inr: ["India ETF"],
    eurStart: 4,
    inrStart: 2,
    rateColumn: 6,
  };
  const row = { month: "2025-01", eurAmounts: [100], inrAmounts: [9000], rate: 90 };
  XLSX.utils.book_append_sheet(workbook, matrixSheet([row], layout), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { ...row, eurAmounts: [120], inrAmounts: [9900], rate: 100 },
  ], layout), "Current_Value");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-01", eurAmounts: [5], inrAmounts: [-900], rate: 90 },
  ], layout), "Income_Fees");

  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }), {
    eurColumns: [4],
    inrColumns: [2],
    rateColumn: 6,
  });

  const euro = data.monthly.find((item) => item.investment === "Euro fund");
  const india = data.monthly.find((item) => item.investment === "India ETF");
  assert.equal(euro.contribution, 100);
  assert.equal(india.contribution, 100);
  assert.equal(india.value, 99);
  assert.deepEqual(data.monthly.slice(0, 2).map((item) => item.investment), ["India ETF", "Euro fund"]);
  assert.equal(data.transactions.find((item) => item.type === "income").amount, 5);
  assert.equal(data.transactions.find((item) => item.type === "fee").amount, -10);
});

test("offers existing workbook columns as the default mapping", () => {
  const options = getWorkbookColumnOptions(wideWorkbook());

  assert.deepEqual(options.defaults, {
    eurColumns: Array.from({ length: 10 }, (_, index) => index + 1),
    inrColumns: Array.from({ length: 17 }, (_, index) => index + 11),
    rateColumn: 30,
  });
  assert.equal(options.columns.find(({ index }) => index === 30).letter, "AE");
});

test("keeps Cash out of investment calculations and preserves INR display values", () => {
  const workbook = XLSX.utils.book_new();
  const options = { eur: ["Euro fund"], inr: ["India ETF", "Cash"] };
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-01", eurAmounts: [100], inrAmounts: [9000, 9000], rate: 90 },
    { month: "2025-02", eurAmounts: [50], inrAmounts: [0, 45000], rate: 100 },
  ], options), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-01", eurAmounts: [120], inrAmounts: [9900, 9000], rate: 90 },
    { month: "2025-02", eurAmounts: [180], inrAmounts: [10800, 20000], rate: 100 },
  ], options), "Current_Value");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-02", inrAmounts: [0, 5000], rate: 100 },
  ], options), "withdrawls");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-02", inrAmounts: [0, 4000], rate: 100 },
  ], options), "Sale_Cost_Basis");

  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  const analysis = calculatePortfolio(data.monthly, data.transactions);
  const india = analysis.assets.find((asset) => asset.investment === "India ETF");

  assert.equal(data.cashBalanceEur, 200);
  assert.equal(data.monthly.some((row) => row.investment === "Cash"), false);
  assert.deepEqual(data.transactions, []);
  assert.equal(india.originalCurrency, "INR");
  assert.equal(india.originalContribution, 9000);
  assert.equal(india.originalValue, 10800);
  assert.equal(analysis.totalContributionsEur, 250);
  assert.equal(analysis.currentValueEur, 288);
  assert.equal(analysis.realizedProfitEur, 0);
});

test("retains invested-only months as contribution events without a current value", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [100], inrAmounts: [9000] },
    { month: "2024-03", eurAmounts: [50], inrAmounts: [0] },
  ]), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [120], inrAmounts: [9900] },
    { month: "2024-02", eurAmounts: [130], inrAmounts: [10800] },
  ]), "Current_Value");

  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  assert.deepEqual([...new Set(data.monthly.map((row) => row.month))], ["2024-01", "2024-02", "2024-03"]);
  assert.equal(data.monthly.find((row) => row.month === "2024-02" && row.investment === "Euro fund").contribution, 0);
  assert.equal(data.monthly.find((row) => row.month === "2024-02" && row.investment === "India ETF").contribution, 0);
  const missingSnapshot = data.monthly.find((row) => row.month === "2024-03" && row.investment === "Euro fund");
  assert.equal(missingSnapshot.contribution, 50);
  assert.equal(missingSnapshot.value, null);
  assert.equal(missingSnapshot.hasValue, false);
});

test("parses month labels such as Jan2026 and attributes named index funds", () => {
  const workbook = XLSX.utils.book_new();
  const investments = ["S&P 500", "Emerging Markets", "MSCI World", "MSCI ex-USA"];
  const row = { month: "Jan2026", eurAmounts: [100, 100, 100, 100] };
  XLSX.utils.book_append_sheet(workbook, matrixSheet([row], { eur: investments, inr: [] }), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "Jan2026", eurAmounts: [110, 110, 110, 110] },
  ], { eur: investments, inr: [] }), "Current_Value");

  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  assert.ok(data.monthly.every((item) => item.month === "2026-01"));
  const world = data.monthly.find((item) => item.investment === "MSCI World");
  assert.equal(world.country, "Multiple countries");
  assert.equal(world.countryWeights.find((item) => item.country === "United States").weight, 72.85);
  assert.match(world.countryReferenceUrl, /^https:\/\/www\.msci\.com\//);
  assert.match(world.countryReference, /MSCI World/);
  assert.equal(data.monthly.find((item) => item.investment === "S&P 500").country, "United States");
  assert.equal(data.monthly.find((item) => item.investment === "Emerging Markets").countryWeights[0].country, "Taiwan");
  assert.equal(data.monthly.find((item) => item.investment === "MSCI ex-USA").countryWeights[0].country, "Japan");
});

test("reads period decimals using a dot", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "Jan2026", eurAmounts: ["125.75"], inrAmounts: ["905.5"], rate: "90.5" },
  ]), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "Jan2026", eurAmounts: ["150.25"], inrAmounts: ["1000.5"], rate: "90.5" },
  ]), "Current_Value");
  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  assert.equal(data.monthly.find((item) => item.investment === "Euro fund").contribution, 125.75);
  assert.ok(Math.abs(data.monthly.find((item) => item.investment === "India ETF").contribution - 905.5 / 90.5) < 1e-10);
});

test("uses B:K for EUR and L:AB for INR with each sheet's INR-per-EUR rate", () => {
  const workbook = XLSX.utils.book_new();
  const eur = Array.from({ length: 10 }, (_, index) => `EUR ${index + 1}`);
  const inr = Array.from({ length: 17 }, (_, index) => `INR ${index + 1}`);
  const investedEur = Array(10).fill(0);
  investedEur[9] = 10;
  const currentEur = Array(10).fill(0);
  currentEur[9] = 20;
  const investedInr = Array(17).fill(0);
  investedInr[0] = 9000;
  const currentInr = Array(17).fill(0);
  currentInr[0] = 10000;
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "Jan2026", eurAmounts: investedEur, inrAmounts: investedInr, rate: 90 },
  ], { eur, inr }), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "Jan2026", eurAmounts: currentEur, inrAmounts: currentInr, rate: 100 },
  ], { eur, inr }), "Current_Value");

  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  assert.equal(data.monthly.length, 27);
  const eurAtK = data.monthly.find((row) => row.investment === "EUR 10");
  assert.equal(eurAtK.contribution, 10);
  assert.equal(eurAtK.value, 20);
  const inrAtL = data.monthly.find((row) => row.investment === "INR 1");
  assert.equal(inrAtL.contribution, 100);
  assert.equal(inrAtL.value, 100);
  assert.equal(inrAtL.originalInrPerEur, 100);
});

test("accepts optional sheets that have headers but no month entries", () => {
  const workbook = XLSX.utils.book_new();
  const monthly = [{ month: "2024-01", eurAmounts: [100], inrAmounts: [9000] }];
  const values = [{ month: "2024-01", eurAmounts: [120], inrAmounts: [9900] }];
  XLSX.utils.book_append_sheet(workbook, matrixSheet(monthly), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet(values), "Current_Value");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([]), "withdrawls");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([]), "Sale_Cost_Basis");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([]), "Profits_Reinvested");
  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  assert.deepEqual(data.transactions, []);
});

test("imports a sparse Profits_Reinvested sheet and defaults absent months to zero", () => {
  const workbook = XLSX.utils.book_new();
  const monthly = [
    { month: "2024-01", eurAmounts: [100], inrAmounts: [9000] },
    { month: "2024-02", eurAmounts: [50], inrAmounts: [1800] },
  ];
  XLSX.utils.book_append_sheet(workbook, matrixSheet(monthly), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [120], inrAmounts: [9900] },
  ]), "Current_Value");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-02", eurAmounts: [20], inrAmounts: [900] },
  ]), "Profits_Reinvested");

  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  const euroFund = data.monthly.find((row) => row.investment === "Euro fund" && row.month === "2024-01");
  const indiaFund = data.monthly.find((row) => row.investment === "India ETF" && row.month === "2024-02");

  assert.equal(euroFund.reinvestedContribution, 0);
  assert.equal(euroFund.originalReinvestedContribution, 0);
  assert.equal(indiaFund.reinvestedContribution, 10);
  assert.equal(indiaFund.originalReinvestedContribution, 900);
  assert.equal(indiaFund.hasValue, false);
});

test("converts reinvested purchase portions at the Summary_Invested exchange rate", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-01", inrAmounts: [9000], rate: 90 },
  ], { eur: [], inr: ["India ETF"] }), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-01", inrAmounts: [12000], rate: 120 },
  ], { eur: [], inr: ["India ETF"] }), "Current_Value");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-01", inrAmounts: [4500], rate: 75 },
  ], { eur: [], inr: ["India ETF"] }), "Profits_Reinvested");

  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  const [asset] = calculatePortfolio(data.monthly).assets;

  assert.equal(data.monthly[0].contribution, 100);
  assert.equal(data.monthly[0].reinvestedContribution, 50);
  assert.equal(asset.externalInvestedOriginal, 4500);
  assert.equal(asset.externalInvestedEur, 50);
  assert.equal(asset.reinvestedEur, 50);
});

test("rejects reinvested amounts above the matching monthly investment", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [100], inrAmounts: [9000] },
  ]), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [120], inrAmounts: [9900] },
  ]), "Current_Value");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [101], inrAmounts: [0] },
  ]), "Profits_Reinvested");

  assert.throws(
    () => parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" })),
    /Profit reinvested for Euro fund in 2024-01 exceeds Summary_Invested/,
  );
});

test("continues accepting the earlier Reinvested sheet name", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [100], inrAmounts: [9000] },
  ]), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [120], inrAmounts: [9900] },
  ]), "Current_Value");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [10], inrAmounts: [0] },
  ]), "Reinvested");

  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  assert.equal(data.monthly.find((row) => row.investment === "Euro fund").originalReinvestedContribution, 10);
});

test("imports optional monthly sale proceeds and cost basis", () => {
  const data = parseWorkbook(wideWorkbook({ includeSales: true, includeCostBasis: true }));
  assert.deepEqual(data.transactions, [
    {
      date: "2024-02-29",
      investment: "Euro fund",
      type: "sale",
      amount: 30,
      originalAmount: 30,
      originalCurrency: "EUR",
      currency: "EUR",
      inrPerEur: 1,
      costBasis: 20,
      originalCostBasis: 20,
    },
    {
      date: "2024-02-29",
      investment: "India ETF",
      type: "sale",
      amount: 20,
      originalAmount: 1800,
      originalCurrency: "INR",
      currency: "EUR",
      inrPerEur: 1,
      costBasis: 16.666666666666668,
      originalCostBasis: 1500,
    },
  ]);
});

test("allows sale proceeds without cost basis, but marks the basis missing", () => {
  const data = parseWorkbook(wideWorkbook({ includeSales: true }));
  assert.equal(data.transactions[0].costBasis, null);
});

test("imports positive income and negative fees and includes them in returns", () => {
  const data = parseWorkbook(wideWorkbook({ includeIncomeFees: true }));
  assert.deepEqual(data.transactions, [
    {
      date: "2024-02-29",
      investment: "Euro fund",
      type: "income",
      amount: 5,
      originalAmount: 5,
      originalCurrency: "EUR",
      currency: "EUR",
      inrPerEur: 1,
      costBasis: null,
    },
    {
      date: "2024-02-29",
      investment: "India ETF",
      type: "fee",
      amount: -10,
      originalAmount: -900,
      originalCurrency: "INR",
      currency: "EUR",
      inrPerEur: 1,
      costBasis: null,
    },
  ]);
  const analysis = calculatePortfolio(data.monthly, data.transactions);
  assert.equal(analysis.realizedProfitEur, -5);
  assert.equal(analysis.totalProfitEur, 45);
  assert.equal(analysis.assets.find((asset) => asset.investment === "Euro fund").dividendsInterestEur, 5);
  assert.equal(analysis.assets.find((asset) => asset.investment === "Euro fund").realizedProfitEur, 5);
  assert.equal(analysis.assets.find((asset) => asset.investment === "India ETF").realizedProfitEur, -10);
  assert.equal(analysis.inrPortfolioXirr, analysis.assets.find((asset) => asset.investment === "India ETF").inrXirr);
});

test("imports sparse optional-sheet entries without a same-month current-value snapshot", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [100], inrAmounts: [9000] },
    { month: "2024-03", eurAmounts: [50], inrAmounts: [0] },
  ]), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [120], inrAmounts: [9900] },
    { month: "2024-03", eurAmounts: [160], inrAmounts: [10800] },
  ]), "Current_Value");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-02", eurAmounts: [10], inrAmounts: [0] },
  ]), "withdrawls");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-02", eurAmounts: [5], inrAmounts: [0] },
  ]), "Sale_Cost_Basis");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-02", eurAmounts: [2], inrAmounts: [0] },
  ]), "Income_Fees");

  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));

  assert.deepEqual([...new Set(data.monthly.map((row) => row.month))], ["2024-01", "2024-03"]);
  assert.deepEqual(data.transactions.map(({ date, type, amount, costBasis }) => ({ date, type, amount, costBasis })), [
    { date: "2024-02-29", type: "sale", amount: 10, costBasis: 5 },
    { date: "2024-02-29", type: "income", amount: 2, costBasis: null },
  ]);
});

test("rejects events after an investment's latest current-value snapshot", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [100] },
  ], { inr: [] }), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-01", eurAmounts: [120] },
  ], { inr: [] }), "Current_Value");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2024-02", eurAmounts: [10] },
  ], { inr: [] }), "withdrawls");

  assert.throws(
    () => parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" })),
    /Add a Current_Value snapshot for Euro fund on or after 2024-02-29/,
  );
});

test("converts INR income using its event rate for zero-valued holdings", () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-01", inrAmounts: [0], rate: "" },
  ], { eur: [], inr: ["India ETF"] }), "Summary_Invested");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-01", inrAmounts: [0], rate: "" },
  ], { eur: [], inr: ["India ETF"] }), "Current_Value");
  XLSX.utils.book_append_sheet(workbook, matrixSheet([
    { month: "2025-01", inrAmounts: [90], rate: 90 },
  ], { eur: [], inr: ["India ETF"] }), "Income_Fees");

  const data = parseWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  const result = calculatePortfolio(data.monthly, data.transactions);

  assert.equal(result.assets[0].realizedProfitOriginal, 90);
  assert.equal(result.assets[0].realizedProfitEur, 1);
});
