import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { agents, offices } from "../src/db/schema.ts";
import { buildQueryOptions } from "../src/runner/options.ts";

let officeId: string, porterId: string;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId } = await seedDemoOffice(db));
});

test("options pin cwd, model and the agent's own rules", async () => {
  const [office] = await db.select().from(offices).where(eq(offices.id, officeId));
  const [agent] = await db.select().from(agents).where(eq(agents.id, porterId));

  const opts = buildQueryOptions(agent!, office!, { fake: true } as never);

  expect(opts.cwd).toBe(office!.workspacePath);
  expect(opts.model).toBe("claude-sonnet-5");
  expect(opts.systemPrompt).toContain("Porter");
  expect(opts.systemPrompt).toContain("กฏออฟฟิศ");
});

test("options isolate the agent from the host machine's settings", async () => {
  const [office] = await db.select().from(offices).where(eq(offices.id, officeId));
  const [agent] = await db.select().from(agents).where(eq(agents.id, porterId));

  const opts = buildQueryOptions(agent!, office!, { fake: true } as never);

  expect(opts.settingSources).toEqual([]);
  expect(opts.permissionMode).toBe("dontAsk");
  expect(opts.disallowedTools).toContain("Bash(psql *)");
  expect(opts.maxTurns).toBe(30);
  expect(opts.maxBudgetUsd).toBe(1);
});

test("resume is set only when the agent already has a session", async () => {
  const [office] = await db.select().from(offices).where(eq(offices.id, officeId));
  const [fresh] = await db.select().from(agents).where(eq(agents.id, porterId));
  expect(buildQueryOptions(fresh!, office!, {} as never).resume).toBeUndefined();

  await db.update(agents).set({ sessionId: "sess-xyz" }).where(eq(agents.id, porterId));
  const [returning] = await db.select().from(agents).where(eq(agents.id, porterId));
  expect(buildQueryOptions(returning!, office!, {} as never).resume).toBe("sess-xyz");
});
