import { readFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createClient } from "@libsql/client";

const databaseUrl = process.env.TURSO_DATABASE_URL;
if (!databaseUrl) {
  throw new Error("Set TURSO_DATABASE_URL before running db:migrate.");
}

const schema = await readFile(new URL("../db/schema.sql", import.meta.url), "utf8");

if (databaseUrl.startsWith("file:")) {
  const path = resolve(databaseUrl.slice("file:".length).replace(/^\/\//, ""));
  await mkdir(dirname(path), { recursive: true });
  const database = new DatabaseSync(path);
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec(schema);
  database.close();
  console.log(`Migrated local database: ${path}`);
} else {
  const client = createClient({
    url: databaseUrl,
    authToken: process.env.TURSO_AUTH_TOKEN,
  });
  try {
    for (const statement of schema.split(";")) {
      if (statement.trim()) await client.execute(statement);
    }
    console.log(`Migrated Turso database: ${databaseUrl}`);
  } finally {
    client.close();
  }
}
