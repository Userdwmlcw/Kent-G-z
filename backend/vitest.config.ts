import { defineConfig } from "vitest/config";

const TEST_DATABASE_URL =
  process.env["TEST_DATABASE_URL"] ?? "postgresql://postgres:postgres@localhost:5432/kentgoz_test?schema=public";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    env: {
      NODE_ENV: "test",
      DATABASE_URL: TEST_DATABASE_URL,
      JWT_SECRET: "test-secret-test-secret-test-secret-123456",
      LOG_LEVEL: "silent",
    },
    // Entegrasyon testleri aynı veritabanını paylaşır → dosyalar sırayla çalışır
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
