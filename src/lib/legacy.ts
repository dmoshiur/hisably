"use client";

import type { HisablyLocalDB } from "./offline-db";
import { TRANSACTION_TYPES, type PersonRecord, type TransactionRecord } from "./types";
import { toMinor } from "./money";

const LEGACY_KEY = "hisably_v1_data";

function id() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
}

export async function migrateLegacyData(db: HisablyLocalDB) {
  const migrated = await db.getMeta<boolean>("legacy-migrated");
  if (migrated) return false;
  const raw = localStorage.getItem(LEGACY_KEY);
  if (!raw) {
    await db.setMeta("legacy-migrated", true);
    return false;
  }
  try {
    const legacy = JSON.parse(raw) as {
      opening?: number;
      transactions?: Array<Record<string, unknown>>;
      people?: Array<Record<string, unknown>>;
    };
    const now = new Date().toISOString();
    const people: PersonRecord[] = (legacy.people || []).map((person) => ({
      id: id(),
      userId: db.userId,
      name: String(person.name || "Unknown"),
      phone: String(person.phone || ""),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    }));
    const transactions: TransactionRecord[] = (legacy.transactions || []).map((transaction) => ({
      id: String(transaction.id || id()),
      userId: db.userId,
      type: String(transaction.type) as TransactionRecord["type"],
      amountMinor: toMinor(Number(transaction.amount) || 0),
      person: String(transaction.person || ""),
      category: String(transaction.category || ""),
      date: String(transaction.date || now.slice(0, 10)),
      note: String(transaction.note || ""),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    })).filter((transaction) => TRANSACTION_TYPES.includes(transaction.type) && transaction.amountMinor > 0);
    for (const person of people) await db.writeRecord("person", person);
    for (const transaction of transactions) await db.writeRecord("transaction", transaction);
    const settings = await db.getSettings();
    await db.writeRecord("settings", { ...settings, openingBalanceMinor: toMinor(Number(legacy.opening) || 0), updatedAt: now });
    await db.setMeta("legacy-migrated", true);
    return true;
  } catch {
    // A malformed legacy backup must not prevent the new app from starting.
    await db.setMeta("legacy-migrated", true);
    return false;
  }
}
