# Personal Investment Tracker

A private, local-first portfolio dashboard. Workbook data stays in browser storage on this device; it is not uploaded or synced.

## Run locally

1. Install Node.js 20.19+ or 22.12+.
2. Run `npm install`.
3. Run `npm run dev` and open the local address printed in the terminal.

## Workbook format

Download `investment-tracker-template.xlsx` from the app. It has a `Monthly` sheet and an optional `Transactions` sheet:

- **Monthly:** one row per investment per month. `contribution` is new money added that month, while `value` is the current holding value. Use `EUR` or `INR`; for INR rows, `inr_per_eur` is the number of INR equal to one EUR. Leave `country` blank to report that holding as `Unallocated`.
- **Transactions:** use `sale` for a sale and enter `cost_basis` for the sold portion; realised profit is proceeds minus cost basis. Use `withdrawal` for money actually removed from the portfolio. A sale is treated as an internal portfolio event for portfolio XIRR.
- Every transaction must be dated on or before that investment's latest monthly snapshot; add a newer snapshot after a sale or withdrawal.

The importer expects this row-based template. If your current sheets have months in rows and investments in columns, reshape them into one row per investment per month in the template, then continue maintaining that workbook.

Importing a workbook replaces the portfolio saved in this browser. Re-import after updating your spreadsheets. Use the same browser and device to see the saved data.

Portfolio XIRR uses contributions, withdrawals, and latest portfolio value. Per-investment XIRR also includes sale proceeds. Profit figures are informational and do not account for taxes, fees, or tax-lot accounting.
