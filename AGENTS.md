# Agent guide

## Project overview

This is a local-first investment dashboard built with browser-native JavaScript modules, Vite, and plain CSS. Portfolio workbook data is stored in this browser's local storage; it is not uploaded or synchronized. Importing a workbook replaces the saved portfolio.

The README and linked pages are the source of truth for user-facing behavior and workbook instructions:

- `README.md` — setup, workbook formats, metrics, and product behavior.
- `public/template-guide.html` — workbook sheet-by-sheet instructions and examples.
- `public/calculations.html` — explanations of portfolio calculations.

Keep this guide concise and update those references when a product-facing workbook rule or calculation changes.

## Build and test

Use Node.js 20.19+ or 22.12+.

```sh
npm ci
npm test
npm run build
```

`npm run dev` starts the Vite development server on `127.0.0.1`. Tests use Node's built-in test runner (`node --test`); there is no separate lint script in `package.json`.

The GitHub Pages workflow (`.github/workflows/pages.yml`) runs `npm ci`, `npm test`, and `npm run build` on Node.js 22 before publishing `dist/`. `vite.config.js` sets the deployment base path to `/investment-tracker/`; preserve this when changing asset or page links.

## Code map

- `index.html` — dashboard HTML shell and `src/main.js` entry point.
- `src/main.js` — DOM/UI, workbook import interaction, charts, and browser local-storage persistence.
- `src/importer.js` — `.xlsx` parsing, validation, and normalization for workbook inputs; also generates the downloadable workbook template.
- `src/analytics.js` — currency conversion, portfolio metrics, XIRR, rankings, and country allocation.
- `src/style.css` — dashboard styles.
- `public/` — static workbook and calculation guides.
- `test/importer.test.js` and `test/analytics.test.js` — importer and calculation behavior tests; importer tests construct workbooks in memory.

Prefer keeping input validation/normalization in the importer and calculation logic in the analytics module rather than adding domain logic to UI rendering.

## Important behavior and compatibility constraints

- **Required sheets:** `Summary_Invested` contains monthly purchases (not cumulative amounts); `Current_Value` contains value snapshots. Months are in column A and investment names are in the first row, with the same names in the same columns across sheets. The default mapping is EUR B–K, INR L–AB, and AE for INR per EUR; users can select a workbook-wide mapping in the import dialog. AC (monthly sum) and AD are ignored by default; blank investment cells count as zero. Month labels such as `Jan2026` are supported.
- **Optional sheets:** `withdrawls` (also `withdrawals`) records full sale proceeds; `Sale_Cost_Basis` records original cost for the sold portion; `Income_Fees` records dividends/interest as positive and fees as negative; `Profits_Reinvested` records only the profit portion included in a matching purchase (`Reinvested` is a legacy alias). The earlier row-based `Monthly` / `Transactions` workbook is also supported.
- Optional-sheet rows may be sparse and need not match a `Current_Value` month. Each sale, withdrawal, income, or fee must be on or before that investment's latest value snapshot. Reinvested profit cannot exceed the matching purchase. Sale proceeds without cost basis still enter XIRR, but profit and currently-invested cost basis are unavailable where a sale's basis is missing.
- INR amounts are converted using the applicable recorded INR-per-EUR rate. Remaining INR cost basis in EUR uses the weighted-average purchase rate; realized sale/income/fee amounts use event rates; current value uses its snapshot rate. INR and EUR profit/return figures can therefore differ because EUR figures include exchange-rate movement.
- XIRR includes purchases, sale proceeds, signed income/fee cash flows, and the latest investment value. Contributions are dated on the 15th of their month; valuation uses month-end. Reinvested-profit labels do not change XIRR. The current workbook does not record external portfolio deposits, so portfolio XIRR is not an external-money return.
- `Cash` is excluded from investment totals, charts, profit, XIRR, transactions, and country allocation; its latest value is shown separately in summary cards. Country allocation uses currently invested cost basis and estimated country weights, omitting assets with unavailable cost basis.
- Manual country assignments for unallocated holdings and investment-type corrections are saved locally and retained when an updated workbook is imported. Country and investment-type chart segments open their matching holdings list; the investment-type chart shows its currently invested cost-basis total.
- The investment table defaults to currently invested, current value, unrealised, income, total profit, absolute return, and XIRR. Investment type and country appear below each name. Preserve other numeric columns behind the Columns control; workbook order ranks by each holding's first-seen imported order, independent of metric sorting.
- Keep workbook data local to the browser. Import replaces the portfolio saved in that browser's local storage; clearing browser site data can erase it. Do not add upload, sync, or remote persistence without an explicit product decision.

When changing importer or analytics behavior, add or update focused tests in the existing test files and update the relevant user-facing guide if the workbook contract or displayed calculation changes.

## Release workflow

For each completed code or documentation change requested in this repository, validate it, commit the changes, and push to `main`. Verify the GitHub Pages workflow deploys successfully; if the push-triggered run does not deploy, trigger `pages.yml` manually with `workflow_dispatch` and verify that run instead.
