import { and, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import type { Agent, Message, Office } from "../db/schema.ts";
import { agents, items } from "../db/schema.ts";
import { neighbors } from "./router.ts";

export async function buildBrief(
  database: Db, agent: Agent, office: Office, incoming: Message,
): Promise<string> {
  const openItems = await database.select().from(items)
    .where(and(eq(items.officeId, office.id), eq(items.ownerAgentId, agent.id), ne(items.status, "DONE")))
    .orderBy(items.key);

  let senderLabel = "มนุษย์ (เจ้าของงาน)";
  if (incoming.fromKind === "agent" && incoming.fromAgentId) {
    const rows = await database.select({ name: agents.name })
      .from(agents).where(eq(agents.id, incoming.fromAgentId));
    senderLabel = `จาก ${rows[0]?.name ?? "ไม่ทราบชื่อ"}`;
  }

  const canSendTo = await neighbors(database, agent.id);

  const itemLines = openItems.length
    ? openItems.map((i) => `- ${i.key} (${i.status}) — ${i.title}`).join("\n")
    : "- ไม่มี";

  const lines: (string | null)[] = [
    `คุณคือ **${agent.name}** ตำแหน่ง ${agent.role} ของออฟฟิศ \`${office.slug}\``,
    "",
    "## งานค้างของคุณ",
    itemLines,
    "",
    "## ข้อความที่เข้ามา",
    `[${senderLabel}] ${incoming.body}`,
    incoming.itemKey ? `(เกี่ยวกับ ${incoming.itemKey})` : null,
    "",
    "## สิ่งที่คุณทำได้",
    `- \`handoff\` ส่งงานต่อได้เฉพาะ: ${canSendTo.length ? canSendTo.join(", ") : "ไม่มีใคร"}`,
    "- `set_status` สร้างหรือเปลี่ยนสถานะรายการงาน",
    "",
    "ทำงานของคุณให้เสร็จใน turn นี้ แล้วจบ — อย่ารอคำตอบจากใคร",
  ];

  return lines.filter((l) => l !== null).join("\n");
}
