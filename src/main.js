import { calculatePortfolio, toEur } from "./analytics.js";
import "./style.css";

const STORAGE_KEY = "personal-investment-tracker-v1";
const COLORS = ["#397e69", "#8bb79c", "#e7a35a", "#627d98", "#bb7c8b", "#9d8bd4", "#b3a16a"];
const app = document.querySelector("#app");
const fileInput = document.createElement("input");
fileInput.type = "file";
fileInput.accept = ".xlsx";
fileInput.hidden = true;
document.body.append(fileInput);

let portfolio = { monthly: [], transactions: [] };
let storageNotice = "";
let sortBy = "profit";

try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    portfolio = JSON.parse(saved);
    if (!Array.isArray(portfolio.monthly) || !Array.isArray(portfolio.transactions)) {
      throw new Error("Saved portfolio data has an unexpected format.");
    }
  }
} catch (error) {
  storageNotice = `Saved data could not be read: ${error.message}. Your browser data was not changed.`;
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}[character]));
const money = (value, fractionDigits = 0) => new Intl.NumberFormat("en-IE", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: fractionDigits,
}).format(Number.isFinite(value) ? value : 0);
const displayMoney = (value, fractionDigits = 0) => value == null ? "—" : money(value, fractionDigits);
const percent = (value) => value == null ? "—" : `${(value * 100).toFixed(1)}%`;
const signedClass = (value) => value == null ? "neutral" : value >= 0 ? "positive" : "negative";

function savePortfolio(next) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    portfolio = next;
    storageNotice = "";
    render();
  } catch (error) {
    storageNotice = `Could not save this portfolio in your browser: ${error.message}`;
    render();
  }
}

function lineChart(history) {
  if (!history.length) return '<div class="chart-empty">Import monthly values to see your portfolio history.</div>';
  const width = 720;
  const height = 250;
  const left = 54;
  const right = 18;
  const top = 14;
  const bottom = 34;
  const values = history.flatMap((point) => [point.valueEur, point.cumulativeContributionsEur]).filter(Number.isFinite);
  const max = Math.max(...values, 1);
  const x = (index) => left + (history.length === 1 ? 0 : index * (width - left - right) / (history.length - 1));
  const y = (value) => height - bottom - (value / max) * (height - top - bottom);
  const lineSegments = (accessor, className) => {
    const segments = [];
    let segment = [];
    history.forEach((point, index) => {
      const value = accessor(point);
      if (Number.isFinite(value)) segment.push(`${x(index)},${y(value)}`);
      else if (segment.length) {
        segments.push(`<polyline points="${segment.join(" ")}" class="chart-line ${className}"/>`);
        segment = [];
      }
    });
    if (segment.length) segments.push(`<polyline points="${segment.join(" ")}" class="chart-line ${className}"/>`);
    return segments.join("");
  };
  const grid = [0, 0.5, 1].map((fraction) => {
    const lineY = top + fraction * (height - top - bottom);
    const label = money(max * (1 - fraction));
    return `<line x1="${left}" x2="${width - right}" y1="${lineY}" y2="${lineY}" class="grid-line"/><text x="${left - 8}" y="${lineY + 4}" text-anchor="end" class="axis-label">${label}</text>`;
  }).join("");
  const labelIndices = [...new Set([0, Math.floor((history.length - 1) / 2), history.length - 1])];
  const labels = labelIndices.map((index) => `<text x="${x(index)}" y="${height - 8}" text-anchor="middle" class="axis-label">${escapeHtml(history[index].month)}</text>`).join("");
  const dots = history.map((point, index) => Number.isFinite(point.valueEur)
    ? `<circle cx="${x(index)}" cy="${y(point.valueEur)}" r="3.5" class="chart-dot"><title>${escapeHtml(point.month)} · ${money(point.valueEur)}</title></circle>`
    : "").join("");
  return `<svg class="line-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Portfolio value compared with cumulative contributions">
    ${grid}
    ${lineSegments((point) => point.cumulativeContributionsEur, "contributions-line")}
    ${lineSegments((point) => point.valueEur, "value-line")}
    ${dots}${labels}
  </svg>`;
}

