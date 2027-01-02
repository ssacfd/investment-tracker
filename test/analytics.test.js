import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCountryOverrides,
  calculateCountryAllocation,
  calculateInvestmentTypeAllocation,
  calculatePortfolio,
  calculateXirr,
  guessInvestmentType,
  rankAssets,
  toEur,
} from "../src/analytics.js";

test("converts INR to the EUR reporting currency using INR per EUR", () => {
  assert.equal(toEur(900, "INR", 90), 10);
  assert.equal(toEur(10, "EUR", 1), 10);
});

test("allocates countries by currently invested cost basis and omits unavailable basis", () => {
  assert.deepEqual(calculateCountryAllocation([
    {
      contributionEur: 100,
      currentlyInvestedEur: 80,
      valueEur: 250,
      countryWeights: [
        { country: "United States", weight: 60 },
        { country: "Japan", weight: 40 },
      ],
    },
    {
      contributionEur: 50,
      currentlyInvestedEur: 20,
      valueEur: 10,
      countryWeights: [{ country: "United States", weight: 100 }],
    },
    {
      contributionEur: 200,
      currentlyInvestedEur: null,
      valueEur: 200,
      countryWeights: [{ country: "Japan", weight: 100 }],
    },
  ]), [
    { country: "United States", amountEur: 68 },
    { country: "Japan", amountEur: 32 },
  ]);
});

test("calculates an annualised return for irregular cash flows", () => {
  const result = calculateXirr([
    { date: "2024-01-01", amount: -100 },
    { date: "2025-01-01", amount: 110 },
  ]);
  assert.ok(result > 0.09 && result < 0.11);
  assert.equal(calculateXirr([{ date: "2024-01-01", amount: -100 }]), null);
});

test("ranks assets by the primary field, using a secondary field for ties", () => {
  const assets = [
    { investment: "Lower primary, high secondary", invested: 90, xirr: 0.9 },
    { investment: "Higher primary, lower secondary", invested: 100, xirr: 0.1 },
    { investment: "Higher primary, higher secondary", invested: 100, xirr: 0.2 },
  ];

  assert.deepEqual(
    rankAssets(assets, "invested", "xirr").map(({ investment }) => investment),
    ["Higher primary, higher secondary", "Higher primary, lower secondary", "Lower primary, high secondary"],
  );
  assert.deepEqual(
    rankAssets(assets, "invested").map(({ investment }) => investment),
    ["Higher primary, lower secondary", "Higher primary, higher secondary", "Lower primary, high secondary"],
  );
});

test("preserves workbook insertion order independently of profit sorting", () => {
  const result = calculatePortfolio([
    { month: "2025-01", investment: "Workbook first", contribution: 100, value: 100, currency: "EUR", inrPerEur: 1 },
    { month: "2025-01", investment: "Workbook second", contribution: 100, value: 200, currency: "EUR", inrPerEur: 1 },
  ]);
  const workbookOrder = [...result.assets]
    .sort((a, b) => a.importedOrder - b.importedOrder)
    .map(({ investment }) => investment);

  assert.deepEqual(workbookOrder, ["Workbook first", "Workbook second"]);
  assert.equal(result.assets[0].investment, "Workbook second");
});

test("profit-reinvested amounts do not affect portfolio or investment XIRR", () => {
  const rows = [
    {
      month: "2025-01",
      investment: "Source fund",
      contribution: 100,
      value: 50,
      currency: "EUR",
      inrPerEur: 1,
    },
    {
      month: "2025-01",
      investment: "Destination fund",
      contribution: 50,
      reinvestedContribution: 50,
      originalReinvestedContribution: 50,
      value: 50,
      currency: "EUR",
      inrPerEur: 1,
    },
  ];
  const sales = [
    { date: "2025-01-31", investment: "Source fund", type: "sale", amount: 50, currency: "EUR", inrPerEur: 1, costBasis: 50 },
  ];
  const result = calculatePortfolio(rows, sales);
  const baseline = calculatePortfolio(rows.map((row) => ({ ...row, reinvestedContribution: 0 })), sales);
  const destination = result.assets.find(({ investment }) => investment === "Destination fund");

  assert.equal(result.totalContributionsEur, 150);
  assert.equal(result.externalInvestedEur, 100);
  assert.equal(result.reinvestedEur, 50);
  assert.equal(result.portfolioXirr, baseline.portfolioXirr);
  assert.equal(destination.xirr, baseline.assets.find(({ investment }) => investment === "Destination fund").xirr);
});

