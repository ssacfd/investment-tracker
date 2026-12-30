import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "@e965/xlsx";
import { parseWorkbook } from "../src/importer.js";

function workbookBuffer(monthlyRows, transactionRows = []) {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(monthlyRows), "Monthly");
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(transactionRows), "Transactions");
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
