import {
  applyCountryOverrides,
  calculateCountryAllocation,
  calculateInvestmentTypeAllocation,
  calculatePortfolio,
  guessInvestmentType,
  INVESTMENT_TYPES,
  rankAssets,
  toEur,
} from "./analytics.js";
import "./style.css";

const STORAGE_KEY = "personal-investment-tracker-v1";
const COLUMN_MAPPING_STORAGE_KEY = "personal-investment-tracker-column-mapping-v1";
const COLORS = ["#397e69", "#8bb79c", "#e7a35a", "#627d98", "#bb7c8b", "#9d8bd4", "#b3a16a"];
const INVESTMENT_COLUMNS = [
  ["totalInvested", "Total invested"],
  ["ownMoneyInvested", "Own money invested"],
  ["profitReinvested", "Profit reinvested"],
  ["currentlyInvested", "Currently invested"],
  ["currentValue", "Current value"],
  ["realized", "Realised"],
  ["unrealized", "Unrealised"],
  ["income", "Dividends / interests"],
  ["totalProfit", "Total profit"],
  ["absoluteReturn", "Absolute return"],
  ["xirr", "XIRR"],
];
const COLUMN_CALCULATIONS = {
  investment: {
    inrHolding: [
      { title: "INR amount", formula: "Workbook investment name", explanation: "Shown as entered in the imported workbook." },
      { title: "EUR equivalent", formula: "Not applicable", explanation: "An investment name is not converted." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "Workbook investment name", explanation: "Shown as entered in the imported workbook." },
    ],
  },
  totalInvested: {
    inrHolding: [
      { title: "INR amount", formula: "Σ INR purchase amounts", explanation: "Add every monthly INR purchase." },
      { title: "EUR equivalent", formula: "Σ (INR purchase amount ÷ purchase-row INR per EUR)", explanation: "Convert each purchase using the exchange rate from that purchase row, then add the results." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "Σ EUR purchase amounts", explanation: "Add every monthly EUR purchase." },
    ],
  },
  ownMoneyInvested: {
    inrHolding: [
      { title: "INR amount", formula: "INR purchases − INR profit reinvested", explanation: "Subtract the purchase portions funded by reinvested profit." },
      { title: "EUR equivalent", formula: "EUR purchase basis − EUR profit reinvested", explanation: "Convert purchases and reinvested portions at their purchase-row rates, then subtract." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "EUR purchases − EUR profit reinvested", explanation: "Subtract the purchase portions funded by reinvested profit." },
    ],
  },
  profitReinvested: {
    inrHolding: [
      { title: "INR amount", formula: "Σ INR reinvested profit portions", explanation: "Add the original INR amounts marked as reinvested in purchases." },
      { title: "EUR equivalent", formula: "Σ reinvested profit portions converted at purchase-row rates", explanation: "Convert each portion using the exchange rate from its purchase row, then add the results." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "Σ EUR reinvested profit portions", explanation: "Add the EUR amounts marked as reinvested in purchases." },
    ],
  },
  currentlyInvested: {
    inrHolding: [
      { title: "INR amount", formula: "INR purchases − sold INR cost basis", explanation: "Subtract the original INR cost basis of sold units. Unavailable if any sale is missing its cost basis." },
      { title: "EUR equivalent", formula: "Remaining INR cost basis × (EUR purchase basis ÷ INR purchase basis)", explanation: "Convert the remaining INR basis using the weighted-average purchase rate. A fully sold holding has zero remaining basis." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "EUR purchases − sold EUR cost basis", explanation: "Subtract the EUR cost basis of sold units. Unavailable if any sale is missing its cost basis." },
    ],
  },
  currentValue: {
    inrHolding: [
      { title: "INR amount", formula: "Latest INR value snapshot", explanation: "Use the investment's latest value row." },
      { title: "EUR equivalent", formula: "Latest INR value ÷ snapshot INR per EUR", explanation: "Convert the latest value using the exchange rate from that same value row." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "Latest EUR value snapshot", explanation: "Use the investment's latest value row." },
    ],
  },
  realized: {
    inrHolding: [
      { title: "INR amount", formula: "Σ (sale proceeds − sold cost basis) + Σ income + Σ signed fees", explanation: "Add sale gains, income, and fees in INR. Fees are negative." },
      { title: "EUR equivalent", formula: "Σ event amounts converted at each event's INR-per-EUR rate", explanation: "Convert sale proceeds, sold cost basis, income, and fees using the rate recorded for each event." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "Σ (sale proceeds − sold cost basis) + Σ income + Σ signed fees", explanation: "Add sale gains, income, and fees in EUR. Fees are negative." },
    ],
  },
  unrealized: {
    inrHolding: [
      { title: "INR amount", formula: "Latest INR value − remaining INR cost basis", explanation: "Compare the latest INR value with the original-currency cost basis still held." },
      { title: "EUR equivalent", formula: "Latest EUR value − remaining EUR cost basis", explanation: "The value uses the latest snapshot rate; remaining cost basis uses the weighted-average purchase rate." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "Latest EUR value − remaining EUR cost basis", explanation: "Compare the latest EUR value with the EUR cost basis still held." },
    ],
  },
  income: {
    inrHolding: [
      { title: "INR amount", formula: "Σ positive INR dividends and interest", explanation: "Add dividends and interest only. Fees are shown separately in realised profit." },
      { title: "EUR equivalent", formula: "Σ positive income amounts converted at each event rate", explanation: "Convert each dividend or interest amount using the rate recorded for that event." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "Σ positive EUR dividends and interest", explanation: "Add dividends and interest only. Fees are shown separately in realised profit." },
    ],
  },
  totalProfit: {
    inrHolding: [
      { title: "INR amount", formula: "Realised INR profit + unrealised INR profit", explanation: "Combine profit from completed sales and income with profit or loss on current holdings." },
      { title: "EUR equivalent", formula: "Realised EUR profit + unrealised EUR profit", explanation: "Combine realised and unrealised profit after each is calculated using its EUR conversion rules." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "Realised EUR profit + unrealised EUR profit", explanation: "Combine profit from completed sales and income with profit or loss on current holdings." },
    ],
  },
  absoluteReturn: {
    inrHolding: [
      { title: "INR amount", formula: "Total INR profit ÷ INR own money invested × 100%", explanation: "Cumulative profit as a percentage of purchases not funded by reinvested profit." },
      { title: "EUR equivalent", formula: "Total EUR profit ÷ EUR own money invested × 100%", explanation: "Calculate the return from the EUR amounts, so exchange-rate movement is included." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "Total EUR profit ÷ EUR own money invested × 100%", explanation: "Cumulative profit as a percentage of purchases not funded by reinvested profit." },
    ],
  },
  xirr: {
    inrHolding: [
      { title: "INR amount", formula: "Σ [INR cash flow ÷ (1 + annual return)^(days ÷ 365)] = 0", explanation: "Solve for the annual return using INR cash flows. Contributions are negative; the latest value is positive." },
      { title: "EUR equivalent", formula: "Σ [EUR cash flow ÷ (1 + annual return)^(days ÷ 365)] = 0", explanation: "Solve for the annual return using EUR-converted cash flows. Each INR event uses its recorded event rate." },
    ],
    eurHolding: [
      { title: "EUR amount", formula: "Σ [EUR cash flow ÷ (1 + annual return)^(days ÷ 365)] = 0", explanation: "Solve for the annual return using EUR cash flows. Contributions are negative; the latest value is positive." },
    ],
  },
};
const app = document.querySelector("#app");
const fileInput = document.createElement("input");
fileInput.type = "file";
fileInput.accept = ".xlsx";
fileInput.hidden = true;
document.body.append(fileInput);

let portfolio = { monthly: [], transactions: [], countryOverrides: {}, investmentTypes: {} };
let columnMapping = null;
let storageNotice = "";
let sortBy = "profit";
let sortThenBy = "";
let visibleInvestmentColumns = new Set([
  "currentlyInvested",
  "currentValue",
  "unrealized",
  "income",
  "totalProfit",
  "absoluteReturn",
  "xirr",
]);
let selectedChartInvestments = new Set();
let visibleChartMetrics = new Set(["invested", "value", "xirr"]);
const hiddenChartSeries = new Set();
let tableResizeObserver = null;

const isCashName = (name) => String(name ?? "").trim().replace(/\s+\((EUR|INR)\)$/i, "").toLowerCase() === "cash";

function excludeCash(data) {
  const cashRows = data.monthly.filter((row) => isCashName(row.investment));
  const latestCashMonth = cashRows
    .filter((row) => row.hasValue !== false && row.value != null)
    .map((row) => row.month)
    .sort()
    .at(-1);
  const cashBalanceEur = data.cashBalanceEur ?? (latestCashMonth
    ? cashRows
      .filter((row) => row.month === latestCashMonth && row.hasValue !== false && row.value != null)
      .reduce((sum, row) => sum + toEur(row.value, row.currency, row.inrPerEur), 0)
    : 0);
  return {
    ...data,
    monthly: data.monthly.filter((row) => !isCashName(row.investment)),
    transactions: data.transactions.filter((transaction) => !isCashName(transaction.investment)),
    cashBalanceEur,
  };
}

try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    portfolio = JSON.parse(saved);
    if (!Array.isArray(portfolio.monthly) || !Array.isArray(portfolio.transactions)) {
      throw new Error("Saved portfolio data has an unexpected format.");
    }
    portfolio = excludeCash(portfolio);
  }
  const savedColumnMapping = localStorage.getItem(COLUMN_MAPPING_STORAGE_KEY);
  if (savedColumnMapping) columnMapping = JSON.parse(savedColumnMapping);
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
const moneyInr = (value) => new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
}).format(Number.isFinite(value) ? value : 0);

