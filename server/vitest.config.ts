import { generateVAPIDKeys } from "web-push";
import { defineConfig } from "vitest/config";

const url = process.env.TEST_DATABASE_URL ?? "postgresql://localhost:5432/krikbuzz_test";
const vapid = generateVAPIDKeys();

export default defineConfig({
  test: {
    // Set here so tests can never reach the real database or Groq account in .env
    env: {
      DATABASE_URL: url,
      DATABASE_URL_DIRECT: url,
      JWT_SECRET: "test-secret",
      GROQ_API_KEY: "",
      REDIS_URL: "",
      VAPID_PUBLIC_KEY: vapid.publicKey,
      VAPID_PRIVATE_KEY: vapid.privateKey,
      ADMIN_EMAIL: "admin@test.local",
      ADMIN_PASSWORD: "admin-password",
    },
    include: ["tests/**/*.test.ts"],
    // The API and realtime tests share one database
    fileParallelism: false,
  },
});
