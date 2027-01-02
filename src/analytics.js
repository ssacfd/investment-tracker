export const INVESTMENT_TYPES = ["ETFs", "Stocks", "Land", "FD / RD / Bonds", "Gold", "Unclassified"];

export function guessInvestmentType(investment) {
  const name = String(investment ?? "").normalize("NFKD").toLowerCase();
  if (/\b(etf|index|msci|s\s*&?\s*p\s*500|sp500)\b/.test(name)) return "ETFs";
  if (/\b(land|plot|property|real estate)\b/.test(name)) return "Land";
  if (/\b(fd|fixed deposit|rd|recurring deposit|bonds?)\b/.test(name)) return "FD / RD / Bonds";
  if (/\bgold\b/.test(name)) return "Gold";
  if (/\b(stocks?|shares?|equity)\b/.test(name)) return "Stocks";
  return "Unclassified";
}

export function calculateInvestmentTypeAllocation(assets, typeOverrides = {}) {
  const totals = new Map(INVESTMENT_TYPES.map((type) => [type, 0]));
  for (const asset of assets) {
    const amount = asset.currentlyInvestedEur;
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const type = typeOverrides[asset.investment] ?? guessInvestmentType(asset.investment);
    const category = INVESTMENT_TYPES.includes(type) ? type : "Unclassified";
    totals.set(category, totals.get(category) + amount);
  }
  return INVESTMENT_TYPES
    .map((type) => ({ type, amountEur: totals.get(type) }))
    .filter(({ amountEur }) => amountEur > 0);
}

export function applyCountryOverrides(monthly, countryOverrides = {}) {
  return monthly.map((row) => {
    const country = String(countryOverrides[row.investment] ?? "").trim();
    const weights = row.countryWeights ?? [{ country: row.country || "Unallocated", weight: 100 }];
    const isUnallocated = weights.length === 1
      && String(weights[0].country ?? "").trim().toLocaleLowerCase() === "unallocated";
    if (!country || !isUnallocated) return row;
    return {
      ...row,
      country,
      countryWeights: [{ country, weight: 100 }],
      countryReference: "Manually assigned in this browser",
      countryReferenceUrl: null,
    };
  });
}

export function toEur(amount, currency, inrPerEur = 1) {
  if (currency === "EUR") return amount;
  if (currency === "INR" && inrPerEur > 0) return amount / inrPerEur;
  throw new Error(`Cannot convert ${currency} to EUR using the supplied exchange rate.`);
}

export function calculateCountryAllocation(assets) {
  const groups = new Map();
  for (const asset of assets) {
    if (!Number.isFinite(asset.currentlyInvestedEur) || asset.currentlyInvestedEur <= 0) continue;
    for (const { country, weight } of asset.countryWeights) {
      groups.set(country, (groups.get(country) ?? 0) + asset.currentlyInvestedEur * weight / 100);
    }
  }
  return [...groups.entries()]
    .map(([country, amountEur]) => ({ country, amountEur }))
    .filter(({ amountEur }) => amountEur > 0)
    .sort((a, b) => b.amountEur - a.amountEur);
}

export function rankAssets(assets, primaryField, secondaryField = null) {
  const compareField = (a, b, field) => {
    if (!field) return 0;
    const aValue = a[field];
    const bValue = b[field];
    if (aValue == null) return bValue == null ? 0 : 1;
    if (bValue == null) return -1;
    return bValue - aValue;
  };
  return [...assets].sort((a, b) => compareField(a, b, primaryField) || compareField(a, b, secondaryField));
}

function dateAtUtc(date) {
  return new Date(`${date}T00:00:00.000Z`);
}

function monthEndDate(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
}

