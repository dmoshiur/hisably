import type { SettingsRecord, TransactionRecord, TransactionType } from "./types";

export const TRANSACTION_LABELS: Record<TransactionType, string> = {
  income: "Income",
  expense: "Expense",
  lend: "Given",
  borrow: "Borrowed",
  receive: "Received",
  repay: "Repaid",
};

export function toMinor(value: string | number) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number * 100);
}

export function fromMinor(value: number) {
  return (value / 100).toFixed(2);
}

export function formatMoney(minor: number) {
  const sign = minor < 0 ? "−" : "";
  const absolute = Math.abs(Math.round(minor || 0));
  return `${sign}৳ ${(absolute / 100).toLocaleString("en-BD", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function calculateTotals(transactions: TransactionRecord[], settings: SettingsRecord) {
  const totals: Record<TransactionType, number> = {
    income: 0,
    expense: 0,
    lend: 0,
    borrow: 0,
    receive: 0,
    repay: 0,
  };
  for (const transaction of transactions) {
    if (transaction.deletedAt || totals[transaction.type] === undefined) continue;
    totals[transaction.type] += transaction.amountMinor;
  }
  return {
    ...totals,
    balance:
      settings.openingBalanceMinor + totals.income + totals.borrow + totals.receive - totals.expense - totals.lend - totals.repay,
    receivable: totals.lend - totals.receive,
    payable: totals.borrow - totals.repay,
  };
}

export function activeTransactions(transactions: TransactionRecord[]) {
  return transactions.filter((transaction) => !transaction.deletedAt);
}

export function activePeople<T extends { deletedAt: string | null }>(people: T[]) {
  return people.filter((person) => !person.deletedAt);
}

export function personDue(transactions: TransactionRecord[], name: string, kind: "receivable" | "payable") {
  let total = 0;
  const normalized = name.trim().toLowerCase();
  for (const transaction of transactions) {
    if (transaction.deletedAt || transaction.person.trim().toLowerCase() !== normalized) continue;
    if (kind === "receivable") {
      if (transaction.type === "lend") total += transaction.amountMinor;
      if (transaction.type === "receive") total -= transaction.amountMinor;
    } else {
      if (transaction.type === "borrow") total += transaction.amountMinor;
      if (transaction.type === "repay") total -= transaction.amountMinor;
    }
  }
  return Math.max(0, total);
}
