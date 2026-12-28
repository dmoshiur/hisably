import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getDatabase } from "@/lib/server-db";
import { syncRequestSchema, type SyncRequest } from "@/lib/sync-schema";
import type {
  EntityKind,
  PersonRecord,
  SettingsRecord,
  SyncItem,
  SyncOperation,
  SyncRecord,
  TransactionRecord,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE_SIZE = 200;

type ExistingRow = Record<string, unknown>;

function asString(value: unknown) {
  return String(value ?? "");
}

function normalizeRecord(record: SyncRecord): SyncRecord {
  const updatedAt = new Date(record.updatedAt).toISOString();
  if (!("deletedAt" in record)) return { ...record, updatedAt };
  return {
    ...record,
    createdAt: new Date(record.createdAt).toISOString(),
    updatedAt,
    deletedAt: record.deletedAt ? new Date(record.deletedAt).toISOString() : null,
  } as SyncRecord;
}

function mapPerson(row: ExistingRow): PersonRecord {
  return {
    id: asString(row.id),
    userId: asString(row.user_id),
    name: asString(row.name),
    phone: asString(row.phone),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
    deletedAt: row.deleted_at == null ? null : asString(row.deleted_at),
  };
}

function mapTransaction(row: ExistingRow): TransactionRecord {
  return {
    id: asString(row.id),
    userId: asString(row.user_id),
    type: asString(row.type) as TransactionRecord["type"],
    amountMinor: Number(row.amount_minor),
    person: asString(row.person),
    category: asString(row.category),
    date: asString(row.date),
    note: asString(row.note),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
    deletedAt: row.deleted_at == null ? null : asString(row.deleted_at),
  };
}

function mapSettings(row: ExistingRow): SettingsRecord {
  return {
    userId: asString(row.user_id),
    openingBalanceMinor: Number(row.opening_balance_minor),
    theme: asString(row.theme) as SettingsRecord["theme"],
    updatedAt: asString(row.updated_at),
  };
}

function existingItem(entity: EntityKind, row: ExistingRow): SyncItem {
  if (entity === "person") return { entity, record: mapPerson(row) };
  if (entity === "transaction") return { entity, record: mapTransaction(row) };
  return { entity, record: mapSettings(row) };
}

function tableFor(entity: EntityKind) {
  if (entity === "person") return "hisably_people";
  if (entity === "transaction") return "hisably_transactions";
  return "hisably_settings";
}

function idColumn(entity: EntityKind) {
  return entity === "settings" ? "user_id" : "id";
}

async function findExisting(db: ReturnType<typeof getDatabase>, operation: SyncOperation) {
  const table = tableFor(operation.entity);
  const column = idColumn(operation.entity);
  const result = await db.execute({
    sql: `SELECT * FROM ${table} WHERE ${column} = ?`,
    args: [operation.entityId],
  });
  return result.rows[0] as ExistingRow | undefined;
}

async function writeOperation(db: ReturnType<typeof getDatabase>, userId: string, operation: SyncOperation) {
  const record = operation.record;
  const deletedAt = operation.action === "delete" ? record.updatedAt : null;

  if (operation.entity === "person") {
    if (!("name" in record)) throw new Error("Invalid person record");
    await db.execute({
      sql: `INSERT INTO hisably_people
        (id, user_id, name, phone, created_at, updated_at, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          user_id=excluded.user_id, name=excluded.name, phone=excluded.phone,
          created_at=excluded.created_at, updated_at=excluded.updated_at, deleted_at=excluded.deleted_at
        WHERE hisably_people.user_id=excluded.user_id
          AND hisably_people.updated_at<=excluded.updated_at`,
      args: [record.id, userId, record.name, record.phone, record.createdAt, record.updatedAt, deletedAt],
    });
    return;
  }

  if (operation.entity === "transaction") {
    if (!("type" in record)) throw new Error("Invalid transaction record");
    await db.execute({
      sql: `INSERT INTO hisably_transactions
        (id, user_id, type, amount_minor, person, category, date, note, created_at, updated_at, deleted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          user_id=excluded.user_id, type=excluded.type, amount_minor=excluded.amount_minor,
          person=excluded.person, category=excluded.category, date=excluded.date, note=excluded.note,
          created_at=excluded.created_at, updated_at=excluded.updated_at, deleted_at=excluded.deleted_at
        WHERE hisably_transactions.user_id=excluded.user_id
          AND hisably_transactions.updated_at<=excluded.updated_at`,
      args: [
        record.id, userId, record.type, record.amountMinor, record.person, record.category,
        record.date, record.note, record.createdAt, record.updatedAt, deletedAt,
      ],
    });
    return;
  }

  if (!("openingBalanceMinor" in record)) throw new Error("Invalid settings record");
  await db.execute({
    sql: `INSERT INTO hisably_settings (user_id, opening_balance_minor, theme, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        opening_balance_minor=excluded.opening_balance_minor, theme=excluded.theme, updated_at=excluded.updated_at
      WHERE hisably_settings.updated_at<=excluded.updated_at`,
    args: [userId, record.openingBalanceMinor, record.theme, record.updatedAt],
  });
}

async function pullItems(db: ReturnType<typeof getDatabase>, userId: string, request: SyncRequest) {
  // JSON payloads keep the three different table shapes in one keyset-paginated
  // query. The cursor is (updated_at, id), so equal timestamps cannot skip rows.
  const sql = `
    SELECT * FROM (
      SELECT 'person' AS entity, id, updated_at,
        json_object('id', id, 'userId', user_id, 'name', name, 'phone', phone,
          'createdAt', created_at, 'updatedAt', updated_at, 'deletedAt', deleted_at) AS payload
        FROM hisably_people WHERE user_id = ?
      UNION ALL
      SELECT 'transaction' AS entity, id, updated_at,
        json_object('id', id, 'userId', user_id, 'type', type, 'amountMinor', amount_minor,
          'person', person, 'category', category, 'date', date, 'note', note,
          'createdAt', created_at, 'updatedAt', updated_at, 'deletedAt', deleted_at) AS payload
        FROM hisably_transactions WHERE user_id = ?
      UNION ALL
      SELECT 'settings' AS entity, user_id AS id, updated_at,
        json_object('userId', user_id, 'openingBalanceMinor', opening_balance_minor,
          'theme', theme, 'updatedAt', updated_at) AS payload
        FROM hisably_settings WHERE user_id = ?
    )
    WHERE updated_at > ? OR (updated_at = ? AND id > ?)
    ORDER BY updated_at ASC, id ASC
    LIMIT ?`;
  const cursor = request.cursor;
  const result = await db.execute({
    sql,
    args: [userId, userId, userId, cursor?.updatedAt || "", cursor?.updatedAt || "", cursor?.id || "", PAGE_SIZE + 1],
  });
  const rows = result.rows as unknown as Array<{ entity: string; id: string; updated_at: string; payload: string }>;
  const hasMore = rows.length > PAGE_SIZE;
  const page = rows.slice(0, PAGE_SIZE);
  const items = page.map((row) => ({
    entity: row.entity as EntityKind,
    record: JSON.parse(row.payload) as SyncRecord,
  }));
  const last = page.at(-1);
  return {
    items,
    nextCursor: hasMore && last ? { updatedAt: last.updated_at, id: last.id } : null,
  };
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = syncRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid sync payload", issues: parsed.error.issues }, { status: 400 });
  }
  const parsedRequest = parsed.data as SyncRequest;
  const syncRequest: SyncRequest = {
    ...parsedRequest,
    cursor: parsedRequest.cursor ? { ...parsedRequest.cursor, updatedAt: new Date(parsedRequest.cursor.updatedAt).toISOString() } : parsedRequest.cursor,
    operations: parsedRequest.operations.map((operation) => ({
      ...operation,
      record: normalizeRecord(operation.record),
    })),
  };
  const userId = session.user.id;
  const db = getDatabase();

  // Check every ownership relationship before writing any operation.
  const existing = new Map<string, ExistingRow | undefined>();
  for (const operation of syncRequest.operations) {
    if (operation.record.userId !== userId) {
      return NextResponse.json({ error: "Record owner does not match the signed-in user" }, { status: 403 });
    }
    const row = await findExisting(db, operation);
    if (row && asString(row.user_id) !== userId) {
      return NextResponse.json({ error: "You cannot modify another user's record" }, { status: 403 });
    }
    existing.set(operation.id, row);
  }

  const applied: string[] = [];
  const conflicts: Array<{ operationId: string; item: SyncItem; reason: "newer_remote" }> = [];
  for (const operation of syncRequest.operations) {
    const row = existing.get(operation.id);
    if (row && asString(row.updated_at) > operation.record.updatedAt) {
      conflicts.push({ operationId: operation.id, item: existingItem(operation.entity, row), reason: "newer_remote" });
      continue;
    }
    await writeOperation(db, userId, operation);
    applied.push(operation.id);
  }

  const pulled = await pullItems(db, userId, syncRequest);
  return NextResponse.json({
    applied,
    conflicts,
    ...pulled,
    serverTime: new Date().toISOString(),
  });
}