function savePortfolio(next) {
  try {
    const normalized = excludeCash({
      ...next,
      countryOverrides: next.countryOverrides ?? portfolio.countryOverrides ?? {},
      investmentTypes: next.investmentTypes ?? portfolio.investmentTypes ?? {},
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    portfolio = normalized;
    storageNotice = "";
    render();
    return true;
  } catch (error) {
    storageNotice = `Could not save this portfolio in your browser: ${error.message}`;
    render();
    return false;
  }
}

function showColumnMappingDialog(buffer, options, parseWorkbook) {
  const dialog = document.querySelector("#column-mapping-dialog");
  const availableColumns = new Set(options.columns.map(({ index }) => index));
  const savedMapping = columnMapping
    && Array.isArray(columnMapping.eurColumns)
    && Array.isArray(columnMapping.inrColumns)
    && [...columnMapping.eurColumns, ...columnMapping.inrColumns].every((index) => availableColumns.has(index))
    && availableColumns.has(columnMapping.rateColumn)
    && ![...columnMapping.eurColumns, ...columnMapping.inrColumns].includes(columnMapping.rateColumn)
    ? columnMapping
    : options.defaults;
  const columnOptions = (selectedColumns) => options.columns.map(({ index, letter, name }) => (
    `<option value="${index}" ${selectedColumns.includes(index) ? "selected" : ""}>${letter} · ${escapeHtml(name)}</option>`
  )).join("");
  const rateOptions = options.columns.map(({ index, letter, name }) => (
    `<option value="${index}" ${savedMapping.rateColumn === index ? "selected" : ""}>${letter} · ${escapeHtml(name)}</option>`
  )).join("");
  dialog.innerHTML = `<div class="detail-dialog-header"><div><p class="eyebrow">WORKBOOK IMPORT</p><h2>Choose amount columns</h2><p class="detail-subtitle">These columns are shared by all monthly matrix sheets. The existing workbook layout is selected by default.</p></div><button class="dialog-close" type="button" aria-label="Close column mapping">×</button></div>
    <section class="detail-section"><div class="column-mapping-form">
      <label>EUR amount columns <small>Select every EUR investment column.</small><select id="eur-column-select" multiple size="7" aria-label="EUR amount columns">${columnOptions(savedMapping.eurColumns)}</select></label>
      <label>INR amount columns <small>Select every INR investment column.</small><select id="inr-column-select" multiple size="7" aria-label="INR amount columns">${columnOptions(savedMapping.inrColumns)}</select></label>
      <label>INR per EUR exchange-rate column<select id="rate-column-select" aria-label="INR per EUR exchange-rate column"><option value="">Select a column</option>${rateOptions}</select></label>
    </div><p class="detail-note">The month remains in column A. The existing default is EUR B–K, INR L–AB, and exchange rate AE.</p><p class="notice notice-error mapping-error" role="alert" hidden></p>
    <div class="column-mapping-actions"><button type="button" class="button button-outline" id="cancel-column-mapping">Cancel</button><button type="button" class="text-button column-mapping-reset" id="reset-column-mapping">Use default mapping</button><button type="button" class="button button-primary" id="confirm-column-mapping">Import workbook</button></div></section>`;
  dialog.showModal();
  dialog.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialog.querySelector("#cancel-column-mapping").addEventListener("click", () => dialog.close());
  dialog.querySelector("#reset-column-mapping").addEventListener("click", () => {
    for (const [selector, selected] of [
      ["#eur-column-select", options.defaults.eurColumns],
      ["#inr-column-select", options.defaults.inrColumns],
    ]) {
      dialog.querySelector(selector).querySelectorAll("option").forEach((option) => {
        option.selected = selected.includes(Number(option.value));
      });
    }
    dialog.querySelector("#rate-column-select").value = String(options.defaults.rateColumn ?? "");
    const message = dialog.querySelector(".mapping-error");
    message.textContent = "";
    message.hidden = true;
  });
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.querySelector("#confirm-column-mapping").addEventListener("click", () => {
    const mapping = {
      eurColumns: [...dialog.querySelector("#eur-column-select").selectedOptions].map((option) => Number(option.value)),
      inrColumns: [...dialog.querySelector("#inr-column-select").selectedOptions].map((option) => Number(option.value)),
      rateColumn: Number(dialog.querySelector("#rate-column-select").value),
    };
    try {
      const imported = parseWorkbook(buffer, mapping);
      columnMapping = mapping;
      let mappingStorageError = "";
      try {
        localStorage.setItem(COLUMN_MAPPING_STORAGE_KEY, JSON.stringify(mapping));
      } catch (error) {
        mappingStorageError = `Column mapping could not be saved in this browser: ${error.message}`;
      }
      dialog.close();
      if (savePortfolio(imported) && mappingStorageError) {
        storageNotice = mappingStorageError;
        render();
      }
    } catch (error) {
      const message = dialog.querySelector(".mapping-error");
      message.textContent = error.message;
      message.hidden = false;
    }
  });
}

function yearEndPoints(history) {
  const lastIndexByYear = new Map();
  history.forEach(({ month }, index) => {
    lastIndexByYear.set(month.slice(0, 4), index);
  });
  return [...lastIndexByYear].map(([year, index]) => ({ year, index }));
}

function lineChart(history) {
  if (!history.length) return '<div class="chart-empty">Import monthly values to see your portfolio history.</div>';
  const width = 720;
  const height = 250;
  const left = 54;
  const right = 48;
  const top = 14;
  const bottom = 34;
  const values = history.flatMap((point) => [point.valueEur, point.cumulativeContributionsEur]).filter(Number.isFinite);
  const max = Math.max(...values, 1);
  const xirrValues = history.map((point) => point.xirr).filter(Number.isFinite);
  const minXirr = Math.min(0, ...xirrValues);
  const maxXirr = Math.max(0, ...xirrValues);
  const xirrPadding = Math.max((maxXirr - minXirr) * 0.08, 0.01);
  const minXirrScale = minXirr - xirrPadding;
  const maxXirrScale = maxXirr + xirrPadding;
  const x = (index) => left + (history.length === 1 ? 0 : index * (width - left - right) / (history.length - 1));
  const y = (value) => height - bottom - (value / max) * (height - top - bottom);
  const yearEnds = yearEndPoints(history);
  const yXirr = (value) => height - bottom
    - ((value - minXirrScale) / (maxXirrScale - minXirrScale)) * (height - top - bottom);
  const lineSegments = (accessor, className, yScale = y) => {
    const segments = [];
    let segment = [];
    history.forEach((point, index) => {
      const value = accessor(point);
      if (Number.isFinite(value)) segment.push(`${x(index)},${yScale(value)}`);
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
  const yearEndGrid = yearEnds.map(({ index, year }) => (
    `<line x1="${x(index)}" x2="${x(index)}" y1="${top}" y2="${height - bottom}" class="year-end-grid-line"><title>${year} year end</title></line>`
  )).join("");
  const yearLabels = yearEnds.map(({ index, year }) => (
    `<text x="${x(index)}" y="${height - 8}" text-anchor="middle" class="axis-label year-end-label">${year}</text>`
  )).join("");
  const xirrAxis = [0, 0.5, 1].map((fraction) => {
    const rate = maxXirrScale * (1 - fraction) + minXirrScale * fraction;
    const lineY = top + fraction * (height - top - bottom);
    return `<text x="${width - right + 7}" y="${lineY + 4}" class="axis-label axis-label-right">${percent(rate)}</text>`;
  }).join("");
  const yearEndIndices = new Set(yearEnds.map(({ index }) => index));
  const labelIndices = [...new Set([0, Math.floor((history.length - 1) / 2), history.length - 1])]
    .filter((index) => !yearEndIndices.has(index));
  const labels = labelIndices.map((index) => `<text x="${x(index)}" y="${height - 8}" text-anchor="middle" class="axis-label">${escapeHtml(history[index].month)}</text>`).join("");
  const dots = history.map((point, index) => Number.isFinite(point.valueEur)
    ? `<circle cx="${x(index)}" cy="${y(point.valueEur)}" r="3.5" class="chart-dot"><title>${escapeHtml(point.month)} · ${money(point.valueEur)}</title></circle>`
    : "").join("");
  const xirrDots = history.map((point, index) => Number.isFinite(point.xirr)
    ? `<circle cx="${x(index)}" cy="${yXirr(point.xirr)}" r="3" class="chart-xirr-dot"><title>${escapeHtml(point.month)} · XIRR ${percent(point.xirr)}</title></circle>`
    : "").join("");
  return `<svg class="line-chart" id="portfolio-chart" viewBox="0 0 ${width} ${height}" role="slider" tabindex="0" aria-label="Portfolio chart with EUR values on the left axis and XIRR on the right axis. Vertical lines mark each year's final recorded month; hover or use arrow keys to inspect values." aria-valuemin="0" aria-valuemax="${history.length - 1}" aria-valuenow="0">
    ${grid}${yearEndGrid}${xirrAxis}
    ${lineSegments((point) => point.cumulativeContributionsEur, "contributions-line")}
    ${lineSegments((point) => point.valueEur, "value-line")}
    ${lineSegments((point) => point.xirr, "xirr-line", yXirr)}
    ${dots}${xirrDots}${labels}${yearLabels}
    <g id="chart-crosshair" visibility="hidden" aria-hidden="true">
      <line id="chart-vertical-line" class="chart-crosshair-line"/>
      <line id="chart-horizontal-line" class="chart-crosshair-line chart-crosshair-horizontal"/>
      <circle id="chart-crosshair-dot" r="5" class="chart-crosshair-dot"/>
      <circle id="chart-crosshair-xirr-dot" r="4" class="chart-crosshair-xirr-dot" visibility="hidden"/>
    </g>
    <g id="chart-tooltip" visibility="hidden" aria-hidden="true">
      <rect x="0" y="0" width="194" height="76" rx="6" class="chart-tooltip-bg"/>
      <text id="chart-tooltip-month" x="10" y="14" class="chart-tooltip-month"></text>
      <text id="chart-tooltip-value" x="10" y="31" class="chart-tooltip-value"></text>
      <text id="chart-tooltip-invested" x="10" y="48" class="chart-tooltip-invested"></text>
      <text id="chart-tooltip-xirr" x="10" y="65" class="chart-tooltip-xirr"></text>
    </g>
  </svg>`;
}

function bindChartInteraction(history) {
  const svg = document.querySelector("#portfolio-chart");
  if (!svg || !history.length) return;
  const left = 54;
  const right = 48;
  const top = 14;
  const width = 720;
  const height = 250;
  const bottom = 34;
  const values = history.flatMap((point) => [point.valueEur, point.cumulativeContributionsEur]).filter(Number.isFinite);
  const max = Math.max(...values, 1);
  const xirrValues = history.map((point) => point.xirr).filter(Number.isFinite);
  const minXirr = Math.min(0, ...xirrValues);
  const maxXirr = Math.max(0, ...xirrValues);
  const xirrPadding = Math.max((maxXirr - minXirr) * 0.08, 0.01);
  const minXirrScale = minXirr - xirrPadding;
  const maxXirrScale = maxXirr + xirrPadding;
  const yearEndLabels = new Map(yearEndPoints(history).map(({ year, index }) => [index, year]));
  const x = (index) => left + (history.length === 1 ? 0 : index * (width - left - right) / (history.length - 1));
  const y = (value) => height - bottom - (value / max) * (height - top - bottom);
  const yXirr = (value) => height - bottom
    - ((value - minXirrScale) / (maxXirrScale - minXirrScale)) * (height - top - bottom);
  const crosshair = svg.querySelector("#chart-crosshair");
  const vertical = svg.querySelector("#chart-vertical-line");
  const horizontal = svg.querySelector("#chart-horizontal-line");
  const dot = svg.querySelector("#chart-crosshair-dot");
  const xirrDot = svg.querySelector("#chart-crosshair-xirr-dot");
  const tooltip = svg.querySelector("#chart-tooltip");

  const showPoint = (index) => {
    const point = history[index];
    const pointX = x(index);
    const hasSnapshot = Number.isFinite(point.valueEur);
    const pointY = y(hasSnapshot ? point.valueEur : point.cumulativeContributionsEur);
    vertical.setAttribute("x1", pointX);
    vertical.setAttribute("x2", pointX);
    vertical.setAttribute("y1", top);
    vertical.setAttribute("y2", height - bottom);
    horizontal.setAttribute("x1", left);
    horizontal.setAttribute("x2", width - right);
    horizontal.setAttribute("y1", pointY);
    horizontal.setAttribute("y2", pointY);
    dot.setAttribute("cx", pointX);
    dot.setAttribute("cy", pointY);
    crosshair.setAttribute("visibility", "visible");
    const tooltipX = pointX > width - 210 ? pointX - 204 : pointX + 9;
    const tooltipY = Math.max(top + 3, Math.min(height - bottom - 80, pointY - 39));
    tooltip.setAttribute("transform", `translate(${tooltipX},${tooltipY})`);
    tooltip.setAttribute("visibility", "visible");
    if (Number.isFinite(point.xirr)) {
      xirrDot.setAttribute("cx", pointX);
      xirrDot.setAttribute("cy", yXirr(point.xirr));
      xirrDot.setAttribute("visibility", "visible");
    } else {
      xirrDot.setAttribute("visibility", "hidden");
    }
    const yearEnd = yearEndLabels.get(index);
    svg.querySelector("#chart-tooltip-month").textContent = yearEnd ? `${yearEnd} year end · ${point.month}` : point.month;
    svg.querySelector("#chart-tooltip-value").textContent = `Portfolio value: ${hasSnapshot ? money(point.valueEur) : "No snapshot"}`;
    svg.querySelector("#chart-tooltip-invested").textContent = `Invested to date: ${money(point.cumulativeContributionsEur)}`;
    svg.querySelector("#chart-tooltip-xirr").textContent = `Portfolio XIRR: ${percent(point.xirr)}`;
    svg.setAttribute("aria-valuenow", String(index));
    svg.setAttribute("aria-valuetext", `${point.month}; portfolio value ${hasSnapshot ? money(point.valueEur) : "no snapshot"}; invested to date ${money(point.cumulativeContributionsEur)}; portfolio XIRR ${percent(point.xirr)}`);
  };
  const hidePoint = () => {
    crosshair.setAttribute("visibility", "hidden");
    tooltip.setAttribute("visibility", "hidden");
  };
  const updateFromPointer = (event) => {
    const bounds = svg.getBoundingClientRect();
    const pointerX = (event.clientX - bounds.left) / bounds.width * width;
    const fraction = Math.max(0, Math.min(1, (pointerX - left) / (width - left - right)));
    showPoint(Math.round(fraction * (history.length - 1)));
  };
  svg.addEventListener("pointermove", updateFromPointer);
  svg.addEventListener("pointerdown", updateFromPointer);
  svg.addEventListener("pointerleave", hidePoint);
  svg.addEventListener("keydown", (event) => {
    const current = Number(svg.getAttribute("aria-valuenow")) || 0;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const next = event.key === "Home" ? 0
        : event.key === "End" ? history.length - 1
          : Math.max(0, Math.min(history.length - 1, current + (event.key === "ArrowRight" ? 1 : -1)));
      showPoint(next);
    }
  });
}

function seriesColor(investment) {
  let hash = 0;
  for (const character of investment) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return `hsl(${hash % 360} 44% 42%)`;
}

function createPerformanceSeries(metrics, monthly, selectedInvestments, selectedMetrics) {
  const series = [];
  const pushSeries = (investment, color, history, cumulative) => {
    const sources = {
      invested: history.map((point) => point.cumulativeContributionsEur),
      value: history.map((point) => point.valueEur),
      xirr: history.map((point) => point.xirr),
    };
    for (const metric of ["invested", "value", "xirr"]) {
      if (!selectedMetrics.has(metric)) continue;
      const metricLabel = metric === "invested" ? "Invested" : metric === "value" ? "Current value" : "XIRR (EUR)";
      series.push({
        id: `${investment}:${metric}`,
        investment,
        metric,
        label: `${investment} · ${metricLabel}`,
        color,
        values: sources[metric],
        cumulative,
      });
    }
    if (selectedMetrics.has("xirr") && investment !== "Portfolio" && history.some((point) => Number.isFinite(point.inrXirr))) {
      series.push({
        id: `${investment}:xirr-inr`,
        investment,
        metric: "xirr-inr",
        label: `${investment} · XIRR (INR)`,
        color,
        values: history.map((point) => point.inrXirr),
        cumulative,
      });
    }
  };
  pushSeries("Portfolio", "#347962", metrics.history, true);
  const assets = new Map(metrics.assets.map((asset) => [asset.investment, asset]));
  for (const name of selectedInvestments) {
    const asset = assets.get(name);
    if (asset) pushSeries(name, seriesColor(name), asset.history, true);
  }
  return series;
}

function createAssetPerformanceSeries(asset) {
  const color = seriesColor(asset.investment);
  return [
    { metric: "invested", label: `${asset.investment} · Invested`, values: asset.history.map((point) => point.cumulativeContributionsEur) },
    { metric: "value", label: `${asset.investment} · Current value`, values: asset.history.map((point) => point.valueEur) },
    { metric: "xirr", label: `${asset.investment} · XIRR (EUR)`, values: asset.history.map((point) => point.xirr) },
    ...(asset.originalCurrency === "INR"
      ? [{ metric: "xirr-inr", label: `${asset.investment} · XIRR (INR)`, values: asset.history.map((point) => point.inrXirr) }]
      : []),
  ].map((item) => ({
    ...item,
    id: `details:${asset.investment}:${item.metric}`,
    investment: asset.investment,
    color,
  }));
}

function interactiveChartMarkup(id, history, series, {
  selectionControls = "",
  metricControls = true,
} = {}) {
  if (!history.length) return '<div class="chart-empty">Import monthly values to see your portfolio history.</div>';
  const height = 250;
  const left = 54;
  const right = 48;
  const top = 14;
  const bottom = 34;
  const width = 720;
  const x = (index) => left + (history.length === 1 ? 0 : index * (width - left - right) / (history.length - 1));
  const numericValues = series
    .filter((item) => !item.metric.startsWith("xirr"))
    .flatMap((item) => item.values)
    .filter(Number.isFinite);
  const minValue = Math.min(0, ...numericValues);
  const maxValue = Math.max(1, ...numericValues);
  const valuePadding = Math.max((maxValue - minValue) * 0.08, 1);
  const valueMin = minValue - valuePadding;
  const valueMax = maxValue + valuePadding;
  const xirrValues = series.filter((item) => item.metric.startsWith("xirr"))
    .flatMap((item) => item.values).filter(Number.isFinite);
  const minXirr = Math.min(0, ...xirrValues);
  const maxXirr = Math.max(0, ...xirrValues);
  const xirrPadding = Math.max((maxXirr - minXirr) * 0.08, 0.01);
  const xirrMin = minXirr - xirrPadding;
  const xirrMax = maxXirr + xirrPadding;
  const yValue = (value) => height - bottom - ((value - valueMin) / (valueMax - valueMin)) * (height - top - bottom);
  const yXirr = (value) => height - bottom - ((value - xirrMin) / (xirrMax - xirrMin)) * (height - top - bottom);
  const grid = [0, 0.5, 1].map((fraction) => {
    const lineY = top + fraction * (height - top - bottom);
    const value = valueMax * (1 - fraction) + valueMin * fraction;
    const rate = xirrMax * (1 - fraction) + xirrMin * fraction;
    return `<line x1="${left}" x2="${width - right}" y1="${lineY}" y2="${lineY}" class="grid-line"/><text x="${left - 8}" y="${lineY + 4}" text-anchor="end" class="axis-label">${money(value)}</text><text x="${width - right + 7}" y="${lineY + 4}" class="axis-label axis-label-right">${percent(rate)}</text>`;
  }).join("");
  const step = Math.max(1, Math.ceil(history.length / Math.max(3, Math.floor(width / 110))));
  const labels = history.map((point, index) => (
    index % step === 0 || index === history.length - 1
      ? `<text x="${x(index)}" y="${height - 8}" text-anchor="middle" class="axis-label">${escapeHtml(point.month)}</text>`
      : ""
  )).join("");
  const lines = series.map((item) => {
    let segments = [];
    let segment = [];
    item.values.forEach((value, index) => {
      if (Number.isFinite(value)) segment.push(`${x(index)},${item.metric.startsWith("xirr") ? yXirr(value) : yValue(value)}`);
      else if (segment.length) {
        segments.push(`<polyline points="${segment.join(" ")}" class="interactive-line ${item.metric}-series-line ${item.metric === "xirr-inr" ? "inr-series-line" : ""}" data-series-id="${escapeHtml(item.id)}" style="--series-color:${item.color}"/>`);
        segment = [];
      }
    });
    if (segment.length) {
      segments.push(`<polyline points="${segment.join(" ")}" class="interactive-line ${item.metric}-series-line ${item.metric === "xirr-inr" ? "inr-series-line" : ""}" data-series-id="${escapeHtml(item.id)}" style="--series-color:${item.color}"/>`);
    }
    return segments.join("");
  }).join("");
  const legend = series.map((item) => {
    const hidden = hiddenChartSeries.has(item.id);
    return `<button type="button" class="chart-series-legend ${item.metric === "xirr-inr" ? "inr-series-legend" : ""} ${hidden ? "is-hidden" : ""}" data-series-toggle="${escapeHtml(item.id)}" aria-pressed="${!hidden}"><i class="${item.metric}-legend-swatch" style="--series-color:${item.color}"></i>${escapeHtml(item.label)}</button>`;
  }).join("");
  return `<div class="chart-controls">
      ${selectionControls}
      ${metricControls ? `<div class="chart-measure-toggles" role="group" aria-label="Visible chart measurements">
        ${[["invested", "Invested"], ["value", "Current value"], ["xirr", "XIRR"]].map(([key, label]) => `<button type="button" class="chart-toggle ${visibleChartMetrics.has(key) ? "is-active" : ""}" data-chart-metric="${key}" aria-pressed="${visibleChartMetrics.has(key)}">${label}</button>`).join("")}
      </div>` : ""}
      <span class="chart-help">Hover or use arrow keys to inspect</span>
    </div>
    <div class="chart-canvas interactive-chart-canvas">
      <svg id="${id}" class="line-chart interactive-chart" viewBox="0 0 ${width} ${height}" style="width:100%;max-width:none" role="slider" tabindex="0" aria-label="Investment performance. EUR values use the left axis and XIRR uses the right axis. Use arrow keys to inspect months." aria-valuemin="0" aria-valuemax="${history.length - 1}" aria-valuenow="0">
        ${grid}${lines}${labels}<line class="chart-crosshair-line chart-interactive-crosshair" visibility="hidden"/>
      </svg><div class="chart-hover-tooltip" data-chart-tooltip hidden></div></div>
    <div class="chart-series-legend" aria-label="Toggle chart lines">${legend}</div>`;
}

function bindInteractiveChart(id, history, series) {
  const svg = document.getElementById(id);
  if (!svg || !history.length) return;
  const tooltip = svg.parentElement.querySelector("[data-chart-tooltip]");
  const crosshair = svg.querySelector(".chart-interactive-crosshair");
  const view = svg.viewBox.baseVal;
  const left = 54;
  const right = 48;
  const top = 14;
  const bottom = 34;
  const width = view.width;
  const height = view.height;
  const x = (index) => left + (history.length === 1 ? 0 : index * (width - left - right) / (history.length - 1));
  const updateAt = (index, clientX, clientY) => {
    const pointX = x(index);
    crosshair.setAttribute("x1", pointX);
    crosshair.setAttribute("x2", pointX);
    crosshair.setAttribute("y1", top);
    crosshair.setAttribute("y2", height - bottom);
    crosshair.setAttribute("visibility", "visible");
    const lines = series.filter((item) => !hiddenChartSeries.has(item.id) && Number.isFinite(item.values[index]));
    tooltip.textContent = `${history[index].month}\n${lines.map((item) => `${item.label}: ${item.metric.startsWith("xirr") ? percent(item.values[index]) : money(item.values[index])}`).join("\n")}`;
    tooltip.hidden = false;
    const parentRect = svg.parentElement.getBoundingClientRect();
    tooltip.style.left = `${Math.max(4, Math.min(clientX - parentRect.left + 12, parentRect.width - 230))}px`;
    tooltip.style.top = `${Math.max(4, clientY - parentRect.top - 24)}px`;
    svg.setAttribute("aria-valuenow", String(index));
    svg.setAttribute("aria-valuetext", tooltip.textContent.replaceAll("\n", "; "));
  };
  const nearestIndex = (clientX) => {
    const bounds = svg.getBoundingClientRect();
    const coordinate = (clientX - bounds.left) / bounds.width * width;
    const fraction = Math.max(0, Math.min(1, (coordinate - left) / (width - left - right)));
    return Math.round(fraction * (history.length - 1));
  };
  svg.addEventListener("pointermove", (event) => {
    updateAt(nearestIndex(event.clientX), event.clientX, event.clientY);
  });
  svg.addEventListener("pointerleave", () => {
    crosshair.setAttribute("visibility", "hidden");
    tooltip.hidden = true;
  });
  svg.addEventListener("keydown", (event) => {
    const current = Number(svg.getAttribute("aria-valuenow")) || 0;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const index = event.key === "Home" ? 0
        : event.key === "End" ? history.length - 1
          : Math.max(0, Math.min(history.length - 1, current + (event.key === "ArrowRight" ? 1 : -1)));
      const bounds = svg.getBoundingClientRect();
      updateAt(index, bounds.left + x(index) / width * bounds.width, bounds.top + bounds.height / 2);
    }
  });
  svg.closest(".panel, .detail-section")?.querySelectorAll("[data-series-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const seriesId = button.dataset.seriesToggle;
      const hidden = hiddenChartSeries.has(seriesId);
      if (hidden) hiddenChartSeries.delete(seriesId);
      else hiddenChartSeries.add(seriesId);
      button.classList.toggle("is-hidden", !hidden);
      button.setAttribute("aria-pressed", String(hidden));
      svg.querySelectorAll(`[data-series-id="${CSS.escape(seriesId)}"]`).forEach((line) => {
        line.style.display = hidden ? "" : "none";
      });
    });
  });
}