test("absolute return uses own money invested after profit reinvestment", () => {
  const result = calculatePortfolio([
    {
      month: "2025-01",
      investment: "Euro fund",
      contribution: 100,
      reinvestedContribution: 20,
      originalReinvestedContribution: 20,
      value: 120,
      currency: "EUR",
      inrPerEur: 1,
    },
    {
      month: "2025-01",
      investment: "India fund",
      contribution: 4,
      reinvestedContribution: 10 / 7,
      originalReinvestedContribution: 10,
      value: 29 / 7,
      originalCurrency: "INR",
      originalContribution: 28,
      originalValue: 29,
      originalInrPerEur: 7,
      currency: "EUR",
      inrPerEur: 1,
    },
  ]);
  const euroFund = result.assets.find(({ investment }) => investment === "Euro fund");
  const indiaFund = result.assets.find(({ investment }) => investment === "India fund");

  assert.equal(euroFund.externalInvestedEur, 80);
  assert.equal(euroFund.totalProfitEur, 20);
  assert.equal(euroFund.absoluteReturnPct, 0.25);
  assert.equal(indiaFund.externalInvestedOriginal, 18);
  assert.equal(indiaFund.totalProfitOriginal, 1);
  assert.equal(indiaFund.absoluteReturnOriginalPct, 1 / 18);
  assert.ok(Math.abs(indiaFund.absoluteReturnPct - indiaFund.absoluteReturnOriginalPct) < 1e-12);
});

test("profit-reinvested amounts are not compared with sale proceeds", () => {
  const rows = [
    {
      month: "2025-01",
      investment: "Source fund",
      contribution: 100,
      value: 70,
      currency: "EUR",
      inrPerEur: 1,
    },
    {
      month: "2025-01",
      investment: "Destination fund",
      contribution: 50,
      reinvestedContribution: 50,
      originalReinvestedContribution: 50,
      value: 50,
      currency: "EUR",
      inrPerEur: 1,
    },
  ];
  const sales = [
    { date: "2025-01-31", investment: "Source fund", type: "sale", amount: 30, currency: "EUR", inrPerEur: 1, costBasis: 30 },
  ];
  const result = calculatePortfolio(rows, sales);
  const baseline = calculatePortfolio(rows.map((row) => ({ ...row, reinvestedContribution: 0 })), sales);

  assert.equal(result.portfolioXirr, baseline.portfolioXirr);
});

test("calculates realised and unrealised profit after a sale", () => {
  const result = calculatePortfolio([
    { month: "2024-01", investment: "Index fund", contribution: 100, value: 120, currency: "EUR", inrPerEur: 1, country: "Ireland" },
    { month: "2024-02", investment: "Index fund", contribution: 50, value: 190, currency: "EUR", inrPerEur: 1, country: "Ireland" },
  ], [
    { date: "2024-02-15", investment: "Index fund", type: "sale", amount: 30, currency: "EUR", inrPerEur: 1, costBasis: 20 },
  ]);

  assert.equal(result.currentValueEur, 190);
  assert.equal(result.assets[0].currentlyInvestedEur, 130);
  assert.equal(result.assets[0].currentlyInvestedOriginal, 130);
  assert.equal(result.currentlyInvestedEur, 130);
  assert.equal(result.realizedProfitEur, 10);
  assert.equal(result.unrealizedProfitEur, 60);
  assert.equal(result.totalProfitEur, 70);
  assert.notEqual(result.portfolioXirr, null);
  assert.ok(result.assets[0].xirr > 0);
});

