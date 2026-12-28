import test from "node:test";
import assert from "node:assert/strict";
import { syncRequestSchema } from "../src/lib/sync-schema";

const now = new Date().toISOString();
const person = { id: "p1", userId: "u1", name: "Test", phone: "", createdAt: now, updatedAt: now, deletedAt: null };
const operation = { id: "op1", entity: "person", entityId: "p1", action: "upsert", record: person, createdAt: now };

test("valid sync operations are accepted", () => {
  const result = syncRequestSchema.safeParse({ operations: [operation], cursor: null });
  assert.equal(result.success, true);
});

test("entity and record IDs must match", () => {
  const result = syncRequestSchema.safeParse({ operations: [{ ...operation, entityId: "different" }] });
  assert.equal(result.success, false);
});

test("operation batches are bounded", () => {
  const result = syncRequestSchema.safeParse({ operations: Array.from({ length: 101 }, (_, index) => ({ ...operation, id: `op-${index}` })) });
  assert.equal(result.success, false);
});
