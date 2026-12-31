export function toEur(amount, currency, inrPerEur = 1) {
  if (currency === "EUR") return amount;
  if (currency === "INR" && inrPerEur > 0) return amount / inrPerEur;
  throw new Error(`Cannot convert ${currency} to EUR using the supplied exchange rate.`);
}

export function calculateCountryAllocation(assets) {
  const groups = new Map();
  for (const asset of assets) {
    for (const { country, weight } of asset.countryWeights) {
      groups.set(country, (groups.get(country) ?? 0) + asset.contributionEur * weight / 100);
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

function externalPortfolioFlows(flows) {
  const sales = flows
    .map((flow, index) => ({ flow, index, remaining: flow.type === "sale" ? flow.amount : 0 }))
    .filter(({ remaining }) => remaining > 0)
    .sort((a, b) => a.flow.date.localeCompare(b.flow.date));
  const matchedByIndex = new Map();
  const reinvestments = flows
    .map((flow, index) => ({ flow, index }))
    .filter(({ flow }) => flow.reinvestedAmount > 0)
    .sort((a, b) => a.flow.date.localeCompare(b.flow.date));

  for (const reinvestment of reinvestments) {
    let remaining = reinvestment.flow.reinvestedAmount;
    for (const sale of sales) {
      if (sale.flow.date.slice(0, 7) > reinvestment.flow.date.slice(0, 7)) break;
      if (sale.remaining <= 0) continue;
      const matched = Math.min(remaining, sale.remaining);
      sale.remaining -= matched;
      remaining -= matched;
      matchedByIndex.set(sale.index, (matchedByIndex.get(sale.index) ?? 0) + matched);
      matchedByIndex.set(reinvestment.index, (matchedByIndex.get(reinvestment.index) ?? 0) + matched);
      if (remaining <= 0) break;
    }
  }

  return flows
    .map((flow, index) => {
      const matched = matchedByIndex.get(index) ?? 0;
      const amount = flow.type === "sale"
        ? flow.amount - matched
        : flow.reinvestedAmount > 0 ? flow.amount + matched : flow.amount;
      return { ...flow, amount: Math.abs(amount) < 1e-8 ? 0 : amount };
    })
    .filter((flow) => flow.amount !== 0);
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
    holding.flows.push({
      date: `${row.month}-15`,
      amount: -contributionEur,
      type: "contribution",
      reinvestedAmount: reinvestedContributionEur,
    });
    holding.originalFlows.push({
      date: `${row.month}-15`,
      amount: -(row.originalContribution ?? row.contribution),
      type: "contribution",
      reinvestedAmount: originalReinvestedContribution,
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
    portfolioFlows.push({
      date: `${row.month}-15`,
      amount: -contributionEur,
      type: "contribution",
      reinvestedAmount: reinvestedContributionEur,
    });
    totalContributions += contributionEur;

    const point = timeline.get(row.month) ?? { month: row.month, valueEur: null, contributionsEur: 0 };
    if (hasValue) point.valueEur = (point.valueEur ?? 0) + valueEur;
    point.contributionsEur += contributionEur;
    timeline.set(row.month, point);
  }

  for (const transaction of transactions) {
    const holding = holdings.get(transaction.investment);
    const amountEur = toEur(transaction.amount, transaction.currency, transaction.inrPerEur);
    const originalAmount = transaction.originalAmount ?? transaction.amount;
    if (transaction.type === "withdrawal") {
      portfolioFlows.push({ date: transaction.date, amount: amountEur, type: transaction.type });
      totalWithdrawals += amountEur;
      if (holding) {
        holding.flows.push({ date: transaction.date, amount: amountEur, type: transaction.type });
        holding.originalFlows.push({ date: transaction.date, amount: originalAmount, type: transaction.type });
      }
      continue;
    }

    portfolioFlows.push({ date: transaction.date, amount: amountEur, type: transaction.type });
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
        holding.flows.push({ date: transaction.date, amount: amountEur, type: transaction.type });
        holding.originalFlows.push({ date: transaction.date, amount: originalAmount, type: transaction.type });
      }
      continue;
    }

    if (transaction.costBasis == null) {
      hasUnpricedSales = true;
      if (holding) {
        holding.hasUnpricedSales = true;
        holding.flows.push({ date: transaction.date, amount: amountEur, type: transaction.type });
        holding.originalFlows.push({ date: transaction.date, amount: originalAmount, type: transaction.type });
      }
      continue;
    }
    const costBasisEur = toEur(transaction.costBasis, transaction.currency, transaction.inrPerEur);
    if (holding) {
      holding.realizedProfitEur += amountEur - costBasisEur;
      holding.originalRealizedProfit += originalAmount - (transaction.originalCostBasis ?? transaction.costBasis);
      holding.soldCostBasisEur += costBasisEur;
      holding.originalSoldCostBasis += transaction.originalCostBasis ?? transaction.costBasis;
      holding.flows.push({ date: transaction.date, amount: amountEur, type: transaction.type });
      holding.originalFlows.push({ date: transaction.date, amount: originalAmount, type: transaction.type });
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
    const latestSnapshotInrPerEur = [...holding.snapshots]
      .filter((snapshot) => Number.isFinite(snapshot.inrPerEur) && snapshot.inrPerEur > 0)
      .sort((a, b) => b.month.localeCompare(a.month))[0]?.inrPerEur;
    const latestInrPerEur = latestSnapshotInrPerEur
      ?? (holding.originalCurrency === "INR"
        && holding.originalContribution > 0
        && holding.contributionEur > 0
        ? holding.originalContribution / holding.contributionEur
        : null);
    const convertProfitEur = (amount) => {
      if (holding.originalCurrency !== "INR") return amount;
      if (amount === 0 && !latestInrPerEur) return 0;
      return toEur(amount, "INR", latestInrPerEur);
    };
    const realizedProfitEur = holding.originalCurrency === "INR"
      ? convertProfitEur(holding.originalRealizedProfit)
      : holding.realizedProfitEur;
    const unrealizedProfitEur = holding.originalCurrency === "INR"
      ? convertProfitEur(unrealizedProfitOriginal)
      : (latest?.valueEur ?? 0) - (holding.contributionEur - holding.soldCostBasisEur);
    const dividendsInterestEur = holding.originalCurrency === "INR"
      ? convertProfitEur(holding.originalDividendsInterest)
      : holding.dividendsInterestEur;
    const totalProfitOriginal = holding.originalRealizedProfit + unrealizedProfitOriginal;
    const absoluteReturnOriginalPct = holding.originalContribution === 0
      ? null
      : totalProfitOriginal / holding.originalContribution;
    const totalProfitEur = realizedProfitEur + unrealizedProfitEur;
    const currentlyInvestedOriginal = holding.hasUnpricedSales
      ? null
      : remainingOriginalCostBasis;
    const currentlyInvestedEur = holding.hasUnpricedSales
      ? null
      : holding.originalCurrency === "INR"
        ? convertProfitEur(currentlyInvestedOriginal)
        : holding.contributionEur - holding.soldCostBasisEur;
    const externalInvestedOriginal = holding.originalContribution - holding.originalReinvested;
    const reinvestedEur = holding.originalCurrency === "INR"
      ? convertProfitEur(holding.originalReinvested)
      : holding.reinvestedEur;
    const externalInvestedEur = holding.originalCurrency === "INR"
      ? convertProfitEur(externalInvestedOriginal)
      : holding.contributionEur - holding.reinvestedEur;
    return {
      investment: holding.investment,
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
      remainingCostBasisEur: holding.originalCurrency === "INR"
        ? convertProfitEur(remainingOriginalCostBasis)
        : holding.contributionEur - holding.soldCostBasisEur,
      history: assetHistory,
      inrXirr: holding.originalCurrency === "INR"
        ? calculateXirr([
          ...holding.originalFlows,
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
      absoluteReturnPct: holding.hasUnpricedSales
        ? null
        : holding.originalCurrency === "INR"
          ? absoluteReturnOriginalPct
          : holding.contributionEur === 0 ? null : totalProfitEur / holding.contributionEur,
      profitAvailable: !holding.hasUnpricedSales,
      xirr: calculateXirr([
        ...holding.flows,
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
  const portfolioXirr = calculateXirr([
    ...externalPortfolioFlows(portfolioFlows.filter((flow) => !finalDate || flow.date <= finalDate)),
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
  const inrFlows = externalPortfolioFlows(inrAssets.flatMap(({ holding }) => holding.originalFlows)
    .filter((flow) => !inrEndDate || flow.date <= inrEndDate));
  const inrEurFlows = externalPortfolioFlows(inrAssets.flatMap(({ holding }) => holding.flows)
    .filter((flow) => !inrEndDate || flow.date <= inrEndDate));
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
  let cumulativeContributionsEur = 0;
  for (const point of history) {
    cumulativeContributionsEur += point.contributionsEur;
    point.cumulativeContributionsEur = cumulativeContributionsEur;
    const valuationDate = monthEndDate(point.month);
    point.xirr = Number.isFinite(point.valueEur)
      ? calculateXirr([
        ...externalPortfolioFlows(portfolioFlows.filter((flow) => flow.date <= valuationDate)),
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
