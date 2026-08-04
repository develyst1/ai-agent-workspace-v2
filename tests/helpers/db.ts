import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../../src/db/schema.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL is not set — ดู .env.example");

export const sql = postgres(url, { max: 3 });
export const db = drizzle(sql, { schema });

export async function resetDb(): Promise<void> {
  await sql`TRUNCATE events, messages, items, edges, agents, offices RESTART IDENTITY CASCADE`;
}