function countryAllocation(assets) {
  const groups = new Map();
  for (const asset of assets) {
    for (const { country, weight } of asset.countryWeights) {
      groups.set(country, (groups.get(country) ?? 0) + asset.valueEur * weight / 100);
    }
  }
  const entries = [...groups.entries()].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, value]) => sum + value, 0);
  if (!total) return '<div class="chart-empty">Country allocation appears after importing current values.</div>';
  let offset = 0;
  const segments = entries.map(([country, value], index) => {
    const share = value / total;
    const color = COLORS[index % COLORS.length];
    const segment = `<circle class="donut-segment" cx="70" cy="70" r="52" fill="none" stroke="${color}" stroke-width="16" stroke-dasharray="${share * 326.73} ${326.73 - share * 326.73}" stroke-dashoffset="${-offset}"><title>${escapeHtml(country)} · ${percent(share)}</title></circle>`;
    offset += share * 326.73;
    return segment;
  }).join("");
  const legend = entries.map(([country, value], index) => `<div class="legend-row"><span class="legend-name"><i style="--swatch:${COLORS[index % COLORS.length]}"></i>${escapeHtml(country)}</span><strong>${percent(value / total)}</strong></div>`).join("");
  return `<div class="allocation"><svg class="donut" viewBox="0 0 140 140" role="img" aria-label="Current portfolio allocation by country">${segments}<text x="70" y="67" text-anchor="middle" class="donut-value">${money(total)}</text><text x="70" y="84" text-anchor="middle" class="donut-label">TOTAL VALUE</text></svg><div class="legend">${legend}</div></div>`;
}

function assetRows(assets) {
  if (!assets.length) return '<tr><td colspan="7" class="table-empty">Import a workbook to see your investments.</td></tr>';
  return assets.map((asset, index) => `<tr>
    <td><span class="rank">${String(index + 1).padStart(2, "0")}</span><button class="asset-link" data-investment="${escapeHtml(asset.investment)}">${escapeHtml(asset.investment)}</button><span class="asset-country">${escapeHtml(asset.country)}</span></td>
    <td>${money(asset.contributionEur)}</td>
    <td>${money(asset.valueEur)}</td>
    <td class="${signedClass(asset.totalProfitEur)}">${displayMoney(asset.totalProfitEur)}</td>
    <td class="${signedClass(asset.absoluteReturnPct)}">${percent(asset.absoluteReturnPct)}</td>
    <td class="${signedClass(asset.xirr ?? 0)}">${percent(asset.xirr)}</td>
    <td class="${signedClass(asset.realizedProfitEur)}">${displayMoney(asset.realizedProfitEur)}</td>
  </tr>`).join("");
}

function showInvestmentDetails(asset) {
  const monthlyRows = portfolio.monthly
    .filter((row) => row.investment === asset.investment)
    .sort((a, b) => a.month.localeCompare(b.month));
  const transactions = portfolio.transactions
    .filter((transaction) => transaction.investment === asset.investment)
    .sort((a, b) => a.date.localeCompare(b.date));
  const byMonth = new Map();
  for (const transaction of transactions) {
    const month = transaction.date.slice(0, 7);
    const item = byMonth.get(month) ?? { proceeds: 0, withdrawn: 0, costBasis: 0, hasUnknownBasis: false };
    const amountEur = toEur(transaction.amount, transaction.currency, transaction.inrPerEur);
    item.proceeds += transaction.type === "sale" ? amountEur : 0;
    item.withdrawn += transaction.type === "withdrawal" ? amountEur : 0;
    if (transaction.type === "sale" && transaction.costBasis == null) item.hasUnknownBasis = true;
    if (transaction.type === "sale" && transaction.costBasis != null) {
      item.costBasis += toEur(transaction.costBasis, transaction.currency, transaction.inrPerEur);
    }
    byMonth.set(month, item);
  }
  const historyRows = monthlyRows.map((row) => {
    const sale = byMonth.get(row.month);
    return `<tr><td>${escapeHtml(row.month)}</td><td>${money(toEur(row.contribution, row.currency, row.inrPerEur))}</td><td>${sale ? money(sale.proceeds) : "—"}</td><td>${sale ? money(sale.withdrawn) : "—"}</td><td>${sale?.hasUnknownBasis ? "—" : sale ? money(sale.costBasis) : "—"}</td><td>${row.hasValue === false || row.value == null ? "—" : money(toEur(row.value, row.currency, row.inrPerEur))}</td></tr>`;
  }).join("");
  const countryRows = asset.countryWeights.map(({ country, weight }) => {
    const amount = asset.valueEur * weight / 100;
    return `<tr><td>${escapeHtml(country)}</td><td>${weight.toFixed(2)}%</td><td>${money(amount, 2)}</td></tr>`;
  }).join("");
  const dialog = document.querySelector("#investment-dialog");
  const source = asset.countryReferenceUrl
    ? `<a href="${escapeHtml(asset.countryReferenceUrl)}" target="_blank" rel="noreferrer">${escapeHtml(asset.countryReference)}</a>`
    : escapeHtml(asset.countryReference ?? "");
  dialog.innerHTML = `<div class="detail-dialog-header"><div><p class="eyebrow">INVESTMENT DETAILS</p><h2>${escapeHtml(asset.investment)}</h2><p class="detail-subtitle">Invested ${money(asset.contributionEur)} · Current value ${money(asset.valueEur)} · Absolute return ${percent(asset.absoluteReturnPct)} · XIRR ${percent(asset.xirr)}</p></div><button class="dialog-close" aria-label="Close details">×</button></div>
    ${asset.countryWeights.length > 1 || asset.countryWeights[0]?.country !== "Unallocated" ? `<section class="detail-section"><h3>Estimated country exposure</h3><div class="detail-table-wrap"><table><thead><tr><th>COUNTRY / REGION</th><th>INDEX WEIGHT</th><th>YOUR EXPOSURE</th></tr></thead><tbody>${countryRows}</tbody></table></div><p class="detail-note">${source ? `Reference: ${source}. ` : ""}Benchmark index weights are indicative, not a live breakdown of this specific fund. “Other” groups countries not listed individually.</p></section>` : ""}
    <section class="detail-section"><h3>Monthly history & transactions</h3><div class="detail-table-wrap"><table><thead><tr><th>MONTH</th><th>INVESTED</th><th>SALE PROCEEDS</th><th>WITHDRAWN</th><th>COST BASIS</th><th>CURRENT VALUE</th></tr></thead><tbody>${historyRows || '<tr><td colspan="6">No monthly history available.</td></tr>'}</tbody></table></div></section>`;
  dialog.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.showModal();
}

