import test from "node:test";
import assert from "node:assert/strict";
import { calculateTotals, formatMoney, personDue, toMinor } from "../src/lib/money";
import type { SettingsRecord, TransactionRecord } from "../src/lib/types";

const settings: SettingsRecord = { userId: "u1", openingBalanceMinor: 1000, theme: "light", updatedAt: new Date().toISOString() };
const transaction = (type: TransactionRecord["type"], amountMinor: number, person = ""): TransactionRecord => ({
  id: `${type}-${amountMinor}-${person}`, userId: "u1", type, amountMinor, person,
  category: "", date: "2026-12-28", note: "", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), deletedAt: null,
});

test("money uses integer minor units and preserves the balance rules", () => {
  assert.equal(toMinor("12.345"), 1235);
  assert.equal(formatMoney(12345), "৳ 123.45");
  const transactions = [transaction("income", 10000), transaction("expense", 2500), transaction("lend", 3000, "A"), transaction("receive", 1000, "A"), transaction("borrow", 2000, "B"), transaction("repay", 500, "B")];
  const totals = calculateTotals(transactions, settings);
  assert.equal(totals.balance, 1000 + 10000 - 2500 - 3000 + 1000 + 2000 - 500);
  assert.equal(totals.receivable, 2000);
  assert.equal(totals.payable, 1500);
  assert.equal(personDue(transactions, "a", "receivable"), 2000);
  assert.equal(personDue(transactions, "b", "payable"), 1500);
});

test("deleted records do not affect totals or dues", () => {
  const deleted = { ...transaction("expense", 999999), deletedAt: new Date().toISOString() };
  const totals = calculateTotals([deleted], settings);
  assert.equal(totals.expense, 0);
  assert.equal(totals.balance, settings.openingBalanceMinor);
});
