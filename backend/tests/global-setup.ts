import { execSync } from "node:child_process";

/** Test veritabanını en güncel migration'lara getirir */
export default function setup(): void {
  const url = process.env["TEST_DATABASE_URL"] ?? "postgresql://postgres:postgres@localhost:5432/kentgoz_test?schema=public";
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: { ...process.env, DATABASE_URL: url } });
}
