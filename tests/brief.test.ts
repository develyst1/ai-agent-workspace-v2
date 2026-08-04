import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { agents, items, offices } from "../src/db/schema.ts";
import { push } from "../src/core/mailbox.ts";
import { buildBrief } from "../src/core/brief.ts";

let officeId: string, porterId: string, soberId: string;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId, soberId } = await seedDemoOffice(db));
});

async function ctx(agentId: string) {
  const [office] = await db.select().from(offices).where(eq(offices.id, officeId));
  const [agent] = await db.select().from(agents).where(eq(agents.id, agentId));
  return { office: office!, agent: agent! };
}

test("brief names the agent, its role and the incoming message", async () => {
  const msg = await push(db, {
    officeId, fromKind: "human", toKind: "agent", toAgentId: porterId,
    body: "อยากได้ระบบ login",
  });
  const { office, agent } = await ctx(porterId);

  const brief = await buildBrief(db, agent, office, msg);

  expect(brief).toContain("Porter");
  expect(brief).toContain("PM");
  expect(brief).toContain("อยากได้ระบบ login");
  expect(brief).toContain("มนุษย์");
});

test("brief lists open items owned by the agent", async () => {
  await db.insert(items).values({
    officeId, key: "REQ-001", kind: "REQ", title: "ระบบ login",
    status: "READY_FOR_SA", ownerAgentId: porterId,
  });
  const msg = await push(db, {
    officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "ต่อ",
  });
  const { office, agent } = await ctx(porterId);

  const brief = await buildBrief(db, agent, office, msg);

  expect(brief).toContain("REQ-001");
  expect(brief).toContain("READY_FOR_SA");
});

test("brief tells the agent exactly who it may hand off to", async () => {
  const msg = await push(db, {
    officeId, fromKind: "agent", fromAgentId: porterId,
    toKind: "agent", toAgentId: soberId, body: "REQ-001 พร้อมแล้ว",
  });
  const { office, agent } = await ctx(soberId);

  const brief = await buildBrief(db, agent, office, msg);

  expect(brief).toContain("handoff");
  expect(brief).toContain("Porter");
  expect(brief).not.toContain("Jason");
});

test("brief attributes an agent sender by name", async () => {
  const msg = await push(db, {
    officeId, fromKind: "agent", fromAgentId: porterId,
    toKind: "agent", toAgentId: soberId, body: "ส่งงานต่อ",
  });
  const { office, agent } = await ctx(soberId);

  const brief = await buildBrief(db, agent, office, msg);
  expect(brief).toContain("จาก Porter");
});

test("brief references the related item key when the incoming message has one", async () => {
  await db.insert(items).values({
    officeId, key: "REQ-001", kind: "REQ", title: "ระบบ login",
    status: "READY_FOR_SA", ownerAgentId: porterId,
  });
  const msg = await push(db, {
    officeId, fromKind: "human", toKind: "agent", toAgentId: porterId,
    body: "อัปเดตหน่อย", itemKey: "REQ-001",
  });
  const { office, agent } = await ctx(porterId);

  const brief = await buildBrief(db, agent, office, msg);

  expect(brief).toContain("(เกี่ยวกับ REQ-001)");
});

test("brief separates section headers with a blank line", async () => {
  const msg = await push(db, {
    officeId, fromKind: "human", toKind: "agent", toAgentId: porterId,
    body: "อยากได้ระบบ login",
  });
  const { office, agent } = await ctx(porterId);

  const brief = await buildBrief(db, agent, office, msg);

  expect(brief).toContain("\n\n## ข้อความที่เข้ามา");
});
