import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

export async function openDatabase(filename: string) {
  mkdirSync(dirname(filename), { recursive: true });
  const client = createClient({ url: `file:${filename}` });
  try {
    await client.execute("PRAGMA foreign_keys = ON");
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: join(process.cwd(), "drizzle") });
    const result = await client.execute("PRAGMA foreign_keys");
    if (result.rows[0]?.foreign_keys !== 1) throw new Error("Foreign keys disabled");
    return db;
  } catch (error) {
    client.close();
    throw error;
  }
}

let connection: ReturnType<typeof openDatabase> | undefined;

export function database() {
  connection ??= openDatabase(process.env.UNDERTEXT_DB_PATH || join(process.cwd(), "data", "undertext.sqlite")).catch(error => {
    connection = undefined;
    throw error;
  });
  return connection;
}
