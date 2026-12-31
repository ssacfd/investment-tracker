# Personal Investment Tracker

A private, local-first portfolio dashboard. Workbook data stays in browser storage on this device; it is not uploaded or synced.

## Run locally

1. Install Node.js 20.19+ or 22.12+.
2. Run `npm install`.
3. Run `npm run dev` and open the local address printed in the terminal.

## Workbook format

Import your existing `.xlsx` workbook directly. It must include:

- **`Summary_Invested`** — new contributions made during each month (not cumulative amounts).
- **`Current_Value`** — each investment's value at that month's snapshot.

Both sheets use months in column A; the investment names are in the first row. Month labels such as `Jan2026` are supported. Keep the same names in the same columns across sheets. Columns B–K contain EUR amounts, columns L–AB contain INR amounts, and column AE contains the month's INR-per-EUR exchange rate (`1 EUR = the AE value in INR`). INR amounts are divided by this rate to convert them to EUR. Decimal values with a period (for example `125.75`) are supported. Column AC (monthly sum) and AD are ignored. Blank investment cells count as zero. The chart includes all months in `Summary_Invested`; months without a `Current_Value` snapshot still show invested contributions, with a gap in the portfolio-value line. Months present only in `Current_Value` show the value with zero contribution. Hover, touch, or focus the chart and use the arrow keys to inspect that month's portfolio value and invested-to-date total.

Three additional sheets are optional:

- **`withdrawls`** (the app also accepts `withdrawals`) — enter the full EUR or INR sale proceeds under the investment and month sold.
- **`Sale_Cost_Basis`** — enter the original cost of the portion sold, in the same investment column and month. Realised profit is sale proceeds minus this cost basis.

An optional **`Income_Fees`** sheet uses the same monthly matrix, investment columns, currency split, and exchange-rate column. Enter dividends and interest as positive amounts and fees as negative amounts. Each cell should contain that investment’s net income/fee amount for the month. Dividends, interest, and signed fees are included in realised profit; dividends and interest are also shown as a breakdown column. All entries are included as signed cash flows in XIRR. The downloadable template includes a blank `Income_Fees` sheet.

Optional-sheet rows can be sparse: include months with sale proceeds, cost basis, income, or fees only. Those event months do not need a matching `Current_Value` row; current investment values continue to come from `Current_Value`.

You can import with only the two required sheets. If sale proceeds exist without matching cost basis, XIRR still includes those proceeds, but realised/unrealised profit is shown as unavailable until the cost basis is added. A sale's proceeds count as money returned from the tracked portfolio. The app currently accepts both this matrix layout and the earlier row-based `Monthly` / `Transactions` template.

The investment table shows total invested, currently invested, current value, realised profit, unrealised profit, dividends/interest, total profit, absolute return, and XIRR. Its **Rank by** and **Then by** controls sort descending by the primary value and use the secondary value to break ties. Currently invested is total invested minus the cost basis of sold units; for INR investments, that remaining basis is calculated in INR then converted to EUR at the latest available valuation rate. It is unavailable when any sale lacks a cost basis. The matching top summary card shows the portfolio sum. Realised profit is sale profit plus signed fees, dividends, and interest; the dividends/interest column is a breakdown already included in realised profit. Total profit is realised + unrealised, and absolute return is total profit divided by total contributions. INR investments show original INR amounts and EUR equivalents stacked in the same row. INR XIRR uses original INR cash flows; EUR XIRR uses converted dated cash flows. A `Cash` column is excluded from investment totals, charts, profit, XIRR, transactions, and country allocation; its latest `Current_Value` balance appears separately in the summary cards, converted to EUR with that row's exchange rate. The top summary compares INR-only portfolio XIRR in INR versus EUR and displays their difference in percentage points as an indicative FX effect. The overview chart shows total portfolio current value, cumulative contributions, and XIRR across all holdings together. A separate chart below the investment table displays those portfolio series and lets you select multiple investments to compare; use its controls to toggle invested value, current value, and XIRR lines. It displays the full timeline in a responsive chart without zoom controls. Toggle legend entries to hide individual series, and hover or use arrow keys to inspect values. Click an investment name to inspect its monthly contributions, sale proceeds, cost basis, income/fees, value snapshots, and estimated country exposure; history is newest-first and includes cumulative invested contributions and a chart for that investment. The country allocation chart and investment detail use invested value, distributed across estimated countries using each fund's benchmark weights. Click **How values are calculated** in the footer for formulas and more detail. Benchmark comparison is not currently included. All INR-denominated investments are attributed to India; S&P 500 is attributed to the United States. MSCI World, Emerging Markets, and MSCI World ex USA use published benchmark country weights, with smaller markets grouped as “Other”; these are estimates for the index, not live security-level fund holdings. The index weights come from [MSCI World](https://www.msci.com/documents/10199/255599/msci-world-index.pdf?t=jun2026cache), [MSCI Emerging Markets](https://www.msci.com/documents/10199/255599/msci-emerging-markets-index-usd-net.pdf), and [MSCI World ex USA](https://www.msci.com/documents/10199/255599/msci-world-ex-usa-index-net.pdf) factsheets. XIRR uses the month’s 15th as the contribution date and the last day of the valuation month for current value, since the workbook records months rather than transaction days.

For INR investments, profit amounts are calculated in INR first, then converted to EUR using the latest available valuation exchange rate. Absolute return is the same percentage in both currencies. EUR total invested sums contributions converted at each contribution row’s exchange rate; INR and EUR XIRR can differ because each uses its own dated cash flows.

Importing a workbook replaces the portfolio saved in this browser. Re-import after updating your spreadsheets. If hosted on GitHub Pages, portfolio data remains in that browser's local storage; it is not uploaded to GitHub or synced to other devices. The browser profile and site origin must match to access it, and clearing site data can erase it.

Portfolio and per-investment XIRR use monthly contributions, sale proceeds, signed Income_Fees entries, and the latest investment value. Profit figures are informational and do not account for taxes, unrecorded fees, or tax-lot accounting.
