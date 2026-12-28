import { z } from "zod";
import { TRANSACTION_TYPES } from "./types";

const isoDate = z.string().max(40).refine((value) => !Number.isNaN(Date.parse(value)), "Invalid timestamp");
const id = z.string().min(1).max(120);
const text = (max: number) => z.string().max(max);

const personSchema = z.object({
  id,
  userId: id,
  name: text(200).min(1),
  phone: text(80),
  createdAt: isoDate,
  updatedAt: isoDate,
  deletedAt: isoDate.nullable(),
});

const transactionSchema = z.object({
  id,
  userId: id,
  type: z.enum(TRANSACTION_TYPES),
  amountMinor: z.number().int().positive().max(100_000_000_000_000),
  person: text(200),
  category: text(200),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: text(2000),
  createdAt: isoDate,
  updatedAt: isoDate,
  deletedAt: isoDate.nullable(),
});

const settingsSchema = z.object({
  userId: id,
  openingBalanceMinor: z.number().int().min(-100_000_000_000_000).max(100_000_000_000_000),
  theme: z.enum(["light", "dark"]),
  updatedAt: isoDate,
});

const recordSchema = z.union([personSchema, transactionSchema, settingsSchema]);

export const syncRequestSchema = z
  .object({
    operations: z.array(
      z.object({
        id,
        entity: z.enum(["transaction", "person", "settings"]),
        entityId: id,
        action: z.enum(["upsert", "delete"]),
        record: recordSchema,
        createdAt: isoDate,
      }),
    ).max(100),
    cursor: z.object({ updatedAt: isoDate, id }).nullable().optional(),
  })
  .superRefine((request, context) => {
    for (const [index, operation] of request.operations.entries()) {
      const record = operation.record;
      if (operation.entity === "transaction") {
        if (!("type" in record) || record.id !== operation.entityId) {
          context.addIssue({ code: "custom", path: [`operations`, index], message: "Transaction record does not match its operation" });
        }
      } else if (operation.entity === "person") {
        if (!("name" in record) || record.id !== operation.entityId) {
          context.addIssue({ code: "custom", path: [`operations`, index], message: "Person record does not match its operation" });
        }
      } else if (!("openingBalanceMinor" in record) || record.userId !== operation.entityId) {
        context.addIssue({ code: "custom", path: [`operations`, index], message: "Settings record does not match its operation" });
      }
    }
  });

export type SyncRequest = z.infer<typeof syncRequestSchema>;
