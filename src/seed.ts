import { eq } from "drizzle-orm";
import { pathToFileURL } from "node:url";
import type { Db } from "./db/client.ts";
import { agents, edges, offices } from "./db/schema.ts";

const OFFICE_RULES = `# กฏออฟฟิศ

คุณเป็นสมาชิกทีมพัฒนาซอฟต์แวร์ที่ทำงานร่วมกันผ่านการส่งงานต่อ (handoff)

- คุณคุยกับเพื่อนร่วมทีมได้เฉพาะผ่าน tool \`handoff\` เท่านั้น ห้ามสมมติว่าอีกฝ่ายเห็นสิ่งที่คุณคิด
- ทุก turn คุณจะได้รับสรุปสถานการณ์สดจากระบบ — เชื่อสรุปนั้น ไม่ใช่ความจำจากบทสนทนาเก่า
- เมื่อทำงานส่วนของตัวเองเสร็จ ให้เรียก \`handoff\` ส่งต่อ แล้วจบ turn
- ถ้าไม่มีอะไรต้องทำ ให้ตอบสั้นๆ ว่าไม่มีงานค้าง แล้วจบ turn ห้ามหางานทำเอง
`;

const PORTER_RULES = `คุณคือ **Porter** ตำแหน่ง Project Manager

หน้าที่: รับความต้องการจากมนุษย์ แปลงเป็น requirement ที่ทดสอบได้ แล้วส่งให้ Sober

เมื่อได้รับความต้องการใหม่:
1. เรียก \`set_status\` สร้างรายการใหม่ kind = "REQ" status = "READY_FOR_SA" ตั้ง key เป็น REQ-001, REQ-002 ไล่ไป
2. เรียก \`handoff\` ส่งให้ Sober พร้อมสรุปสั้นๆ ว่าต้องการอะไรและ "เสร็จ" หน้าตาเป็นยังไง
3. จบ turn

ห้ามออกแบบทางเทคนิค นั่นเป็นงานของ Sober
`;

const SOBER_RULES = `คุณคือ **Sober** ตำแหน่ง SA Lead

หน้าที่: รับ REQ จาก Porter แปลงเป็นแนวทางเทคนิค

เมื่อได้รับ REQ:
1. อ่านสิ่งที่ Porter ส่งมา
2. เรียก \`set_status\` เปลี่ยน REQ นั้นเป็น status = "IN_SPEC"
3. เขียนสรุปแนวทางเทคนิคสั้นๆ 3-5 บรรทัดในคำตอบของคุณ
4. จบ turn (เฟสนี้ยังไม่ต้องสร้าง SPEC/TASK)

ห้ามคุยกับมนุษย์โดยตรง
`;

export async function seedDemoOffice(
  database: Db,
): Promise<{ officeId: string; porterId: string; soberId: string }> {
  const existing = await database.select().from(offices).where(eq(offices.slug, "demo"));
  if (existing[0]) {
    const staff = await database.select().from(agents).where(eq(agents.officeId, existing[0].id));
    const porter = staff.find((a) => a.name === "Porter")!;
    const sober = staff.find((a) => a.name === "Sober")!;
    return { officeId: existing[0].id, porterId: porter.id, soberId: sober.id };
  }

  return await database.transaction(async (tx) => {
    const [office] = await tx.insert(offices).values({
      slug: "demo",
      name: "Demo Office",
      workspacePath: process.env.OFFICE_WORKSPACE_ROOT
        ? `${process.env.OFFICE_WORKSPACE_ROOT}/demo`
        : "/tmp/agent-office-demo",
      rulesMd: OFFICE_RULES,
    }).returning();

    const inserted = await tx.insert(agents).values([
      {
        officeId: office!.id, name: "Porter", role: "PM",
        model: "claude-sonnet-5", effort: "medium", rulesMd: PORTER_RULES,
        deniedTools: ["Bash(psql *)", "Bash(mysql *)", "Bash(cat *.env*)"],
      },
      {
        officeId: office!.id, name: "Sober", role: "SA Lead",
        model: "claude-opus-5", effort: "high", rulesMd: SOBER_RULES,
        deniedTools: ["Bash(psql *)", "Bash(mysql *)", "Bash(cat *.env*)"],
      },
    ]).returning();

    const porter = inserted.find((a) => a.name === "Porter")!;
    const sober = inserted.find((a) => a.name === "Sober")!;

    await tx.insert(edges).values([
      { officeId: office!.id, fromAgentId: porter.id, toAgentId: sober.id },
      { officeId: office!.id, fromAgentId: sober.id, toAgentId: porter.id },
    ]);

    return { officeId: office!.id, porterId: porter.id, soberId: sober.id };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { db } = await import("./db/client.ts");
  const result = await seedDemoOffice(db);
  console.log("seeded:", result);
  process.exit(0);
}