test("uses the latest snapshot even when monthly rows are out of order", () => {
  const result = calculatePortfolio([
    { month: "2024-02", investment: "Bond fund", contribution: 0, value: 130, currency: "EUR", inrPerEur: 1, country: "France" },
    { month: "2024-01", investment: "Bond fund", contribution: 100, value: 110, currency: "EUR", inrPerEur: 1, country: "France" },
  ]);
  assert.equal(result.currentValueEur, 130);
  assert.equal(result.assets[0].unrealizedProfitEur, 30);
});

test("includes sale proceeds in portfolio XIRR and withholds profit when basis is missing", () => {
  const result = calculatePortfolio([
    { month: "2024-01", investment: "Index fund", contribution: 100, value: 100, currency: "EUR", inrPerEur: 1, country: "Unallocated" },
    { month: "2025-01", investment: "Index fund", contribution: 0, value: 40, currency: "EUR", inrPerEur: 1, country: "Unallocated" },
  ], [
    { date: "2024-12-31", investment: "Index fund", type: "sale", amount: 50, currency: "EUR", inrPerEur: 1, costBasis: null },
  ]);
  assert.notEqual(result.portfolioXirr, null);
  assert.equal(result.realizedProfitEur, null);
  assert.equal(result.unrealizedProfitEur, null);
  assert.equal(result.assets[0].currentlyInvestedEur, null);
  assert.equal(result.currentlyInvestedEur, null);
  assert.equal(result.assets[0].totalProfitEur, null);
});

test("uses all invested months in the chart and computes absolute return", () => {
  const result = calculatePortfolio([
    { month: "2025-01", investment: "Index fund", contribution: 100, value: 100, currency: "EUR", inrPerEur: 1, country: "Unallocated" },
    { month: "2025-02", investment: "Index fund", contribution: 0, value: null, hasValue: false, currency: "EUR", inrPerEur: 1, country: "Unallocated" },
    { month: "2026-01", investment: "Index fund", contribution: 0, value: 120, currency: "EUR", inrPerEur: 1, country: "Unallocated" },
  ]);
  assert.deepEqual(result.history.map((point) => point.month), ["2025-01", "2025-02", "2026-01"]);
  assert.equal(result.history[1].valueEur, null);
  assert.equal(result.totalContributionsEur, 100);
  assert.equal(result.assets[0].absoluteReturnPct, 0.2);
  assert.ok(result.portfolioXirr > 0.18 && result.portfolioXirr < 0.2);
  assert.equal(result.history[1].xirr, null);
  assert.equal(result.history[2].xirr, result.portfolioXirr);
});

test("tracks monthly portfolio XIRR and retains original INR amounts", () => {
  const result = calculatePortfolio([
    {
      month: "2025-01",
      investment: "India ETF",
      contribution: 100,
      value: 110,
      originalCurrency: "INR",
      originalContribution: 9000,
      originalValue: 9900,
      currency: "EUR",
      inrPerEur: 1,
      country: "India",
    },
    {
      month: "2025-02",
      investment: "India ETF",
      contribution: 50,
      value: 175,
      originalCurrency: "INR",
      originalContribution: 4500,
      originalValue: 15750,
      currency: "EUR",
      inrPerEur: 1,
      country: "India",
    },
  ]);
  const firstMonthXirr = calculateXirr([
    { date: "2025-01-15", amount: -100 },
    { date: "2025-01-31", amount: 110 },
  ]);
  assert.equal(result.history[0].xirr, firstMonthXirr);
  assert.equal(result.history[1].xirr, result.portfolioXirr);
  assert.equal(result.assets[0].originalCurrency, "INR");
  assert.equal(result.assets[0].originalContribution, 13500);
  assert.equal(result.assets[0].originalValue, 15750);
});

