import { db, sql } from "../db/client.ts";
import { runOffice } from "../dispatcher.ts";

const slug = process.argv[2] ?? "demo";
await runOffice(db, slug);
await sql.end();
