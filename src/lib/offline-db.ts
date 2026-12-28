"use client";

import {
  emptySettings,
  type EntityKind,
  type PersonRecord,
  type SettingsRecord,
  type SyncItem,
  type SyncOperation,
  type TransactionRecord,
} from "./types";

const DB_VERSION = 1;
type StoreName = "transactions" | "people" | "settings" | "outbox" | "meta";

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction aborted"));
  });
}

function databaseSuffix(userId: string) {
  // Keep the database name safe while retaining a deterministic, collision-resistant suffix.
  let hash = 2166136261;
  for (let index = 0; index < userId.length; index += 1) {
    hash ^= userId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${userId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "user"}-${(hash >>> 0).toString(36)}`;
}

function newId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function entityId(entity: EntityKind, record: SyncOperation["record"]) {
  return entity === "settings" && "userId" in record ? record.userId : "id" in record ? record.id : "";
}

export class HisablyLocalDB {
  private database?: Promise<IDBDatabase>;
  readonly userId: string;

  constructor(userId: string) {
    this.userId = userId;
  }

  private open() {
    if (!this.database) {
      this.database = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(`hisably-offline-v1-${databaseSuffix(this.userId)}`, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains("transactions")) db.createObjectStore("transactions", { keyPath: "id" });
          if (!db.objectStoreNames.contains("people")) db.createObjectStore("people", { keyPath: "id" });
          if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "userId" });
          if (!db.objectStoreNames.contains("outbox")) {
            const outbox = db.createObjectStore("outbox", { keyPath: "id" });
            outbox.createIndex("entityId", "entityId", { unique: false });
          }
          if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Could not open offline database"));
        request.onblocked = () => reject(new Error("Offline database is blocked by another tab"));
      });
    }
    return this.database;
  }

  private async all<T>(store: StoreName): Promise<T[]> {
    const db = await this.open();
    const transaction = db.transaction(store, "readonly");
    return requestResult(transaction.objectStore(store).getAll() as IDBRequest<T[]>);
  }

  private async get<T>(store: StoreName, key: string): Promise<T | undefined> {
    const db = await this.open();
    const transaction = db.transaction(store, "readonly");
    return requestResult(transaction.objectStore(store).get(key) as IDBRequest<T | undefined>);
  }

  private async put(store: StoreName, value: unknown) {
    const db = await this.open();
    const transaction = db.transaction(store, "readwrite");
    transaction.objectStore(store).put(value);
    await transactionDone(transaction);
  }

  async getTransactions() {
    return this.all<TransactionRecord>("transactions");
  }

  async getPeople() {
    return this.all<PersonRecord>("people");
  }

  async getSettings() {
    return (await this.get<SettingsRecord>("settings", this.userId)) || emptySettings(this.userId);
  }

  async getOutbox() {
    const operations = await this.all<SyncOperation>("outbox");
    return operations.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }

  async getPendingCount() {
    return (await this.getOutbox()).length;
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return this.get<{ key: string; value: T }>("meta", key).then((entry) => entry?.value);
  }

  async setMeta<T>(key: string, value: T) {
    await this.put("meta", { key, value });
  }

  async writeRecord(
    entity: EntityKind,
    record: TransactionRecord | PersonRecord | SettingsRecord,
    action: "upsert" | "delete" = "upsert",
  ) {
    const store: StoreName = entity === "transaction" ? "transactions" : entity === "person" ? "people" : "settings";
    const id = entityId(entity, record);
    if (!id) throw new Error("A record id is required");
    const operation: SyncOperation = {
      id: newId(),
      entity,
      entityId: id,
      action,
      record,
      createdAt: new Date().toISOString(),
    };
    const db = await this.open();
    const transaction = db.transaction([store, "outbox"], "readwrite");
    transaction.objectStore(store).put(record);
    transaction.objectStore("outbox").put(operation);
    await transactionDone(transaction);
  }

  async removeOperations(ids: string[]) {
    if (!ids.length) return;
    const db = await this.open();
    const transaction = db.transaction("outbox", "readwrite");
    const store = transaction.objectStore("outbox");
    for (const id of ids) store.delete(id);
    await transactionDone(transaction);
  }

  async applyRemoteItems(items: SyncItem[], force = false) {
    const pending = new Set((await this.getOutbox()).map((operation) => `${operation.entity}:${operation.entityId}`));
    let applied = 0;
    for (const item of items) {
      const record = item.record;
      const id = entityId(item.entity, record);
      if (!id || (!force && pending.has(`${item.entity}:${id}`))) continue;
      const store: StoreName = item.entity === "transaction" ? "transactions" : item.entity === "person" ? "people" : "settings";
      const key = item.entity === "settings" ? this.userId : id;
      const current = await this.get<TransactionRecord | PersonRecord | SettingsRecord>(store, key);
      const currentUpdatedAt = current && "updatedAt" in current ? current.updatedAt : "";
      if (!force && current && currentUpdatedAt > record.updatedAt) continue;
      await this.put(store, record);
      applied += 1;
    }
    return applied;
  }

  async applyConflict(item: SyncItem) {
    return this.applyRemoteItems([item], true);
  }

  async clearLocalData() {
    const [transactions, people] = await Promise.all([this.getTransactions(), this.getPeople()]);
    const now = new Date().toISOString();
    for (const record of transactions) {
      if (record.deletedAt) continue;
      await this.writeRecord("transaction", { ...record, updatedAt: now, deletedAt: now }, "delete");
    }
    for (const record of people) {
      if (record.deletedAt) continue;
      await this.writeRecord("person", { ...record, updatedAt: now, deletedAt: now }, "delete");
    }
    const settings = await this.getSettings();
    await this.writeRecord("settings", { ...settings, openingBalanceMinor: 0, theme: "light", updatedAt: now });
  }

  async replaceData(input: {
    transactions: TransactionRecord[];
    people: PersonRecord[];
    settings: SettingsRecord;
  }) {
    const now = new Date().toISOString();
    const [currentTransactions, currentPeople] = await Promise.all([this.getTransactions(), this.getPeople()]);
    const incomingTransactionIds = new Set(input.transactions.map((record) => record.id));
    const incomingPeopleIds = new Set(input.people.map((record) => record.id));
    for (const record of currentTransactions) {
      if (!incomingTransactionIds.has(record.id) && !record.deletedAt) {
        await this.writeRecord("transaction", { ...record, updatedAt: now, deletedAt: now }, "delete");
      }
    }
    for (const record of currentPeople) {
      if (!incomingPeopleIds.has(record.id) && !record.deletedAt) {
        await this.writeRecord("person", { ...record, updatedAt: now, deletedAt: now }, "delete");
      }
    }
    for (const record of input.transactions) {
      await this.writeRecord("transaction", { ...record, userId: this.userId, updatedAt: now, deletedAt: null });
    }
    for (const record of input.people) {
      await this.writeRecord("person", { ...record, userId: this.userId, updatedAt: now, deletedAt: null });
    }
    await this.writeRecord("settings", { ...input.settings, userId: this.userId, updatedAt: now });
  }

  close() {
    this.database?.then((db) => db.close()).catch(() => undefined);
    this.database = undefined;
  }
}