test("keeps INR investment cost basis at purchase rates and captures FX in EUR value and profit", () => {
  const result = calculatePortfolio([
    {
      month: "2025-01",
      investment: "India ETF",
      contribution: 100,
      value: 110,
      originalCurrency: "INR",
      originalContribution: 10000,
      originalValue: 11000,
      originalInrPerEur: 100,
      currency: "EUR",
      inrPerEur: 1,
      country: "India",
    },
    {
      month: "2025-02",
      investment: "India ETF",
      contribution: 0,
      value: 10900 / 90,
      originalCurrency: "INR",
      originalContribution: 0,
      originalValue: 10900,
      originalInrPerEur: 90,
      currency: "EUR",
      inrPerEur: 1,
      country: "India",
    },
    {
      month: "2025-01",
      investment: "Flat INR ETF",
      contribution: 100,
      value: 100,
      originalCurrency: "INR",
      originalContribution: 10000,
      originalValue: 10000,
      originalInrPerEur: 100,
      currency: "EUR",
      inrPerEur: 1,
      country: "India",
    },
    {
      month: "2025-02",
      investment: "Flat INR ETF",
      contribution: 0,
      value: 10000 / 90,
      originalCurrency: "INR",
      originalContribution: 0,
      originalValue: 10000,
      originalInrPerEur: 90,
      currency: "EUR",
      inrPerEur: 1,
      country: "India",
    },
  ]);
  const asset = result.assets.find(({ investment }) => investment === "India ETF");
  const flatAsset = result.assets.find(({ investment }) => investment === "Flat INR ETF");

  assert.equal(asset.unrealizedProfitOriginal, 900);
  assert.ok(Math.abs(asset.unrealizedProfitEur - (10900 / 90 - 100)) < 1e-10);
  assert.equal(asset.totalProfitOriginal, 900);
  assert.ok(Math.abs(asset.totalProfitEur - (10900 / 90 - 100)) < 1e-10);
  assert.equal(asset.absoluteReturnOriginalPct, 0.09);
  assert.ok(Math.abs(asset.absoluteReturnPct - (10900 / 90 - 100) / 100) < 1e-10);
  assert.equal(flatAsset.unrealizedProfitOriginal, 0);
  assert.ok(Math.abs(flatAsset.unrealizedProfitEur - (10000 / 90 - 100)) < 1e-10);
});

test("converts zero-value INR holdings using their known contribution exchange rate", () => {
  const result = calculatePortfolio([
    {
      month: "2025-01",
      investment: "Closed INR fund",
      contribution: 1160,
      value: 0,
      originalCurrency: "INR",
      originalContribution: 116000,
      originalValue: 0,
      currency: "EUR",
      inrPerEur: 1,
      country: "India",
    },
  ]);
  const [asset] = result.assets;

  assert.equal(asset.valueEur, 0);
  assert.equal(asset.unrealizedProfitOriginal, -116000);
  assert.equal(asset.unrealizedProfitEur, -1160);
});

test("values remaining INR cost basis at the weighted-average purchase rate", () => {
  const result = calculatePortfolio([
    {
      month: "2025-01",
      investment: "Partially sold INR fund",
      contribution: 100,
      value: 100,
      originalCurrency: "INR",
      originalContribution: 10000,
      originalValue: 10000,
      originalInrPerEur: 100,
      currency: "EUR",
      inrPerEur: 1,
      country: "India",
    },
  ], [
    {
      date: "2025-01-31",
      investment: "Partially sold INR fund",
      type: "sale",
      amount: 10000 / 90,
      originalAmount: 10000,
      originalCurrency: "INR",
      currency: "EUR",
      inrPerEur: 1,
      costBasis: 9000 / 90,
      originalCostBasis: 9000,
    },
  ]);
  const [asset] = result.assets;

  assert.equal(asset.currentlyInvestedOriginal, 1000);
  assert.equal(asset.currentlyInvestedEur, 10);
  assert.equal(asset.remainingCostBasisEur, 10);
  assert.equal(result.currentlyInvestedEur, 10);
});

