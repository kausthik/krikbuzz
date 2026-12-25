import { existsSync } from "node:fs";

// Variables that are already set win over the file
if (existsSync(".env")) process.loadEnvFile(".env");

export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}
