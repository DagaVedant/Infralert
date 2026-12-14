import { defineConfig } from "vitest/config";

// the tests share one local database, so files run one at a time
export default defineConfig({
  test: { include: ["tests/issues/**/*.test.ts"], globalSetup: "tests/issues/setup.ts", fileParallelism: false, testTimeout: 30_000, hookTimeout: 60_000 }
});