test("fully sold INR holdings have zero remaining EUR cost basis across FX rates", () => {
  const result = calculatePortfolio([
    {
      month: "2025-01",
      investment: "Fully sold INR fund",
      contribution: 100,
      value: 0,
      originalCurrency: "INR",
      originalContribution: 10000,
      originalValue: 0,
      originalInrPerEur: 100,
      currency: "EUR",
      inrPerEur: 1,
      country: "India",
    },
  ], [
    {
      date: "2025-01-31",
      investment: "Fully sold INR fund",
      type: "sale",
      amount: 10000 / 90,
      originalAmount: 10000,
      originalCurrency: "INR",
      currency: "EUR",
      inrPerEur: 1,
      costBasis: 10000 / 90,
      originalCostBasis: 10000,
    },
  ]);
  const [asset] = result.assets;

  assert.equal(asset.currentlyInvestedOriginal, 0);
  assert.equal(asset.currentlyInvestedEur, 0);
  assert.equal(asset.remainingCostBasisEur, 0);
  assert.equal(asset.unrealizedProfitEur, 0);
  assert.equal(result.currentlyInvestedEur, 0);
});

test("uses purchase-rate EUR amounts for external and reinvested INR purchases", () => {
  const result = calculatePortfolio([
    {
      month: "2025-01",
      investment: "India ETF",
      contribution: 100,
      reinvestedContribution: 50,
      value: 125,
      originalCurrency: "INR",
      originalContribution: 10000,
      originalReinvestedContribution: 4000,
      originalValue: 10000,
      originalInrPerEur: 80,
      currency: "EUR",
      inrPerEur: 1,
      country: "India",
    },
  ]);
  const [asset] = result.assets;

  assert.equal(asset.externalInvestedOriginal, 6000);
  assert.equal(asset.originalReinvested, 4000);
  assert.equal(asset.externalInvestedEur, 50);
  assert.equal(asset.reinvestedEur, 50);
  assert.equal(result.externalInvestedEur, 50);
  assert.equal(result.reinvestedEur, 50);
});

test("reports equal INR own-money and invested cost basis as equal EUR amounts", () => {
  const result = calculatePortfolio([
    {
      month: "2025-01",
      investment: "India ETF",
      contribution: 100,
      value: 100,
      originalCurrency: "INR",
      originalContribution: 10000,
      originalValue: 10000,
      originalInrPerEur: 100,
      currency: "EUR",
      inrPerEur: 1,
    },
    {
      month: "2025-02",
      investment: "India ETF",
      contribution: 40,
      value: 100,
      originalCurrency: "INR",
      originalContribution: 5000,
      originalValue: 15000,
      originalInrPerEur: 150,
      currency: "EUR",
      inrPerEur: 1,
    },
  ]);
  const [asset] = result.assets;

  assert.equal(asset.externalInvestedOriginal, 15000);
  assert.equal(asset.currentlyInvestedOriginal, 15000);
  assert.equal(asset.externalInvestedEur, 140);
  assert.equal(asset.currentlyInvestedEur, 140);
  assert.equal(asset.valueEur, 100);
  assert.equal(asset.unrealizedProfitEur, -40);
});

test("calculates INR profit and absolute returns from original-currency cash flows", () => {
  const result = calculatePortfolio([
    {
      month: "2025-01",
      investment: "India ETF",
      contribution: 90,
      value: 100,
      originalCurrency: "INR",
      originalContribution: 9000,
      originalValue: 10000,
      currency: "EUR",
      inrPerEur: 100,
      country: "India",
    },
  ], [
    { date: "2025-01-20", investment: "India ETF", type: "sale", amount: 10, originalAmount: 1000, originalCostBasis: 800, currency: "EUR", inrPerEur: 1, costBasis: 8 },
    { date: "2025-01-25", investment: "India ETF", type: "income", amount: 1, originalAmount: 100, currency: "EUR", inrPerEur: 1 },
    { date: "2025-01-28", investment: "India ETF", type: "fee", amount: -0.2, originalAmount: -20, currency: "EUR", inrPerEur: 1 },
  ]);
  const [asset] = result.assets;
  assert.equal(asset.currentlyInvestedEur, 82);
  assert.equal(asset.currentlyInvestedOriginal, 8200);
  assert.equal(asset.realizedProfitOriginal, 280);
  assert.equal(asset.unrealizedProfitOriginal, 1800);
  assert.equal(asset.dividendsInterestOriginal, 100);
  assert.equal(asset.dividendsInterestEur, 1);
  assert.equal(asset.realizedProfitEur, 2.8);
  assert.equal(asset.totalProfitEur, 20.8);
  assert.equal(asset.totalProfitOriginal, 2080);
  assert.equal(asset.absoluteReturnOriginalPct, 2080 / 9000);
  assert.equal(asset.absoluteReturnPct, asset.totalProfitEur / asset.externalInvestedEur);
  assert.notEqual(asset.inrXirr, null);
});

