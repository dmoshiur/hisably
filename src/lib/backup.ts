import { toMinor, TRANSACTION_LABELS } from "./money";
import { TRANSACTION_TYPES, type PersonRecord, type SettingsRecord, type TransactionRecord } from "./types";

function newId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function string(value: unknown, fallback = "") {
  return value == null ? fallback : String(value);
}

function withoutUserId<T extends { userId: string }>(record: T): Omit<T, "userId"> {
  const copy: Partial<T> = { ...record };
  delete copy.userId;
  return copy as Omit<T, "userId">;
}

export function makeBackup(transactions: TransactionRecord[], people: PersonRecord[], settings: SettingsRecord) {
  return {
    app: "Hisably",
    version: 1,
    exportedAt: new Date().toISOString(),
    transactions: transactions.filter((transaction) => !transaction.deletedAt).map((transaction) => withoutUserId(transaction)),
    people: people.filter((person) => !person.deletedAt).map((person) => withoutUserId(person)),
    settings: { openingBalanceMinor: settings.openingBalanceMinor, theme: settings.theme },
  };
}

export function parseBackup(value: unknown, userId: string) {
  const root = object(value);
  if (!Array.isArray(root.transactions)) throw new Error("This is not a valid Hisably backup.");
  const now = new Date().toISOString();
  const transactions: TransactionRecord[] = root.transactions.map((entry) => {
    const transaction = object(entry);
    const type = string(transaction.type) as TransactionRecord["type"];
    if (!TRANSACTION_TYPES.includes(type)) throw new Error("The backup contains an unknown transaction type.");
    const amountMinor = typeof transaction.amountMinor === "number" ? transaction.amountMinor : toMinor(Number(transaction.amount) || 0);
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw new Error("The backup contains an invalid amount.");
    const date = string(transaction.date, now.slice(0, 10));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("The backup contains an invalid date.");
    return {
      id: string(transaction.id) || newId(),
      userId,
      type,
      amountMinor,
      person: string(transaction.person),
      category: string(transaction.category),
      date,
      note: string(transaction.note),
      createdAt: string(transaction.createdAt, now),
      updatedAt: now,
      deletedAt: null,
    };
  });
  const people: PersonRecord[] = Array.isArray(root.people) ? root.people.map((entry) => {
    const person = object(entry);
    const name = string(person.name).trim();
    if (!name) throw new Error("The backup contains a person without a name.");
    return {
      id: string(person.id) || newId(),
      userId,
      name,
      phone: string(person.phone),
      createdAt: string(person.createdAt, now),
      updatedAt: now,
      deletedAt: null,
    };
  }) : [];
  const rawSettings = object(root.settings);
  const openingBalanceMinor = typeof rawSettings.openingBalanceMinor === "number"
    ? rawSettings.openingBalanceMinor
    : toMinor(Number(root.opening ?? rawSettings.opening) || 0);
  if (!Number.isInteger(openingBalanceMinor)) throw new Error("The backup contains an invalid opening balance.");
  const settings: SettingsRecord = {
    userId,
    openingBalanceMinor,
    theme: rawSettings.theme === "dark" ? "dark" : "light",
    updatedAt: now,
  };
  return { transactions, people, settings };
}

export function backupLabel(type: TransactionRecord["type"]) {
  return TRANSACTION_LABELS[type] || type;
}
