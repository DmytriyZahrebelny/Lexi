import { defineConfig } from "vitest/config";

import { getTestDatabaseUrl } from "./src/test-utils/test-database-url.ts";

export default defineConfig({
  test: {
    environment: "node",
    globalSetup: ["./src/test-utils/global-setup.ts"],
    setupFiles: ["./src/test-utils/setup.ts"],
    // Integration tests share one database and truncate it between tests, so test files must not run concurrently.
    fileParallelism: false,
    env: {
      DATABASE_URL: getTestDatabaseUrl(),
      JWT_SECRET: "test-jwt-secret-that-is-at-least-32-characters",
      NODE_ENV: "test",
      // Lets tests pick a client address with X-Forwarded-For, as if behind one trusted proxy.
      TRUSTED_PROXY_HOPS: "1",
    },
  },
});
