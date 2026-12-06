import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./drizzle/production",
  schema: "./db/schema.ts",
  dialect: "sqlite",
});
