import test from "node:test";
import assert from "node:assert/strict";
import { makeBackup, parseBackup } from "../src/lib/backup";
import type { PersonRecord, SettingsRecord, TransactionRecord } from "../src/lib/types";

const now = new Date().toISOString();
const transaction: TransactionRecord = { id: "t1", userId: "u1", type: "expense", amountMinor: 450, person: "", category: "Food", date: "2026-12-28", note: "Lunch", createdAt: now, updatedAt: now, deletedAt: null };
const person: PersonRecord = { id: "p1", userId: "u1", name: "Rahim", phone: "", createdAt: now, updatedAt: now, deletedAt: null };
const settings: SettingsRecord = { userId: "u1", openingBalanceMinor: 1000, theme: "dark", updatedAt: now };

test("backup round trip removes account ownership and restores it", () => {
  const backup = makeBackup([transaction], [person], settings);
  assert.equal("userId" in backup.transactions[0], false);
  const restored = parseBackup(backup, "u2");
  assert.equal(restored.transactions[0].userId, "u2");
  assert.equal(restored.people[0].userId, "u2");
  assert.equal(restored.settings.userId, "u2");
  assert.equal(restored.transactions[0].amountMinor, 450);
  assert.equal(restored.settings.theme, "dark");
});

test("legacy decimal backups are converted to minor units", () => {
  const restored = parseBackup({ opening: 10.25, transactions: [{ ...transaction, amount: 12.34, amountMinor: undefined }] }, "u1");
  assert.equal(restored.settings.openingBalanceMinor, 1025);
  assert.equal(restored.transactions[0].amountMinor, 1234);
});

test("invalid backup data is rejected", () => {
  assert.throws(() => parseBackup({ transactions: [{ ...transaction, type: "unknown" }] }, "u1"));
  assert.throws(() => parseBackup({ transactions: [{ ...transaction, amountMinor: -1 }] }, "u1"));
});