test("does not include contributions after the latest valuation in XIRR", () => {
  const result = calculatePortfolio([
    { month: "2025-01", investment: "Index fund", contribution: 100, value: 110, currency: "EUR", inrPerEur: 1 },
    { month: "2025-02", investment: "Index fund", contribution: 50, value: null, hasValue: false, currency: "EUR", inrPerEur: 1 },
  ]);
  assert.equal(result.totalContributionsEur, 150);
  assert.equal(result.history[1].xirr, null);
  assert.equal(result.portfolioXirr, result.history[0].xirr);
});

test("excludes cash flows after an investment's latest valuation from its and portfolio XIRR", () => {
  const result = calculatePortfolio([
    { month: "2025-01", investment: "Index fund", contribution: 100, value: 100, currency: "EUR", inrPerEur: 1 },
  ], [
    { date: "2025-02-28", investment: "Index fund", type: "income", amount: 10, currency: "EUR", inrPerEur: 1 },
  ]);
  const [asset] = result.assets;

  assert.equal(asset.xirr, result.portfolioXirr);
  assert.ok(Math.abs(asset.xirr) < 1e-8);
});

test("uses a known INR transaction rate when valuation rows have no rate", () => {
  const result = calculatePortfolio([
    {
      month: "2025-01",
      investment: "India ETF",
      contribution: 0,
      value: 0,
      originalCurrency: "INR",
      originalContribution: 0,
      originalValue: 0,
      currency: "EUR",
      inrPerEur: 1,
      originalInrPerEur: null,
    },
  ], [
    {
      date: "2025-01-31",
      investment: "India ETF",
      type: "income",
      amount: 1,
      originalAmount: 90,
      originalCurrency: "INR",
      originalInrPerEur: 90,
      currency: "EUR",
      inrPerEur: 1,
    },
  ]);

  assert.equal(result.assets[0].realizedProfitOriginal, 90);
  assert.equal(result.assets[0].realizedProfitEur, 1);
});

test("applies manual country assignments only to unallocated holdings", () => {
  const rows = [
    { investment: "Unallocated ETF", country: "unallocated" },
    {
      investment: "Global ETF",
      country: "Multiple countries",
      countryWeights: [{ country: "Japan", weight: 60 }, { country: "France", weight: 40 }],
    },
  ];

  const result = applyCountryOverrides(rows, {
    "Unallocated ETF": "India",
    "Global ETF": "Canada",
  });

  assert.deepEqual(result[0].countryWeights, [{ country: "India", weight: 100 }]);
  assert.equal(result[0].countryReference, "Manually assigned in this browser");
  assert.deepEqual(result[1].countryWeights, rows[1].countryWeights);
});

test("guesses investment types from names and totals type allocation by invested cost basis", () => {
  assert.equal(guessInvestmentType("MSCI World ETF"), "ETFs");
  assert.equal(guessInvestmentType("Bonds"), "FD / RD / Bonds");
  assert.equal(guessInvestmentType("Family Plot of Land"), "Land");
  assert.equal(guessInvestmentType("Gold"), "Gold");
  assert.equal(guessInvestmentType("Company shares"), "Stocks");
  assert.equal(guessInvestmentType("Other holding"), "Unclassified");

  assert.deepEqual(calculateInvestmentTypeAllocation([
    { investment: "World ETF", currentlyInvestedEur: 100 },
    { investment: "Local Stock", currentlyInvestedEur: 50 },
    { investment: "Unpriced Bond", currentlyInvestedEur: null },
    { investment: "Manual type", currentlyInvestedEur: 25 },
  ], { "Manual type": "Gold" }), [
    { type: "ETFs", amountEur: 100 },
    { type: "Stocks", amountEur: 50 },
    { type: "Gold", amountEur: 25 },
  ]);
});