function render() {
  const metrics = calculatePortfolio(portfolio.monthly, portfolio.transactions);
  const hasData = portfolio.monthly.length > 0;
  const rankedAssets = [...metrics.assets].sort((a, b) => {
    if (sortBy === "xirr") {
      if (a.xirr == null) return b.xirr == null ? 0 : 1;
      if (b.xirr == null) return -1;
      return b.xirr - a.xirr;
    }
    if (a.totalProfitEur == null) return b.totalProfitEur == null ? 0 : 1;
    if (b.totalProfitEur == null) return -1;
    return b.totalProfitEur - a.totalProfitEur;
  });
  app.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <a class="brand" href="#" aria-label="Portfolio home"><span class="brand-mark">P</span><span>PORTFOLIO<span class="brand-light"> / PRIVATE TRACKER</span></span></a>
        <div class="top-actions">
          <span class="local-status"><i></i> SAVED ON THIS DEVICE</span>
          <button class="button button-outline" id="template-button">Download template</button>
          <button class="button button-primary" id="import-button"><span class="plus">+</span> Import workbook</button>
        </div>
      </header>
      ${storageNotice ? `<div class="notice notice-error">${escapeHtml(storageNotice)}</div>` : ""}
      <main>
        <section class="intro">
          <div><p class="eyebrow">PERSONAL WEALTH OVERVIEW <span class="eyebrow-dot"></span> ${hasData ? `UPDATED THROUGH ${escapeHtml(metrics.latestMonth)}` : "READY WHEN YOU ARE"}</p>
            <h1>Your money,<br /><span>in perspective.</span></h1>
            <p class="intro-copy">A clear view of your investments across currencies, over time.</p>
          </div>
          <div class="privacy-note"><span class="privacy-icon">◈</span><span><strong>Private by design</strong><small>Your spreadsheets stay in this browser.<br />Nothing is uploaded or synced.</small></span></div>
        </section>

        ${!hasData ? `<section class="welcome-card">
          <div class="welcome-symbol">↗</div><div class="welcome-copy"><p class="eyebrow">GET STARTED</p><h2>Bring your portfolio into focus.</h2><p>Import your workbook with Summary_Invested and Current_Value. The withdrawls and Sale_Cost_Basis sheets are optional.</p></div>
          <div class="welcome-actions"><button class="button button-primary" id="welcome-import">Import a workbook</button><button class="text-button" id="welcome-template">Download the workbook template <span>↗</span></button></div>
        </section>` : ""}

        <section class="metric-grid" aria-label="Portfolio summary">
          <article class="metric-card metric-primary"><div class="metric-label">CURRENT PORTFOLIO VALUE <span class="metric-icon">◷</span></div><div class="metric-value">${money(metrics.currentValueEur)}</div><div class="metric-foot">Latest snapshot · EUR</div></article>
          <article class="metric-card"><div class="metric-label">UNREALISED PROFIT</div><div class="metric-value ${signedClass(metrics.unrealizedProfitEur)}">${displayMoney(metrics.unrealizedProfitEur)}</div><div class="metric-foot">${metrics.unrealizedProfitEur == null ? "Add sale cost basis to calculate profit" : "On current holdings"}</div></article>
          <article class="metric-card"><div class="metric-label">REALISED PROFIT</div><div class="metric-value ${signedClass(metrics.realizedProfitEur)}">${displayMoney(metrics.realizedProfitEur)}</div><div class="metric-foot">${metrics.realizedProfitEur == null ? "Add sale cost basis to calculate profit" : "Recorded sales · cost basis provided"}</div></article>
          <article class="metric-card"><div class="metric-label">PORTFOLIO XIRR</div><div class="metric-value">${percent(metrics.portfolioXirr)}</div><div class="metric-foot">Annualised · contributions dated mid-month</div></article>
        </section>

        <section class="chart-grid">
          <article class="panel performance-panel"><div class="panel-heading"><div><p class="eyebrow">GROWTH OVER TIME</p><h2>Value & contributions</h2></div><span class="period-pill">${metrics.history.length ? `${metrics.history.length} MONTHS` : "MONTHLY VIEW"}</span></div>
            ${lineChart(metrics.history)}
            <div class="chart-legend"><span><i class="legend-value"></i> Portfolio value</span><span><i class="legend-contributions"></i> Cumulative contributions</span></div>
          </article>
          <article class="panel allocation-panel"><div class="panel-heading"><div><p class="eyebrow">WHERE IT'S INVESTED</p><h2>Country allocation</h2></div><span class="subtle-label">BY CURRENT VALUE</span></div>${countryAllocation(metrics.assets)}</article>
        </section>

        <section class="panel investments-panel">
          <div class="panel-heading investments-heading"><div><p class="eyebrow">PERFORMANCE</p><h2>Investment breakdown</h2><p class="section-copy">Absolute return is total profit divided by total amount invested. Select an investment for history and country exposure.</p></div>
            ${hasData ? `<div class="heading-tools"><label class="sort-control"><span>RANK BY</span><select id="sort-select" aria-label="Rank investments by"><option value="profit" ${sortBy === "profit" ? "selected" : ""}>Total profit</option><option value="xirr" ${sortBy === "xirr" ? "selected" : ""}>XIRR</option></select></label><div class="total-profit"><span>REALIZED + UNREALIZED</span><strong class="${signedClass(metrics.totalProfitEur)}">${displayMoney(metrics.totalProfitEur)}</strong></div></div>` : ""}
          </div>
          <div class="table-wrap"><table><thead><tr><th>INVESTMENT</th><th>INVESTED</th><th>CURRENT VALUE</th><th>TOTAL PROFIT</th><th>ABS. RETURN</th><th>XIRR</th><th>REALISED</th></tr></thead><tbody>${assetRows(rankedAssets)}</tbody></table></div>
        </section>

        <footer class="footer"><div><span class="footer-logo">P</span><span>Built for a more considered view of your wealth.</span></div><div class="footer-actions">${hasData ? '<button class="text-button danger-button" id="clear-button">Clear local portfolio</button>' : ""}<span>EUR reporting · Local storage only</span></div></footer>
        <p class="disclaimer">For personal tracking and informational purposes only. This app does not provide investment or tax advice.</p>
      </main>
    </div>`;
  app.insertAdjacentHTML("beforeend", '<dialog class="detail-dialog" id="investment-dialog"></dialog>');
  document.querySelectorAll(".asset-link").forEach((button) => {
    button.addEventListener("click", () => {
      const asset = metrics.assets.find((entry) => entry.investment === button.dataset.investment);
      if (asset) showInvestmentDetails(asset);
    });
  });
  document.querySelector("#import-button")?.addEventListener("click", () => fileInput.click());
  document.querySelector("#welcome-import")?.addEventListener("click", () => fileInput.click());
  const downloadTemplate = async () => (await import("./importer.js")).downloadTemplate();
  document.querySelector("#template-button")?.addEventListener("click", downloadTemplate);
  document.querySelector("#welcome-template")?.addEventListener("click", downloadTemplate);
  document.querySelector("#sort-select")?.addEventListener("change", (event) => {
    sortBy = event.target.value;
    render();
  });
  document.querySelector("#clear-button")?.addEventListener("click", () => {
    if (window.confirm("Clear all investment data saved in this browser? This cannot be undone.")) {
      localStorage.removeItem(STORAGE_KEY);
      portfolio = { monthly: [], transactions: [] };
      render();
    }
  });
}

fileInput.addEventListener("change", async () => {
  const [file] = fileInput.files ?? [];
  fileInput.value = "";
  if (!file) return;
  if (!window.confirm("Importing this workbook replaces the portfolio currently saved in this browser.")) return;
  try {
    const { parseWorkbook } = await import("./importer.js");
    const imported = parseWorkbook(await file.arrayBuffer());
    savePortfolio(imported);
  } catch (error) {
    window.alert(`Could not import workbook: ${error.message}`);
  }
});

render();