function countryAllocation(assets, portfolioTotal) {
  const entries = calculateCountryAllocation(assets);
  const allocatedTotal = entries.reduce((sum, { amountEur }) => sum + amountEur, 0);
  if (!allocatedTotal) return '<div class="chart-empty">Country allocation appears after importing investments.</div>';
  let offset = 0;
  const segments = entries.map(({ country, amountEur }, index) => {
    const share = amountEur / allocatedTotal;
    const color = COLORS[index % COLORS.length];
    const segment = `<circle class="donut-segment" cx="70" cy="70" r="52" fill="none" stroke="${color}" stroke-width="16" stroke-dasharray="${share * 326.73} ${326.73 - share * 326.73}" stroke-dashoffset="${-offset}" role="button" tabindex="0" data-country-select="${escapeHtml(country)}" aria-label="Show investments allocated to ${escapeHtml(country)}"><title>${escapeHtml(country)} · ${percent(share)} · click to see investments</title></circle>`;
    offset += share * 326.73;
    return segment;
  }).join("");
  const legend = entries.map(({ country, amountEur }, index) => `<button type="button" class="legend-row" data-country-select="${escapeHtml(country)}" aria-label="Show investments allocated to ${escapeHtml(country)}"><span class="legend-name"><i style="--swatch:${COLORS[index % COLORS.length]}"></i>${escapeHtml(country)}</span><strong>${percent(amountEur / allocatedTotal)}</strong></button>`).join("");
  const note = portfolioTotal == null
    ? "Total unavailable because some sale cost basis is missing; chart shows available holdings only."
    : "Country segments allocate currently invested cost basis.";
  return `<div class="allocation"><svg class="donut" viewBox="0 0 140 140" role="group" aria-label="Portfolio allocation by currently invested cost basis across countries">${segments}<text x="70" y="67" text-anchor="middle" class="donut-value">${displayMoney(portfolioTotal)}</text><text x="70" y="84" text-anchor="middle" class="donut-label">CURRENTLY INVESTED</text></svg><div class="legend">${legend}</div></div><p class="allocation-note">${note}</p>`;
}

