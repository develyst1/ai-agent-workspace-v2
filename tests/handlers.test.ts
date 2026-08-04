import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { items, messages, offices } from "../src/db/schema.ts";
import { handleHandoff, handleSetStatus } from "../src/tools/handlers.ts";
import type { ToolContext } from "../src/tools/handlers.ts";

let officeId: string, porterId: string, soberId: string;
let porterCtx: ToolContext;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId, soberId } = await seedDemoOffice(db));
  porterCtx = { db, officeId, agentId: porterId, agentName: "Porter", chainDepth: 0 };
});

test("handoff to an allowed neighbour pushes a pending message", async () => {
  const result = await handleHandoff(porterCtx, {
    to: "Sober", body: "REQ-001 พร้อมทำ spec", itemKey: "REQ-001",
  });

  expect(result.isError).toBe(false);

  const inbox = await db.select().from(messages).where(eq(messages.toAgentId, soberId));
  expect(inbox).toHaveLength(1);
  expect(inbox[0]!.state).toBe("pending");
  expect(inbox[0]!.chainDepth).toBe(1);
  expect(inbox[0]!.fromAgentId).toBe(porterId);
});

test("handoff to a non-neighbour is rejected and writes nothing", async () => {
  const result = await handleHandoff(porterCtx, { to: "Jason", body: "ทำให้หน่อย" });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("Sober");

  const all = await db.select().from(messages);
  expect(all).toHaveLength(0);
});

test("handoff refuses once the chain is too deep", async () => {
  const deep: ToolContext = { ...porterCtx, chainDepth: 10 };
  const result = await handleHandoff(deep, { to: "Sober", body: "วนอีกรอบ" });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("ลึกเกิน");
  expect(await db.select().from(messages)).toHaveLength(0);
});

test("set_status creates an item the first time", async () => {
  const result = await handleSetStatus(porterCtx, {
    key: "REQ-001", kind: "REQ", title: "ระบบ login", status: "READY_FOR_SA",
  });

  expect(result.isError).toBe(false);
  const rows = await db.select().from(items);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.status).toBe("READY_FOR_SA");
  expect(rows[0]!.ownerAgentId).toBe(porterId);
});

test("set_status updates an existing item instead of duplicating", async () => {
  await handleSetStatus(porterCtx, {
    key: "REQ-001", kind: "REQ", title: "ระบบ login", status: "READY_FOR_SA",
  });
  const soberCtx: ToolContext = { db, officeId, agentId: soberId, agentName: "Sober", chainDepth: 1 };
  await handleSetStatus(soberCtx, {
    key: "REQ-001", kind: "REQ", title: "ระบบ login", status: "IN_SPEC",
  });

  const rows = await db.select().from(items);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.status).toBe("IN_SPEC");
  expect(rows[0]!.ownerAgentId).toBe(soberId);
});

test("handoff is rejected when caller's claimed office does not match their real office", async () => {
  const [otherOffice] = await db.insert(offices).values({
    slug: "other",
    name: "Other Office",
    workspacePath: "/tmp/agent-office-other",
  }).returning();

  const mismatchedCtx: ToolContext = { ...porterCtx, officeId: otherOffice!.id };
  const result = await handleHandoff(mismatchedCtx, { to: "Sober", body: "ทำให้หน่อย" });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("REJECTED");
  expect(await db.select().from(messages)).toHaveLength(0);
});

test("set_status is rejected when caller's claimed office does not match their real office", async () => {
  const [otherOffice] = await db.insert(offices).values({
    slug: "other",
    name: "Other Office",
    workspacePath: "/tmp/agent-office-other",
  }).returning();

  const mismatchedCtx: ToolContext = { ...porterCtx, officeId: otherOffice!.id };
  const result = await handleSetStatus(mismatchedCtx, {
    key: "REQ-001", kind: "REQ", title: "ระบบ login", status: "READY_FOR_SA",
  });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("REJECTED");
  expect(await db.select().from(items)).toHaveLength(0);
});

test("concurrent set_status calls for the same new key create exactly one row", async () => {
  const [r1, r2] = await Promise.all([
    handleSetStatus(porterCtx, {
      key: "REQ-CONC", kind: "REQ", title: "ระบบ login", status: "READY_FOR_SA",
    }),
    handleSetStatus(porterCtx, {
      key: "REQ-CONC", kind: "REQ", title: "ระบบ login", status: "READY_FOR_SA",
    }),
  ]);

  expect(r1.isError).toBe(false);
  expect(r2.isError).toBe(false);

  const rows = await db.select().from(items).where(eq(items.key, "REQ-CONC"));
  expect(rows).toHaveLength(1);
});
