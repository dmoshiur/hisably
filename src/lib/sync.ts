"use client";

import type { HisablyLocalDB } from "./offline-db";
import type { SyncOperation, SyncResponse } from "./types";

export type SyncStatus = {
  state: "idle" | "syncing" | "offline" | "error" | "synced";
  pending: number;
  lastSyncedAt?: string;
  message?: string;
};

type SyncListener = (status: SyncStatus) => void;

function operationKey(operation: SyncOperation) {
  return `${operation.entity}:${operation.entityId}`;
}

function latestOperations(operations: SyncOperation[]) {
  const latest = new Map<string, SyncOperation>();
  for (const operation of operations) {
    const key = operationKey(operation);
    const previous = latest.get(key);
    if (!previous || operation.createdAt.localeCompare(previous.createdAt) >= 0) latest.set(key, operation);
  }
  return Array.from(latest.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

async function readResponse(response: Response): Promise<SyncResponse> {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error || `Sync failed (${response.status})`);
  }
  if (!body || !Array.isArray(body.applied) || !Array.isArray(body.items)) {
    throw new Error("The server returned an invalid sync response");
  }
  return body as SyncResponse;
}

export class SyncManager {
  private db: HisablyLocalDB;
  private listener?: SyncListener;
  private running?: Promise<boolean>;
  private status: SyncStatus = { state: "idle", pending: 0 };

  constructor(db: HisablyLocalDB, listener?: SyncListener) {
    this.db = db;
    this.listener = listener;
  }

  setListener(listener: SyncListener) {
    this.listener = listener;
    listener(this.status);
  }

  private update(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch };
    this.listener?.(this.status);
  }

  async refreshStatus() {
    const [pending, lastSyncedAt] = await Promise.all([this.db.getPendingCount(), this.db.getMeta<string>("lastSyncedAt")]);
    this.update({ pending, lastSyncedAt, state: navigator.onLine ? this.status.state : "offline" });
  }

  async sync(): Promise<boolean> {
    if (this.running) return this.running;
    this.running = this.performSync().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async performSync() {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      this.update({ state: "offline", message: "You are offline. Changes are safe on this device." });
      return false;
    }
    this.update({ state: "syncing", message: "Syncing with Turso…" });
    try {
      const allOperations = await this.db.getOutbox();
      const operations = latestOperations(allOperations);
      for (let start = 0; start < operations.length; start += 100) {
        const batch = operations.slice(start, start + 100);
        const response = await fetch("/api/sync", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ operations: batch, cursor: null }),
        });
        const result = await readResponse(response);
        const resolved = new Set([...result.applied, ...result.conflicts.map((conflict) => conflict.operationId)]);
        for (const conflict of result.conflicts) await this.db.applyConflict(conflict.item);
        // A full record snapshot makes older outbox entries for the same entity
        // redundant once the latest operation has been resolved. Remove every
        // superseded entry for resolved keys, not just the latest one.
        const resolvedKeys = new Set(batch.filter((operation) => resolved.has(operation.id)).map(operationKey));
        const ids = allOperations.filter((operation) => resolvedKeys.has(operationKey(operation))).map((operation) => operation.id);
        await this.db.removeOperations(ids);
        await this.refreshStatus();
      }

      let cursor: SyncResponse["nextCursor"] = null;
      let serverTime = new Date().toISOString();
      do {
        const response = await fetch("/api/sync", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ operations: [], cursor }),
        });
        const result = await readResponse(response);
        await this.db.applyRemoteItems(result.items);
        serverTime = result.serverTime || serverTime;
        cursor = result.nextCursor;
      } while (cursor);

      await this.db.setMeta("lastSyncedAt", serverTime);
      await this.refreshStatus();
      this.update({ state: "synced", message: "All changes are synced", lastSyncedAt: serverTime });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not sync";
      this.update({ state: "error", message });
      return false;
    }
  }
}
