import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { messages } from "../src/db/schema.ts";
import { push } from "../src/core/mailbox.ts";
import { runOffice } from "../src/dispatcher.ts";
import { handleHandoff } from "../src/tools/handlers.ts";

let officeId: string, porterId: string, soberId: string;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId, soberId } = await seedDemoOffice(db));
});

test("runs nothing when every inbox is empty", async () => {
  const turns = await runOffice(db, "demo", { runTurnFn: async () => ({ costUsd: 0, sessionId: null }) });
  expect(turns).toBe(0);
});

test("drains one message and marks it done", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน" });

  const turns = await runOffice(db, "demo", { runTurnFn: async () => ({ costUsd: 0, sessionId: null }) });

  expect(turns).toBe(1);
  const rows = await db.select().from(messages);
  expect(rows[0]!.state).toBe("done");
});

test("follows a handoff produced during a turn", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน" });

  const turns = await runOffice(db, "demo", {
    runTurnFn: async (database, agent, office, incoming) => {
      if (agent.name === "Porter") {
        await handleHandoff(
          { db: database, officeId: office.id, agentId: agent.id, agentName: agent.name, chainDepth: incoming.chainDepth },
          { to: "Sober", body: "ต่อให้ที" },
        );
      }
      return { costUsd: 0, sessionId: null };
    },
  });

  expect(turns).toBe(2);
  const inbox = await db.select().from(messages).where(eq(messages.toAgentId, soberId));
  expect(inbox).toHaveLength(1);
  expect(inbox[0]!.state).toBe("done");
});

test("stops at maxTurns even if work remains", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน" });

  const turns = await runOffice(db, "demo", {
    maxTurns: 2,
    runTurnFn: async (database, agent, office, incoming) => {
      const other = agent.name === "Porter" ? "Sober" : "Porter";
      await handleHandoff(
        { db: database, officeId: office.id, agentId: agent.id, agentName: agent.name, chainDepth: incoming.chainDepth },
        { to: other, body: "วนต่อ" },
      );
      return { costUsd: 0, sessionId: null };
    },
  });

  expect(turns).toBe(2);
});

test("a failing turn still releases the message instead of jamming the queue", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน" });

  const turns = await runOffice(db, "demo", {
    runTurnFn: async () => {
      throw new Error("boom");
    },
  });

  expect(turns).toBe(1);
  const rows = await db.select().from(messages);
  expect(rows[0]!.state).toBe("done");
});
