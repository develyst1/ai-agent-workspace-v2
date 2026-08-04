import { eq } from "drizzle-orm";
import { db, sql } from "../db/client.ts";
import { agents, offices } from "../db/schema.ts";
import { push } from "../core/mailbox.ts";

const body = process.argv.slice(2).join(" ").trim();
if (!body) {
  console.error('ใช้: npm run office:send -- "ความต้องการของคุณ"');
  process.exit(1);
}

const [office] = await db.select().from(offices).where(eq(offices.slug, "demo"));
if (!office) {
  console.error('ยังไม่มี office "demo" — รัน `npm run seed` ก่อน');
  process.exit(1);
}

const staff = await db.select().from(agents).where(eq(agents.officeId, office.id));
const porter = staff.find((a) => a.name === "Porter");
if (!porter) {
  console.error("ไม่พบ Porter ในออฟฟิศนี้");
  process.exit(1);
}

await push(db, {
  officeId: office.id,
  fromKind: "human",
  toKind: "agent",
  toAgentId: porter.id,
  body,
});

console.log(`ส่งให้ Porter แล้ว: ${body}`);
await sql.end();
