import { defineConfig } from "vitest/config";

const url = process.env.TEST_DATABASE_URL ?? "postgresql://localhost:5432/krikbuzz_test";

export default defineConfig({
  test: {
    // Set here so tests can never reach the real database or Groq account in .env
    env: {
      DATABASE_URL: url,
      DATABASE_URL_DIRECT: url,
      JWT_SECRET: "test-secret",
      GROQ_API_KEY: "",
      ADMIN_EMAIL: "admin@test.local",
      ADMIN_PASSWORD: "admin-password",
    },
    include: ["tests/**/*.test.ts"],
    // The API and realtime tests share one database
    fileParallelism: false,
  },
});
