export const TRANSACTION_TYPES = ["income", "expense", "lend", "borrow", "receive", "repay"] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];
export type Theme = "light" | "dark";
export type EntityKind = "transaction" | "person" | "settings";

export type PersonRecord = {
  id: string;
  userId: string;
  name: string;
  phone: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type TransactionRecord = {
  id: string;
  userId: string;
  type: TransactionType;
  amountMinor: number;
  person: string;
  category: string;
  date: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type SettingsRecord = {
  userId: string;
  openingBalanceMinor: number;
  theme: Theme;
  updatedAt: string;
};

export type SyncRecord = PersonRecord | TransactionRecord | SettingsRecord;

export type SyncItem = {
  entity: EntityKind;
  record: SyncRecord;
};

export type SyncOperation = {
  id: string;
  entity: EntityKind;
  entityId: string;
  action: "upsert" | "delete";
  record: SyncRecord;
  createdAt: string;
};

export type SyncCursor = {
  updatedAt: string;
  id: string;
};

export type SyncConflict = {
  operationId: string;
  item: SyncItem;
  reason: "newer_remote";
};

export type SyncResponse = {
  applied: string[];
  conflicts: SyncConflict[];
  items: SyncItem[];
  nextCursor: SyncCursor | null;
  serverTime: string;
};

export const emptySettings = (userId: string): SettingsRecord => ({
  userId,
  openingBalanceMinor: 0,
  theme: "light",
  updatedAt: new Date(0).toISOString(),
});
