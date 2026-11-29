import "dotenv/config";

const DEFAULT_TEST_DATABASE_URL = "postgres://lexi:lexi@localhost:5432/lexi_test";

export function getTestDatabaseUrl(): string {
  const url = process.env.DATABASE_URL_TEST ?? DEFAULT_TEST_DATABASE_URL;
  const databaseName = new URL(url).pathname.slice(1);
  // Tests truncate every table, so refuse anything that doesn't look like a dedicated test database.
  if (!/^\w+_test$/.test(databaseName)) {
    throw new Error(`DATABASE_URL_TEST must point at a database whose name ends in "_test" (got "${databaseName}").`);
  }
  return url;
}