function investmentTypeAllocation(assets, portfolioTotal) {
  const entries = calculateInvestmentTypeAllocation(assets, portfolio.investmentTypes);
  const allocatedTotal = entries.reduce((sum, { amountEur }) => sum + amountEur, 0);
  if (!allocatedTotal) return '<div class="chart-empty">Investment type totals appear when holdings have available invested cost basis.</div>';

  const center = 85;
  const radius = 72;
  let angle = -Math.PI / 2;
  const segments = entries.map(({ type, amountEur }) => {
    const share = amountEur / allocatedTotal;
    const nextAngle = angle + share * Math.PI * 2;
    const color = COLORS[INVESTMENT_TYPES.indexOf(type) % COLORS.length];
    let path;
    if (share >= 0.999999) {
      path = `<circle cx="${center}" cy="${center}" r="${radius}" fill="${color}"/>`;
    } else {
      const startX = center + radius * Math.cos(angle);
      const startY = center + radius * Math.sin(angle);
      const endX = center + radius * Math.cos(nextAngle);
      const endY = center + radius * Math.sin(nextAngle);
      const largeArc = share > 0.5 ? 1 : 0;
      path = `<path d="M ${center} ${center} L ${startX} ${startY} A ${radius} ${radius} 0 ${largeArc} 1 ${endX} ${endY} Z" fill="${color}"/>`;
    }
    angle = nextAngle;
    return `<g class="type-pie-segment" role="button" tabindex="0" data-type-select="${escapeHtml(type)}" aria-label="Show all ${escapeHtml(type)} investments"><title>${escapeHtml(type)} · ${money(amountEur)} · ${percent(share)} · click to see investments</title>${path}</g>`;
  }).join("");
  const legend = entries.map(({ type, amountEur }) => {
    const color = COLORS[INVESTMENT_TYPES.indexOf(type) % COLORS.length];
    return `<button type="button" class="type-legend-row" data-type-select="${escapeHtml(type)}"><span><i style="--swatch:${color}"></i>${escapeHtml(type)}</span><strong>${money(amountEur)} · ${percent(amountEur / allocatedTotal)}</strong></button>`;
  }).join("");
  const note = portfolioTotal == null
    ? "Total unavailable because some sale cost basis is missing; chart shows available holdings only."
    : "Currently invested cost basis · EUR.";
  return `<div class="type-allocation"><svg class="type-pie" viewBox="0 0 170 170" role="group" aria-label="Currently invested cost basis by investment type">${segments}<circle cx="${center}" cy="${center}" r="37" fill="#fff"/><text x="${center}" y="83" text-anchor="middle" class="type-pie-total">${displayMoney(portfolioTotal)}</text><text x="${center}" y="96" text-anchor="middle" class="type-pie-total-label">TOTAL EUR</text></svg><div class="type-legend">${legend}</div></div><p class="allocation-note">${note}</p>`;
}

