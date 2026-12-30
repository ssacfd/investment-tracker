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

Both sheets use months in column A; the investment names are in the first row. Keep the same names in the same columns across sheets. Columns B–N contain EUR amounts, columns O–AB contain INR amounts, and column AE contains the month's INR-per-EUR exchange rate. Column AC (monthly sum) and AD are ignored. Blank investment cells count as zero. The app uses only months present in `Current_Value`; `Summary_Invested` months without a matching current-value snapshot are skipped. If a current-value month has no matching invested row, its contributions are treated as zero. The app combines the two currencies into EUR and marks country allocation as `Unallocated`, since these sheets do not contain country information.

Two additional sheets are optional:

- **`withdrawls`** (the app also accepts `withdrawals`) — enter the full EUR or INR sale proceeds under the investment and month sold.
- **`Sale_Cost_Basis`** — enter the original cost of the portion sold, in the same investment column and month. Realised profit is sale proceeds minus this cost basis.

You can import with only the two required sheets. If sale proceeds exist without matching cost basis, XIRR still includes those proceeds, but realised/unrealised profit is shown as unavailable until the cost basis is added. A sale's proceeds count as money returned from the tracked portfolio. The app currently accepts both this matrix layout and the earlier row-based `Monthly` / `Transactions` template.

Importing a workbook replaces the portfolio saved in this browser. Re-import after updating your spreadsheets. Use the same browser and device to see the saved data.

Portfolio and per-investment XIRR use monthly contributions, sale proceeds, and the latest portfolio value. Profit figures are informational and do not account for taxes, fees, or tax-lot accounting.