export function calculateXirr(cashflows) {
  const flows = cashflows
    .filter((flow) => Number.isFinite(flow.amount) && flow.amount !== 0)
    .map((flow) => ({ amount: flow.amount, date: dateAtUtc(flow.date) }))
    .sort((a, b) => a.date - b.date);
  if (flows.length < 2) return null;
  if (!flows.some((flow) => flow.amount < 0) || !flows.some((flow) => flow.amount > 0)) return null;

  const start = flows[0].date;
  const npv = (rate) => flows.reduce((sum, flow) => {
    const years = (flow.date - start) / (365 * 24 * 60 * 60 * 1000);
    return sum + flow.amount / (1 + rate) ** years;
  }, 0);

  let low = -0.9999;
  let high = 1;
  let lowValue = npv(low);
  let highValue = npv(high);
  while (lowValue * highValue > 0 && high < 1_000_000) {
    high = high * 2 + 1;
    highValue = npv(high);
  }
  if (!Number.isFinite(lowValue) || !Number.isFinite(highValue) || lowValue * highValue > 0) return null;

  for (let iteration = 0; iteration < 160; iteration += 1) {
    const middle = (low + high) / 2;
    const middleValue = npv(middle);
    if (!Number.isFinite(middleValue)) return null;
    if (Math.abs(middleValue) < 1e-8) return middle;
    if (lowValue * middleValue <= 0) {
      high = middle;
      highValue = middleValue;
    } else {
      low = middle;
      lowValue = middleValue;
    }
  }
  return (low + high) / 2;
}