function investmentTypeFor(asset) {
  const type = portfolio.investmentTypes?.[asset.investment] ?? guessInvestmentType(asset.investment);
  return INVESTMENT_TYPES.includes(type) ? type : "Unclassified";
}

function showInvestmentTypeInvestments(type, assets) {
  const matchingAssets = assets.filter((asset) => investmentTypeFor(asset) === type);
  const rows = matchingAssets.map((asset) => `<tr><td><button type="button" class="asset-link" data-type-investment="${escapeHtml(asset.investment)}">${escapeHtml(asset.investment)}</button></td><td>${displayMoney(asset.currentlyInvestedEur)}</td><td>${money(asset.valueEur)}</td></tr>`).join("");
  const dialog = document.querySelector("#investment-dialog");
  dialog.innerHTML = `<div class="detail-dialog-header"><div><p class="eyebrow">INVESTMENT TYPE</p><h2>${escapeHtml(type)}</h2><p class="detail-subtitle">${matchingAssets.length} investment${matchingAssets.length === 1 ? "" : "s"} · all countries</p></div><button class="dialog-close" aria-label="Close investments">×</button></div><section class="detail-section"><div class="detail-table-wrap"><table><thead><tr><th>INVESTMENT</th><th>CURRENTLY INVESTED</th><th>CURRENT VALUE</th></tr></thead><tbody>${rows || '<tr><td colspan="3">No investments in this type.</td></tr>'}</tbody></table></div></section>`;
  dialog.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialog.querySelectorAll("[data-type-investment]").forEach((button) => {
    button.addEventListener("click", () => {
      const asset = matchingAssets.find((entry) => entry.investment === button.dataset.typeInvestment);
      if (asset) showInvestmentDetails(asset);
    });
  });
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.showModal();
}

function showCountryInvestments(country, assets) {
  const matchingAssets = assets.filter((asset) => asset.countryWeights.some(
    ({ country: allocatedCountry, weight }) => allocatedCountry === country && weight > 0,
  ));
  const rows = matchingAssets.map((asset) => `<tr><td><button type="button" class="asset-link" data-country-investment="${escapeHtml(asset.investment)}">${escapeHtml(asset.investment)}</button></td><td>${escapeHtml(investmentTypeFor(asset))}</td><td>${displayMoney(asset.currentlyInvestedEur)}</td><td>${money(asset.valueEur)}</td></tr>`).join("");
  const dialog = document.querySelector("#investment-dialog");
  dialog.innerHTML = `<div class="detail-dialog-header"><div><p class="eyebrow">COUNTRY ALLOCATION</p><h2>${escapeHtml(country)}</h2><p class="detail-subtitle">${matchingAssets.length} investment${matchingAssets.length === 1 ? "" : "s"} · ${percentOfCountry(country, assets)} of portfolio allocation</p></div><button class="dialog-close" aria-label="Close investments">×</button></div><section class="detail-section"><div class="detail-table-wrap"><table><thead><tr><th>INVESTMENT</th><th>TYPE</th><th>CURRENTLY INVESTED</th><th>CURRENT VALUE</th></tr></thead><tbody>${rows || '<tr><td colspan="4">No investments in this country.</td></tr>'}</tbody></table></div></section>`;
  dialog.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialog.querySelectorAll("[data-country-investment]").forEach((button) => {
    button.addEventListener("click", () => {
      const asset = matchingAssets.find((entry) => entry.investment === button.dataset.countryInvestment);
      if (asset) showInvestmentDetails(asset);
    });
  });
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.showModal();
}

function percentOfCountry(country, assets) {
  const entries = calculateCountryAllocation(assets);
  const total = entries.reduce((sum, entry) => sum + entry.amountEur, 0);
  const amount = entries.find((entry) => entry.country === country)?.amountEur ?? 0;
  return total > 0 ? percent(amount / total) : "—";
}

function showColumnCalculation(columnKey) {
  const unavailable = [{ title: "Amount", formula: "Not available", explanation: "This value is not calculated." }];
  const { inrHolding = unavailable, eurHolding = unavailable } = COLUMN_CALCULATIONS[columnKey] ?? {};
  const labels = Object.fromEntries([
    ["investment", "Investment"],
    ...INVESTMENT_COLUMNS,
  ]);
  const dialog = document.querySelector("#investment-dialog");
  const holdingCard = (title, calculations) => `<article class="column-holding-card"><h3>${title}</h3>${calculations.map(({ title: amountTitle, formula, explanation }) => `<section class="column-currency-calculation"><h4>${escapeHtml(amountTitle)}</h4><code class="column-formula">${escapeHtml(formula)}</code><p>${escapeHtml(explanation)}</p></section>`).join("")}</article>`;
  dialog.innerHTML = `<div class="detail-dialog-header"><div><p class="eyebrow">HOW THIS VALUE IS CALCULATED</p><h2>${escapeHtml(labels[columnKey] ?? "Column")}</h2></div><button class="dialog-close" aria-label="Close calculation details">×</button></div><section class="detail-section column-calculation-details"><p class="column-calculation-intro">Choose the section matching the holding's currency. For INR holdings, EUR equivalent is shown separately. INR → EUR = INR amount ÷ INR per EUR rate from the matching row; EUR amounts stay unchanged. Σ means “add all matching amounts.”</p><div class="column-holding-grid">${holdingCard("INR holding", inrHolding)}${holdingCard("EUR holding", eurHolding)}</div></section>`;
  dialog.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.showModal();
}

