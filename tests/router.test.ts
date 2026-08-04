import { beforeEach, expect, test } from "vitest";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { agents, edges } from "../src/db/schema.ts";
import { allows, neighbors, resolveByName } from "../src/core/router.ts";
import { eq } from "drizzle-orm";

let officeId: string, porterId: string, soberId: string;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId, soberId } = await seedDemoOffice(db));
});

test("allows a handoff along an existing edge", async () => {
  expect(await allows(db, porterId, "Sober")).toBe(true);
  expect(await allows(db, soberId, "Porter")).toBe(true);
});

test("rejects a handoff to an agent with no edge", async () => {
  const [jason] = await db.insert(agents).values({
    officeId, name: "Jason", role: "BE", model: "claude-sonnet-5",
  }).returning();
  await db.insert(edges).values({ officeId, fromAgentId: soberId, toAgentId: jason!.id });

  expect(await allows(db, porterId, "Jason")).toBe(false);
  expect(await allows(db, soberId, "Jason")).toBe(true);
});

test("rejects an unknown agent name", async () => {
  expect(await allows(db, porterId, "Somchai")).toBe(false);
});

test("neighbors lists reachable agent names", async () => {
  expect(await neighbors(db, porterId)).toEqual(["Sober"]);
});

test("resolveByName finds an agent in the office", async () => {
  const found = await resolveByName(db, officeId, "Sober");
  expect(found?.id).toBe(soberId);
  expect(await resolveByName(db, officeId, "Nobody")).toBeNull();
});
