import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";

import { getTestDatabaseUrl } from "./test-database-url";

const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle", import.meta.url));

export async function setup() {
  const url = getTestDatabaseUrl();
  await ensureDatabaseExists(url);

  const pool = new Pool({ connectionString: url });
  try {
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await pool.end();
  }
}

async function ensureDatabaseExists(url: string) {
  const databaseName = new URL(url).pathname.slice(1);
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";

  const client = new Client({ connectionString: adminUrl.toString() });
  try {
    await client.connect();
  } catch (cause) {
    throw new Error(
      `Could not connect to Postgres at ${adminUrl.host} to run the API tests. ` +
        "Start it with `docker compose up -d postgres`, or point DATABASE_URL_TEST at a running server.",
      { cause },
    );
  }

  try {
    const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [databaseName]);
    if (rowCount === 0) {
      // Safe to interpolate: getTestDatabaseUrl only allows word characters in the name.
      await client.query(`CREATE DATABASE "${databaseName}"`);
    }
  } finally {
    await client.end();
  }
}