function assetRows(assets, emptyMessage = "Import a workbook to see your investments.") {
  if (!assets.length) return `<tr><td colspan="12" class="table-empty">${escapeHtml(emptyMessage)}</td></tr>`;
  return assets.map((asset, index) => {
    const investmentName = escapeHtml(asset.investment);
    const country = escapeHtml(asset.country);
    const investmentType = escapeHtml(investmentTypeFor(asset));
    const rank = String(index + 1).padStart(2, "0");
    const currencyStack = (eur, inr, eurClass = "", inrClass = "") => `<span class="currency-stack"><span class="currency-stack-primary ${eurClass}"><small>EUR</small>${eur}</span><span class="currency-stack-secondary ${inrClass}"><small>INR</small>${inr}</span></span>`;
    const cell = (key, content, className = "") => `<td data-investment-column="${key}" class="${className}" ${visibleInvestmentColumns.has(key) ? "" : "hidden"}>${content}</td>`;
    const eurRow = `<tr class="eur-investment-row">
      <td><span class="rank">${asset.originalCurrency === "INR" ? "&nbsp;" : rank}</span><button class="asset-link" data-investment="${investmentName}" aria-label="View ${investmentName} details in EUR">${investmentName}</button><span class="asset-country">${asset.originalCurrency === "INR" ? `EUR equivalent · ${investmentType} · ${country}` : `${investmentType} · ${country}`}</span></td>
      ${cell("totalInvested", money(asset.contributionEur))}
      ${cell("ownMoneyInvested", money(asset.externalInvestedEur))}
      ${cell("profitReinvested", money(asset.reinvestedEur))}
      ${cell("currentlyInvested", displayMoney(asset.currentlyInvestedEur))}
      ${cell("currentValue", money(asset.valueEur))}
      ${cell("realized", displayMoney(asset.realizedProfitEur), signedClass(asset.realizedProfitEur))}
      ${cell("unrealized", displayMoney(asset.unrealizedProfitEur), signedClass(asset.unrealizedProfitEur))}
      ${cell("income", displayMoney(asset.dividendsInterestEur), signedClass(asset.dividendsInterestEur))}
      ${cell("totalProfit", displayMoney(asset.totalProfitEur), signedClass(asset.totalProfitEur))}
      ${cell("absoluteReturn", percent(asset.absoluteReturnPct), signedClass(asset.absoluteReturnPct))}
      ${cell("xirr", percent(asset.xirr), signedClass(asset.xirr ?? 0))}
    </tr>`;
    if (asset.originalCurrency !== "INR") return eurRow;
    return `<tr class="inr-investment-row">
      <td><span class="rank">${rank}</span><button class="asset-link" data-investment="${investmentName}" aria-label="View ${investmentName} details">${investmentName}</button><span class="asset-country">INR original · ${investmentType} · ${country}</span></td>
      ${cell("totalInvested", currencyStack(money(asset.contributionEur), moneyInr(asset.originalContribution)))}
      ${cell("ownMoneyInvested", currencyStack(money(asset.externalInvestedEur), moneyInr(asset.externalInvestedOriginal)))}
      ${cell("profitReinvested", currencyStack(money(asset.reinvestedEur), moneyInr(asset.originalReinvested)))}
      ${cell("currentlyInvested", currencyStack(displayMoney(asset.currentlyInvestedEur), asset.currentlyInvestedOriginal == null ? "—" : moneyInr(asset.currentlyInvestedOriginal)))}
      ${cell("currentValue", currencyStack(money(asset.valueEur), moneyInr(asset.originalValue)))}
      ${cell("realized", currencyStack(displayMoney(asset.realizedProfitEur), asset.realizedProfitOriginal == null ? "—" : moneyInr(asset.realizedProfitOriginal), signedClass(asset.realizedProfitEur), signedClass(asset.realizedProfitOriginal)), signedClass(asset.realizedProfitEur))}
      ${cell("unrealized", currencyStack(displayMoney(asset.unrealizedProfitEur), asset.unrealizedProfitOriginal == null ? "—" : moneyInr(asset.unrealizedProfitOriginal), signedClass(asset.unrealizedProfitEur), signedClass(asset.unrealizedProfitOriginal)), signedClass(asset.unrealizedProfitEur))}
      ${cell("income", currencyStack(displayMoney(asset.dividendsInterestEur), moneyInr(asset.dividendsInterestOriginal), signedClass(asset.dividendsInterestEur), signedClass(asset.dividendsInterestOriginal)), signedClass(asset.dividendsInterestEur))}
      ${cell("totalProfit", currencyStack(displayMoney(asset.totalProfitEur), asset.totalProfitOriginal == null ? "—" : moneyInr(asset.totalProfitOriginal), signedClass(asset.totalProfitEur), signedClass(asset.totalProfitOriginal)), signedClass(asset.totalProfitEur))}
      ${cell("absoluteReturn", currencyStack(percent(asset.absoluteReturnPct), percent(asset.absoluteReturnOriginalPct), signedClass(asset.absoluteReturnPct), signedClass(asset.absoluteReturnOriginalPct)), signedClass(asset.absoluteReturnPct))}
      ${cell("xirr", currencyStack(percent(asset.xirr), percent(asset.inrXirr), signedClass(asset.xirr), signedClass(asset.inrXirr)), signedClass(asset.xirr))}
    </tr>`;
  }).join("");
}

function bindTableScrolling() {
  tableResizeObserver?.disconnect();
  const topScroll = document.querySelector("#table-scroll-top");
  const tableWrap = document.querySelector("#investment-table-wrap");
  const table = tableWrap?.querySelector("table");
  if (!topScroll || !tableWrap || !table) return;

  const topScrollContent = topScroll.firstElementChild;
  const updateTopScroll = () => {
    topScrollContent.style.width = `${table.scrollWidth}px`;
    topScroll.hidden = table.scrollWidth <= tableWrap.clientWidth;
  };
  topScroll.addEventListener("scroll", () => {
    if (tableWrap.scrollLeft !== topScroll.scrollLeft) tableWrap.scrollLeft = topScroll.scrollLeft;
  });
  tableWrap.addEventListener("scroll", () => {
    if (topScroll.scrollLeft !== tableWrap.scrollLeft) topScroll.scrollLeft = tableWrap.scrollLeft;
  });
  updateTopScroll();
  if ("ResizeObserver" in window) {
    tableResizeObserver = new ResizeObserver(updateTopScroll);
    tableResizeObserver.observe(tableWrap);
    tableResizeObserver.observe(table);
  }
}

function showInvestmentDetails(asset) {
  const manualCountry = portfolio.countryOverrides?.[asset.investment] ?? "";
  const canEditCountry = Boolean(manualCountry)
    || (asset.countryWeights.length === 1
      && String(asset.countryWeights[0].country ?? "").trim().toLocaleLowerCase() === "unallocated");
  const investmentType = portfolio.investmentTypes?.[asset.investment] ?? guessInvestmentType(asset.investment);
  const countrySuggestions = [...new Set([
    ...portfolio.monthly.flatMap((row) => {
      const weights = row.countryWeights ?? [{ country: row.country || "Unallocated" }];
      return weights.map(({ country }) => country);
    }),
    ...Object.values(portfolio.countryOverrides ?? {}),
  ])].sort((a, b) => a.localeCompare(b));
  const monthlyRows = portfolio.monthly
    .filter((row) => row.investment === asset.investment)
    .sort((a, b) => a.month.localeCompare(b.month));
  const monthlyRowsByMonth = new Map(monthlyRows.map((row) => [row.month, row]));
  const transactions = portfolio.transactions
    .filter((transaction) => transaction.investment === asset.investment)
    .sort((a, b) => a.date.localeCompare(b.date));
  const byMonth = new Map();
  for (const transaction of transactions) {
    const month = transaction.date.slice(0, 7);
    const item = byMonth.get(month) ?? {
      proceeds: 0,
      withdrawn: 0,
      income: 0,
      fees: 0,
      costBasis: 0,
      hasUnknownBasis: false,
    };
    const amountEur = toEur(transaction.amount, transaction.currency, transaction.inrPerEur);
    item.proceeds += transaction.type === "sale" ? amountEur : 0;
    item.withdrawn += transaction.type === "withdrawal" ? amountEur : 0;
    item.income += transaction.type === "income" ? amountEur : 0;
    item.fees += transaction.type === "fee" ? amountEur : 0;
    if (transaction.type === "sale" && transaction.costBasis == null) item.hasUnknownBasis = true;
    if (transaction.type === "sale" && transaction.costBasis != null) {
      item.costBasis += toEur(transaction.costBasis, transaction.currency, transaction.inrPerEur);
    }
    byMonth.set(month, item);
  }
  const historyMonths = [...new Set([...monthlyRowsByMonth.keys(), ...byMonth.keys()])].sort();
  const cumulativeInvestedByMonth = new Map();
  let cumulativeInvested = 0;
  for (const month of historyMonths) {
    const row = monthlyRowsByMonth.get(month);
    if (row) cumulativeInvested += toEur(row.contribution, row.currency, row.inrPerEur);
    cumulativeInvestedByMonth.set(month, cumulativeInvested);
  }
  const historyRows = historyMonths.reverse().map((month) => {
    const row = monthlyRowsByMonth.get(month);
    const sale = byMonth.get(month);
    const contributionEur = row ? toEur(row.contribution, row.currency, row.inrPerEur) : 0;
    return `<tr><td>${escapeHtml(month)}</td><td>${money(contributionEur)}</td><td>${money(cumulativeInvestedByMonth.get(month))}</td><td>${sale?.proceeds ? money(sale.proceeds) : "—"}</td><td>${sale?.withdrawn ? money(sale.withdrawn) : "—"}</td><td>${sale?.income ? money(sale.income) : "—"}</td><td>${sale?.fees ? money(sale.fees) : "—"}</td><td>${sale?.hasUnknownBasis ? "—" : sale?.costBasis ? money(sale.costBasis) : "—"}</td><td>${!row || row.hasValue === false || row.value == null ? "—" : money(toEur(row.value, row.currency, row.inrPerEur))}</td></tr>`;
  }).join("");
  const countryRows = asset.countryWeights.map(({ country, weight }) => {
    const amount = asset.currentlyInvestedEur == null ? null : asset.currentlyInvestedEur * weight / 100;
    return `<tr><td>${escapeHtml(country)}</td><td>${weight.toFixed(2)}%</td><td>${displayMoney(amount, 2)}</td></tr>`;
  }).join("");
  const dialog = document.querySelector("#investment-dialog");
  const source = asset.countryReferenceUrl
    ? `<a href="${escapeHtml(asset.countryReferenceUrl)}" target="_blank" rel="noreferrer">${escapeHtml(asset.countryReference)}</a>`
    : escapeHtml(asset.countryReference ?? "");
  dialog.innerHTML = `<div class="detail-dialog-header"><div><p class="eyebrow">INVESTMENT DETAILS</p><h2>${escapeHtml(asset.investment)}</h2><p class="detail-subtitle">Invested ${money(asset.contributionEur)} · Current value ${money(asset.valueEur)} · Absolute return ${percent(asset.absoluteReturnPct)} · XIRR ${percent(asset.xirr)}</p></div><button class="dialog-close" aria-label="Close details">×</button></div>
    <section class="detail-section"><h3>Investment allocation</h3><div class="allocation-edit-grid">
      <label>Investment type<select id="investment-type-select">${INVESTMENT_TYPES.map((type) => `<option value="${escapeHtml(type)}" ${type === investmentType ? "selected" : ""}>${escapeHtml(type)}</option>`).join("")}</select></label>
      ${canEditCountry ? `<label>Country for this holding<input id="investment-country-input" list="investment-country-options" value="${escapeHtml(manualCountry)}" placeholder="Enter a country" /><datalist id="investment-country-options">${countrySuggestions.map((country) => `<option value="${escapeHtml(country)}"></option>`).join("")}</datalist></label>` : `<p class="detail-note allocation-edit-note">Country exposure is estimated from the workbook investment name and benchmark weights.</p>`}
    </div>${canEditCountry ? '<p class="detail-note">Assign a country to this unallocated holding. Leave it blank and save to clear a manual assignment.</p>' : ""}<button type="button" class="button button-outline allocation-save" id="save-investment-allocation">Save allocation</button></section>
    ${asset.countryWeights.length > 1 || asset.countryWeights[0]?.country !== "Unallocated" ? `<section class="detail-section"><h3>${manualCountry ? "Country allocation" : "Estimated country allocation of invested value"}</h3><div class="detail-table-wrap"><table><thead><tr><th>COUNTRY / REGION</th><th>INDEX WEIGHT</th><th>INVESTED AMOUNT</th></tr></thead><tbody>${countryRows}</tbody></table></div><p class="detail-note">${source ? `Reference: ${source}. ` : ""}${manualCountry ? "This country was assigned in this browser." : "Benchmark index weights are indicative, not a live breakdown of this specific fund. “Other” groups countries not listed individually."}</p></section>` : ""}
    <section class="detail-section"><h3>Investment history chart</h3>${interactiveChartMarkup("investment-history-chart", asset.history, createAssetPerformanceSeries(asset), { metricControls: false })}</section>
    <section class="detail-section"><h3>Monthly history & transactions</h3><div class="detail-table-wrap"><table><thead><tr><th>MONTH</th><th>INVESTED</th><th>CUMULATIVE INVESTED</th><th>SALE PROCEEDS</th><th>WITHDRAWN</th><th>DIVIDENDS / INTEREST</th><th>FEES</th><th>COST BASIS</th><th>CURRENT VALUE</th></tr></thead><tbody>${historyRows || '<tr><td colspan="9">No monthly history available.</td></tr>'}</tbody></table></div></section>`;
  dialog.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialog.querySelector("#save-investment-allocation").addEventListener("click", () => {
    const countryOverrides = { ...portfolio.countryOverrides };
    const typeOverrides = {
      ...portfolio.investmentTypes,
      [asset.investment]: dialog.querySelector("#investment-type-select").value,
    };
    if (canEditCountry) {
      const country = dialog.querySelector("#investment-country-input").value.trim();
      if (country) countryOverrides[asset.investment] = country;
      else delete countryOverrides[asset.investment];
    }
    if (savePortfolio({ ...portfolio, countryOverrides, investmentTypes: typeOverrides })) {
      const updatedMetrics = calculatePortfolio(
        applyCountryOverrides(portfolio.monthly, portfolio.countryOverrides),
        portfolio.transactions,
      );
      const updatedAsset = updatedMetrics.assets.find((entry) => entry.investment === asset.investment);
      if (updatedAsset) showInvestmentDetails(updatedAsset);
    }
  });
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
  dialog.showModal();
  bindInteractiveChart("investment-history-chart", asset.history, createAssetPerformanceSeries(asset));
}

