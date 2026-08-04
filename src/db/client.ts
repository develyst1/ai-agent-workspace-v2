import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";

const url = process.env.TEST_DATABASE_URL && process.env.NODE_ENV === "test"
  ? process.env.TEST_DATABASE_URL
  : process.env.DATABASE_URL;

if (!url) throw new Error("DATABASE_URL is not set");

export const sql = postgres(url, { max: 5 });
export const db = drizzle(sql, { schema });
export type Db = typeof db;