export function calculatePortfolio(monthly, transactions = []) {
  const holdings = new Map();
  const timeline = new Map();
  const portfolioFlows = [];
  let totalContributions = 0;
  let totalWithdrawals = 0;
  let hasUnpricedSales = false;

  for (const row of monthly) {
    const contributionEur = toEur(row.contribution, row.currency, row.inrPerEur);
    const hasValue = row.hasValue !== false && row.value != null;
    const valueEur = hasValue ? toEur(row.value, row.currency, row.inrPerEur) : null;
    const holding = holdings.get(row.investment) ?? {
      investment: row.investment,
      importedOrder: holdings.size,
      originalCurrency: row.originalCurrency ?? row.currency,
      originalContribution: 0,
      reinvestedEur: 0,
      originalReinvested: 0,
      country: row.country || "Unallocated",
      contributionEur: 0,
      realizedProfitEur: 0,
      originalRealizedProfit: 0,
      dividendsInterestEur: 0,
      originalDividendsInterest: 0,
      soldCostBasisEur: 0,
      originalSoldCostBasis: 0,
      hasUnpricedSales: false,
      flows: [],
      originalFlows: [],
      snapshots: [],
    };
    holding.contributionEur += contributionEur;
    holding.originalContribution += row.originalContribution ?? row.contribution;
    const reinvestedContributionEur = row.reinvestedContribution ?? 0;
    const originalReinvestedContribution = row.originalReinvestedContribution ?? 0;
    holding.reinvestedEur += reinvestedContributionEur;
    holding.originalReinvested += originalReinvestedContribution;
    holding.flows.push({ date: `${row.month}-15`, amount: -contributionEur });
    holding.originalFlows.push({
      date: `${row.month}-15`,
      amount: -(row.originalContribution ?? row.contribution),
    });
    if (hasValue) {
      const originalValue = row.originalValue ?? row.value;
      const snapshotInrPerEur = row.originalInrPerEur
        ?? (row.currency === "INR" && Number.isFinite(row.inrPerEur) && row.inrPerEur > 0
          ? row.inrPerEur
          : null)
        ?? (row.originalCurrency === "INR" && Number.isFinite(originalValue) && originalValue > 0 && valueEur > 0
          ? originalValue / valueEur
          : null);
      holding.snapshots.push({
        month: row.month,
        valueEur,
        originalValue,
        inrPerEur: snapshotInrPerEur,
        country: row.country || "Unallocated",
        countryWeights: row.countryWeights ?? [{ country: row.country || "Unallocated", weight: 100 }],
        countryReference: row.countryReference ?? null,
        countryReferenceUrl: row.countryReferenceUrl ?? null,
      });
    }
    holdings.set(row.investment, holding);
    portfolioFlows.push({ date: `${row.month}-15`, amount: -contributionEur, investment: row.investment });
    totalContributions += contributionEur;

    const point = timeline.get(row.month) ?? { month: row.month, valueEur: null, contributionsEur: 0 };
    if (hasValue) {
      point.valueEur = (point.valueEur ?? 0) + valueEur;
      point.hasSnapshot = true;
    }
    point.contributionsEur += contributionEur;
    timeline.set(row.month, point);
  }

  for (const transaction of transactions) {
    const holding = holdings.get(transaction.investment);
    const amountEur = toEur(transaction.amount, transaction.currency, transaction.inrPerEur);
    const originalAmount = transaction.originalAmount ?? transaction.amount;
    if (transaction.type === "withdrawal") {
      portfolioFlows.push({ date: transaction.date, amount: amountEur, investment: transaction.investment });
      totalWithdrawals += amountEur;
      if (holding) {
        holding.flows.push({ date: transaction.date, amount: amountEur });
        holding.originalFlows.push({ date: transaction.date, amount: originalAmount });
      }
      continue;
    }

    portfolioFlows.push({ date: transaction.date, amount: amountEur, investment: transaction.investment });
    if (transaction.type === "income" || transaction.type === "fee") {
      if (holding) {
        if (transaction.type === "income") {
          holding.dividendsInterestEur += amountEur;
          holding.originalDividendsInterest += originalAmount;
          holding.realizedProfitEur += amountEur;
          holding.originalRealizedProfit += originalAmount;
        } else {
          holding.realizedProfitEur += amountEur;
          holding.originalRealizedProfit += originalAmount;
        }
        holding.flows.push({ date: transaction.date, amount: amountEur });
        holding.originalFlows.push({ date: transaction.date, amount: originalAmount });
      }
      continue;
    }

    if (transaction.costBasis == null) {
      hasUnpricedSales = true;
      if (holding) {
        holding.hasUnpricedSales = true;
        holding.flows.push({ date: transaction.date, amount: amountEur });
        holding.originalFlows.push({ date: transaction.date, amount: originalAmount });
      }
      continue;
    }
    const costBasisEur = toEur(transaction.costBasis, transaction.currency, transaction.inrPerEur);
    if (holding) {
      holding.realizedProfitEur += amountEur - costBasisEur;
      holding.originalRealizedProfit += originalAmount - (transaction.originalCostBasis ?? transaction.costBasis);
      holding.soldCostBasisEur += costBasisEur;
      holding.originalSoldCostBasis += transaction.originalCostBasis ?? transaction.costBasis;
      holding.flows.push({ date: transaction.date, amount: amountEur });
      holding.originalFlows.push({ date: transaction.date, amount: originalAmount });
    }
  }

  for (const transaction of transactions) {
    const month = transaction.date.slice(0, 7);
    if (!timeline.has(month)) timeline.set(month, { month, valueEur: null, contributionsEur: 0 });
  }

  const assets = [...holdings.values()].map((holding) => {
    const latest = holding.snapshots.reduce((current, snapshot) => (
      !current || snapshot.month > current.month ? snapshot : current
    ), null);
    let assetContributionsEur = 0;
    const assetHistory = [...timeline.keys()].sort().map((month) => {
      const monthRows = monthly.filter((row) => row.investment === holding.investment && row.month === month);
      assetContributionsEur += monthRows.reduce(
        (sum, row) => sum + toEur(row.contribution, row.currency, row.inrPerEur),
        0,
      );
      const snapshot = holding.snapshots.find((item) => item.month === month);
      const valuationDate = monthEndDate(month);
      return {
        month,
        cumulativeContributionsEur: assetContributionsEur,
        valueEur: snapshot?.valueEur ?? null,
        xirr: snapshot
          ? calculateXirr([
            ...holding.flows.filter((flow) => flow.date <= valuationDate),
            { date: valuationDate, amount: snapshot.valueEur },
          ])
          : null,
        inrXirr: holding.originalCurrency === "INR" && snapshot
          ? calculateXirr([
            ...holding.originalFlows.filter((flow) => flow.date <= valuationDate),
            { date: valuationDate, amount: snapshot.originalValue },
          ])
          : null,
      };
    });
    const remainingOriginalCostBasis = holding.originalContribution - holding.originalSoldCostBasis;
    const unrealizedProfitOriginal = (latest?.originalValue ?? 0) - remainingOriginalCostBasis;
    const latestValuationDate = latest ? monthEndDate(latest.month) : null;
    const realizedProfitEur = holding.realizedProfitEur;
    const unrealizedProfitEur = (latest?.valueEur ?? 0) - (holding.contributionEur - holding.soldCostBasisEur);
    const dividendsInterestEur = holding.dividendsInterestEur;
    const totalProfitOriginal = holding.originalRealizedProfit + unrealizedProfitOriginal;
    const totalProfitEur = realizedProfitEur + unrealizedProfitEur;
    const currentlyInvestedOriginal = holding.hasUnpricedSales
      ? null
      : remainingOriginalCostBasis;
    const currentlyInvestedEur = holding.hasUnpricedSales
      ? null
      : holding.contributionEur - holding.soldCostBasisEur;
    const externalInvestedOriginal = holding.originalContribution - holding.originalReinvested;
    const reinvestedEur = holding.reinvestedEur;
    const externalInvestedEur = holding.contributionEur - reinvestedEur;
    const absoluteReturnOriginalPct = externalInvestedOriginal === 0
      ? null
      : totalProfitOriginal / externalInvestedOriginal;
    const absoluteReturnPct = externalInvestedEur === 0 ? null : totalProfitEur / externalInvestedEur;
    return {
      investment: holding.investment,
      importedOrder: holding.importedOrder,
      originalCurrency: holding.originalCurrency,
      originalContribution: holding.originalContribution,
      valueEur: latest?.valueEur ?? 0,
      originalValue: latest?.originalValue ?? 0,
      country: latest?.country ?? "Unallocated",
      countryWeights: latest?.countryWeights ?? [{ country: "Unallocated", weight: 100 }],
      countryReference: latest?.countryReference ?? null,
      countryReferenceUrl: latest?.countryReferenceUrl ?? null,
      latestMonth: latest?.month ?? null,
      contributionEur: holding.contributionEur,
      reinvestedEur,
      originalReinvested: holding.originalReinvested,
      externalInvestedEur,
      externalInvestedOriginal,
      currentlyInvestedEur,
      currentlyInvestedOriginal,
      remainingCostBasisEur: holding.contributionEur - holding.soldCostBasisEur,
      history: assetHistory,
      inrXirr: holding.originalCurrency === "INR"
        ? calculateXirr([
          ...holding.originalFlows.filter((flow) => !latestValuationDate || flow.date <= latestValuationDate),
          ...(latest ? [{ date: monthEndDate(latest.month), amount: latest.originalValue }] : []),
        ])
        : null,
      dividendsInterestOriginal: holding.originalDividendsInterest,
      dividendsInterestEur,
      realizedProfitOriginal: holding.hasUnpricedSales ? null : holding.originalRealizedProfit,
      unrealizedProfitOriginal: holding.hasUnpricedSales ? null : unrealizedProfitOriginal,
      totalProfitOriginal: holding.hasUnpricedSales ? null : totalProfitOriginal,
      absoluteReturnOriginalPct: holding.hasUnpricedSales ? null : absoluteReturnOriginalPct,
      realizedProfitEur: holding.hasUnpricedSales ? null : realizedProfitEur,
      unrealizedProfitEur: holding.hasUnpricedSales ? null : unrealizedProfitEur,
      totalProfitEur: holding.hasUnpricedSales ? null : totalProfitEur,
      absoluteReturnPct: holding.hasUnpricedSales ? null : absoluteReturnPct,
      profitAvailable: !holding.hasUnpricedSales,
      xirr: calculateXirr([
        ...holding.flows.filter((flow) => !latestValuationDate || flow.date <= latestValuationDate),
        ...(latest ? [{ date: monthEndDate(latest.month), amount: latest.valueEur }] : []),
      ]),
    };
  });

  const latestMonth = [...timeline.keys()].sort().at(-1);
  const latestValuationMonth = assets.reduce((latest, asset) => (
    asset.latestMonth && (!latest || asset.latestMonth > latest) ? asset.latestMonth : latest
  ), null);
  const currentValueEur = assets.reduce((sum, asset) => sum + asset.valueEur, 0);
  const canCalculateProfit = !hasUnpricedSales;
  const realizedProfitEur = canCalculateProfit
    ? assets.reduce((sum, asset) => sum + asset.realizedProfitEur, 0)
    : null;
  const unrealizedProfitEur = canCalculateProfit
    ? assets.reduce((sum, asset) => sum + asset.unrealizedProfitEur, 0)
    : null;
  const dividendsInterestEur = assets.reduce((sum, asset) => sum + asset.dividendsInterestEur, 0);
  const finalDate = latestValuationMonth ? monthEndDate(latestValuationMonth) : null;
  const latestValuationDates = new Map(assets.map((asset) => [
    asset.investment,
    asset.latestMonth ? monthEndDate(asset.latestMonth) : null,
  ]));
  const portfolioFlowsThroughValuation = portfolioFlows.filter((flow) => {
    const assetValuationDate = latestValuationDates.get(flow.investment);
    return (!finalDate || flow.date <= finalDate)
      && (!assetValuationDate || flow.date <= assetValuationDate);
  });
  const portfolioXirr = calculateXirr([
    ...portfolioFlowsThroughValuation,
    ...(finalDate ? [{ date: finalDate, amount: currentValueEur }] : []),
  ]);
  const inrAssets = [...holdings.values()]
    .filter((holding) => holding.originalCurrency === "INR")
    .map((holding) => {
      const latest = holding.snapshots.reduce((current, snapshot) => (
        !current || snapshot.month > current.month ? snapshot : current
      ), null);
      return { holding, latest };
    });
  const latestInrMonth = inrAssets.reduce((latestMonth, { latest }) => (
    latest && (!latestMonth || latest.month > latestMonth) ? latest.month : latestMonth
  ), null);
  const inrEndDate = latestInrMonth ? monthEndDate(latestInrMonth) : null;
  const inrFlows = inrAssets.flatMap(({ holding, latest }) => holding.originalFlows
    .filter((flow) => (!inrEndDate || flow.date <= inrEndDate)
      && (!latest || flow.date <= monthEndDate(latest.month))));
  const inrEurFlows = inrAssets.flatMap(({ holding, latest }) => holding.flows
    .filter((flow) => (!inrEndDate || flow.date <= inrEndDate)
      && (!latest || flow.date <= monthEndDate(latest.month))));
  const latestInrValue = inrAssets.reduce((sum, { latest }) => sum + (latest?.originalValue ?? 0), 0);
  const latestInrValueEur = inrAssets.reduce((sum, { latest }) => sum + (latest?.valueEur ?? 0), 0);
  const inrPortfolioXirr = calculateXirr([
    ...inrFlows,
    ...(inrEndDate ? [{ date: inrEndDate, amount: latestInrValue }] : []),
  ]);
  const inrPortfolioEurXirr = calculateXirr([
    ...inrEurFlows,
    ...(inrEndDate ? [{ date: inrEndDate, amount: latestInrValueEur }] : []),
  ]);
  const history = [...timeline.values()].sort((a, b) => a.month.localeCompare(b.month));
  for (const point of history) point.valueEur = null;
  for (const asset of assets) {
    let latestValue = null;
    asset.history.forEach((point, index) => {
      if (Number.isFinite(point.valueEur)) latestValue = point.valueEur;
      if (latestValue != null) {
        history[index].valueEur = (history[index].valueEur ?? 0) + latestValue;
      }
    });
  }
  let cumulativeContributionsEur = 0;
  for (const point of history) {
    cumulativeContributionsEur += point.contributionsEur;
    point.cumulativeContributionsEur = cumulativeContributionsEur;
    const valuationDate = monthEndDate(point.month);
    point.xirr = point.hasSnapshot && Number.isFinite(point.valueEur)
      ? calculateXirr([
      ...portfolioFlows.filter((flow) => {
        const assetValuationDate = latestValuationDates.get(flow.investment);
        return flow.date <= valuationDate && (!assetValuationDate || flow.date <= assetValuationDate);
      }),
        { date: valuationDate, amount: point.valueEur },
      ])
      : null;
  }

  return {
    assets: assets.sort((a, b) => b.totalProfitEur - a.totalProfitEur),
    history,
    currentValueEur,
    totalContributionsEur: totalContributions,
    externalInvestedEur: assets.reduce((sum, asset) => sum + asset.externalInvestedEur, 0),
    reinvestedEur: assets.reduce((sum, asset) => sum + asset.reinvestedEur, 0),
    currentlyInvestedEur: assets.some((asset) => asset.currentlyInvestedEur == null)
      ? null
      : assets.reduce((sum, asset) => sum + asset.currentlyInvestedEur, 0),
    totalWithdrawalsEur: totalWithdrawals,
    realizedProfitEur,
    unrealizedProfitEur,
    totalProfitEur: canCalculateProfit ? realizedProfitEur + unrealizedProfitEur : null,
    portfolioXirr,
    inrPortfolioXirr,
    inrPortfolioEurXirr,
    inrFxImpact: inrPortfolioXirr == null || inrPortfolioEurXirr == null
      ? null
      : inrPortfolioEurXirr - inrPortfolioXirr,
    latestMonth,
  };
}