function render() {
  const metrics = calculatePortfolio(
    applyCountryOverrides(portfolio.monthly, portfolio.countryOverrides),
    portfolio.transactions,
  );
  const performanceSeries = createPerformanceSeries(
    metrics,
    portfolio.monthly,
    selectedChartInvestments,
    visibleChartMetrics,
  );
  const investmentOptions = metrics.assets.map((asset) => {
    const selected = selectedChartInvestments.has(asset.investment);
    return `<button type="button" class="investment-select-toggle ${selected ? "is-active" : ""}" data-investment-toggle="${escapeHtml(asset.investment)}" aria-pressed="${selected}">${escapeHtml(asset.investment)}</button>`;
  }).join("");
  const selectionControls = `<div class="investment-select-control"><span>COMPARE INVESTMENTS</span><div class="investment-select-scroll">${investmentOptions || '<span class="chart-help">Import investments to compare them.</span>'}</div></div>`;
  const chartSelectionDescription = selectedChartInvestments.size
    ? `${selectedChartInvestments.size} investment${selectedChartInvestments.size === 1 ? "" : "s"} selected; portfolio totals remain visible.`
    : "Select one or more investments to compare them with portfolio totals.";
  const hasInvestments = portfolio.monthly.length > 0;
  const hasData = hasInvestments || portfolio.cashBalanceEur != null;
  const sortOptions = [
    ["importedOrder", "Workbook order", null],
    ["invested", "Total invested", "contributionEur"],
    ["externalInvested", "Own money invested", "externalInvestedEur"],
    ["reinvested", "Profit reinvested", "reinvestedEur"],
    ["currentlyInvested", "Currently invested", "currentlyInvestedEur"],
    ["currentValue", "Current value", "valueEur"],
    ["realized", "Realised", "realizedProfitEur"],
    ["unrealized", "Unrealised", "unrealizedProfitEur"],
    ["income", "Dividends / interests", "dividendsInterestEur"],
    ["profit", "Total profit", "totalProfitEur"],
    ["absoluteReturn", "Absolute return", "absoluteReturnPct"],
    ["xirr", "XIRR", "xirr"],
  ];
  const sortFields = Object.fromEntries(sortOptions.map(([key, , field]) => [key, field]));
  const sortOptionMarkup = (selectedKey, excludedKey = null) => sortOptions
    .filter(([key]) => key !== excludedKey && key !== "importedOrder")
    .map(([key, label]) => `<option value="${key}" ${selectedKey === key ? "selected" : ""}>${label}</option>`)
    .join("");
  const rankedAssets = sortBy === "importedOrder"
    ? [...metrics.assets].sort((a, b) => a.importedOrder - b.importedOrder)
    : rankAssets(metrics.assets, sortFields[sortBy], sortFields[sortThenBy]);
  const columnToggleMarkup = INVESTMENT_COLUMNS.map(([key, label]) => `<label><input type="checkbox" data-column-toggle="${key}" ${visibleInvestmentColumns.has(key) ? "checked" : ""} /><span>${label}</span></label>`).join("");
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
          <div><p class="eyebrow">PERSONAL WEALTH OVERVIEW <span class="eyebrow-dot"></span> ${hasInvestments ? `UPDATED THROUGH ${escapeHtml(metrics.latestMonth)}` : hasData ? "CASH BALANCE AVAILABLE" : "READY WHEN YOU ARE"}</p>
            <h1>Your money,<br /><span>in perspective.</span></h1>
            <p class="intro-copy">A clear view of your investments across currencies, over time.</p>
          </div>
          <div class="privacy-note"><span class="privacy-icon">◈</span><span><strong>Private by design</strong><small>Your spreadsheets stay in this browser.<br />Nothing is uploaded or synced.</small></span></div>
        </section>

        ${!hasData ? `<section class="welcome-card">
          <div class="welcome-symbol">↗</div><div class="welcome-copy"><p class="eyebrow">GET STARTED</p><h2>Bring your portfolio into focus.</h2><p>Import your workbook with Summary_Invested and Current_Value. The withdrawls, Sale_Cost_Basis, Income_Fees, and Profits_Reinvested sheets are optional.</p></div>
          <div class="welcome-actions"><button class="button button-primary" id="welcome-import">Import a workbook</button><button class="text-button" id="welcome-template">Download the workbook template <span>↗</span></button></div>
        </section>` : ""}

        <section class="metric-grid" aria-label="Portfolio summary">
          <article class="metric-card metric-primary"><div class="metric-label">CURRENT INVESTMENT VALUE <span class="metric-icon">◷</span></div><div class="metric-value">${money(metrics.currentValueEur)}</div><div class="metric-foot">Excludes cash · latest snapshot · EUR</div></article>
          <article class="metric-card"><div class="metric-label">CASH BALANCE</div><div class="metric-value">${money(portfolio.cashBalanceEur ?? 0)}</div><div class="metric-foot">Latest Current_Value snapshot · EUR</div></article>
          <article class="metric-card"><div class="metric-label">TOTAL INVESTED</div><div class="metric-value">${money(metrics.totalContributionsEur)}</div><div class="metric-foot">Sum of monthly contributions · EUR</div></article>
          <article class="metric-card"><div class="metric-label">OWN MONEY INVESTED</div><div class="metric-value">${money(metrics.externalInvestedEur)}</div><div class="metric-foot">Total purchases − profit reinvested · EUR</div></article>
          <article class="metric-card"><div class="metric-label">PROFIT REINVESTED</div><div class="metric-value">${money(metrics.reinvestedEur)}</div><div class="metric-foot">Profit portion of purchases · EUR</div></article>
          <article class="metric-card"><div class="metric-label">CURRENTLY INVESTED</div><div class="metric-value">${displayMoney(metrics.currentlyInvestedEur)}</div><div class="metric-foot">Remaining cost basis at weighted-average purchase rate · EUR</div></article>
          <article class="metric-card"><div class="metric-label">UNREALISED PROFIT</div><div class="metric-value ${signedClass(metrics.unrealizedProfitEur)}">${displayMoney(metrics.unrealizedProfitEur)}</div><div class="metric-foot">${metrics.unrealizedProfitEur == null ? "Add sale cost basis to calculate profit" : "On current holdings"}</div></article>
          <article class="metric-card"><div class="metric-label">REALISED PROFIT</div><div class="metric-value ${signedClass(metrics.realizedProfitEur)}">${displayMoney(metrics.realizedProfitEur)}</div><div class="metric-foot">${metrics.realizedProfitEur == null ? "Add sale cost basis to calculate profit" : "Sale profit + fees + dividends / interest"}</div></article>
          <article class="metric-card"><div class="metric-label">PORTFOLIO XIRR</div><div class="metric-value">${percent(metrics.portfolioXirr)}</div><div class="metric-foot">Annualised · contributions dated mid-month</div></article>
          <article class="metric-card"><div class="metric-label">INR INVESTMENTS XIRR</div><div class="metric-value">${percent(metrics.inrPortfolioXirr)}</div><div class="metric-foot">EUR XIRR ${percent(metrics.inrPortfolioEurXirr)} · FX effect ${metrics.inrFxImpact == null ? "—" : `${(metrics.inrFxImpact * 100).toFixed(1)} pp`}</div></article>
        </section>

        <section class="chart-grid">
          <article class="panel performance-panel"><div class="panel-heading"><div><p class="eyebrow">GROWTH OVER TIME</p><h2>Value, contributions & XIRR</h2></div><span class="period-pill">${metrics.history.length ? `${metrics.history.length} MONTHS` : "MONTHLY VIEW"}</span></div>
            ${lineChart(metrics.history)}
            <div class="chart-legend"><span><i class="legend-value"></i> Portfolio value</span><span><i class="legend-contributions"></i> Cumulative contributions</span><span><i class="legend-xirr"></i> Portfolio XIRR</span></div>
          </article>
          <article class="panel allocation-panel"><div class="panel-heading"><div><p class="eyebrow">WHERE IT'S INVESTED</p><h2>Country allocation</h2></div><span class="subtle-label">BY CURRENTLY INVESTED</span></div>${countryAllocation(metrics.assets, metrics.currentlyInvestedEur)}</article>
          <div class="allocation-grid-spacer" aria-hidden="true"></div>
          <article class="panel allocation-panel type-allocation-panel"><div class="panel-heading"><div><p class="eyebrow">WHAT IT'S INVESTED IN</p><h2>Investment types</h2></div><span class="subtle-label">ALL COUNTRIES</span></div>${investmentTypeAllocation(metrics.assets, metrics.currentlyInvestedEur)}</article>
        </section>

        <section class="panel investments-panel">
          <div class="panel-heading investments-heading"><div><p class="eyebrow">PERFORMANCE</p><h2>Investment breakdown</h2><p class="section-copy">Realised includes sale profit, fees, dividends and interest. Total profit = realised + unrealised.</p></div>
            ${hasInvestments ? `<div class="heading-tools"><div class="sort-controls"><label class="sort-control"><span>RANK BY</span><select id="sort-select" aria-label="Primary ranking"><option value="importedOrder" ${sortBy === "importedOrder" ? "selected" : ""}>Workbook order</option><option value="invested" ${sortBy === "invested" ? "selected" : ""}>Total invested</option>${sortOptionMarkup(sortBy, "invested")}</select></label><label class="sort-control"><span>THEN BY</span><select id="sort-then-select" aria-label="Secondary ranking" ${sortBy === "importedOrder" ? "disabled" : ""}><option value="">None</option>${sortOptionMarkup(sortThenBy, sortBy)}</select></label><details class="column-visibility"><summary>Columns</summary><div class="column-visibility-options"><strong>Show columns</strong><div class="column-visibility-actions"><button type="button" data-column-visibility-action="all">Show all</button><button type="button" data-column-visibility-action="none">Show none</button></div>${columnToggleMarkup}</div></details></div><div class="total-profit"><span>TOTAL PROFIT</span><strong class="${signedClass(metrics.totalProfitEur)}">${displayMoney(metrics.totalProfitEur)}</strong></div></div>` : ""}
          </div>
          <div class="table-scroll-top" id="table-scroll-top" role="region" aria-label="Scroll investment table horizontally" aria-controls="investment-table" tabindex="0"><div></div></div><div class="table-wrap" id="investment-table-wrap"><table id="investment-table"><thead><tr><th><button type="button" class="column-help-button" data-column-help="investment" aria-label="How Investment values are calculated for EUR and INR">INVESTMENT</button></th>${INVESTMENT_COLUMNS.map(([key, label]) => `<th data-investment-column="${key}" ${visibleInvestmentColumns.has(key) ? "" : "hidden"}><button type="button" class="column-help-button" data-column-help="${key}" aria-label="How ${label} values are calculated for EUR and INR">${label.toUpperCase()}</button></th>`).join("")}</tr></thead><tbody>${assetRows(rankedAssets)}</tbody></table></div>
        </section>

        <section class="panel performance-panel additional-performance-panel"><div class="panel-heading"><div><p class="eyebrow">INVESTMENT COMPARISON</p><h2>Portfolio and selected investments</h2><p class="section-copy">${escapeHtml(chartSelectionDescription)}</p></div><span class="period-pill">${metrics.history.length ? `${metrics.history.length} MONTHS` : "MONTHLY VIEW"}</span></div>
          ${interactiveChartMarkup("detailed-performance-chart", metrics.history, performanceSeries, { selectionControls })}
        </section>

        <footer class="footer"><div><span class="footer-logo">P</span><span>Built for a more considered view of your wealth.</span></div><div class="footer-actions">${hasData ? '<button class="text-button danger-button" id="clear-button">Clear local portfolio</button>' : ""}<a class="text-button" href="${import.meta.env.BASE_URL}template-guide.html">How to fill in the workbook</a><a class="text-button" href="${import.meta.env.BASE_URL}calculations.html">How values are calculated</a><span>EUR reporting · Local storage only</span></div></footer>
        <p class="disclaimer">For personal tracking and informational purposes only. This app does not provide investment or tax advice.</p>
      </main>
    </div>`;
  app.insertAdjacentHTML("beforeend", '<dialog class="detail-dialog" id="investment-dialog"></dialog><dialog class="detail-dialog column-mapping-dialog" id="column-mapping-dialog"></dialog>');
  bindChartInteraction(metrics.history);
  bindTableScrolling();
  bindInteractiveChart("detailed-performance-chart", metrics.history, performanceSeries);
  document.querySelectorAll("[data-country-select]").forEach((control) => {
    const showCountry = () => showCountryInvestments(control.dataset.countrySelect, metrics.assets);
    control.addEventListener("click", showCountry);
    control.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        showCountry();
      }
    });
  });
  document.querySelectorAll("[data-type-select]").forEach((control) => {
    const showType = () => showInvestmentTypeInvestments(control.dataset.typeSelect, metrics.assets);
    control.addEventListener("click", showType);
    control.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        showType();
      }
    });
  });
  document.querySelectorAll("[data-column-help]").forEach((button) => {
    button.addEventListener("click", () => showColumnCalculation(button.dataset.columnHelp));
  });
  document.querySelectorAll("[data-investment-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const investment = button.dataset.investmentToggle;
      if (selectedChartInvestments.has(investment)) selectedChartInvestments.delete(investment);
      else selectedChartInvestments.add(investment);
      render();
    });
  });
  document.querySelectorAll("[data-chart-metric]").forEach((button) => {
    button.addEventListener("click", () => {
      const metric = button.dataset.chartMetric;
      if (visibleChartMetrics.has(metric)) {
        if (visibleChartMetrics.size === 1) return;
        visibleChartMetrics.delete(metric);
      } else {
        visibleChartMetrics.add(metric);
      }
      render();
    });
  });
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
    if (sortBy === "importedOrder" || sortThenBy === sortBy) sortThenBy = "";
    render();
  });
  document.querySelector("#sort-then-select")?.addEventListener("change", (event) => {
    sortThenBy = event.target.value;
    render();
  });
  document.querySelectorAll("[data-column-visibility-action]").forEach((button) => {
    button.addEventListener("click", () => {
      visibleInvestmentColumns = button.dataset.columnVisibilityAction === "all"
        ? new Set(INVESTMENT_COLUMNS.map(([key]) => key))
        : new Set();
      render();
    });
  });
  document.querySelectorAll("[data-column-toggle]").forEach((input) => {
    input.addEventListener("change", () => {
      const key = input.dataset.columnToggle;
      if (input.checked) visibleInvestmentColumns.add(key);
      else visibleInvestmentColumns.delete(key);
      render();
    });
  });
  document.querySelector("#clear-button")?.addEventListener("click", () => {
    if (window.confirm("Clear all investment data saved in this browser? This cannot be undone.")) {
      localStorage.removeItem(STORAGE_KEY);
      portfolio = { monthly: [], transactions: [], countryOverrides: {}, investmentTypes: {} };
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
    const { getWorkbookColumnOptions, parseWorkbook } = await import("./importer.js");
    const buffer = await file.arrayBuffer();
    const options = getWorkbookColumnOptions(buffer);
    if (options) showColumnMappingDialog(buffer, options, parseWorkbook);
    else savePortfolio(parseWorkbook(buffer));
  } catch (error) {
    window.alert(`Could not import workbook: ${error.message}`);
  }
});

render();
