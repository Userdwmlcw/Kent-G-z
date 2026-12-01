import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // `prisma generate` veritabanı gerektirmez; migrate/seed komutları DATABASE_URL ister.
    url: process.env["DATABASE_URL"] ?? "",
  },
});
