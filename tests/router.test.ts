import { beforeEach, expect, test } from "vitest";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { agents, edges, offices } from "../src/db/schema.ts";
import { allows, neighbors, resolveByName } from "../src/core/router.ts";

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

test("cross-office name collision does not leak neighbors or authorization", async () => {
  const [otherOffice] = await db.insert(offices).values({
    slug: "other",
    name: "Other Office",
    workspacePath: "/tmp/agent-office-other",
  }).returning();
  const otherOfficeId = otherOffice!.id;

  const [otherSober] = await db.insert(agents).values({
    officeId: otherOfficeId, name: "Sober", role: "SA Lead", model: "claude-sonnet-5",
  }).returning();
  const otherSoberId = otherSober!.id;

  const [otherPeer] = await db.insert(agents).values({
    officeId: otherOfficeId, name: "Peer", role: "BE", model: "claude-sonnet-5",
  }).returning();
  await db.insert(edges).values({
    officeId: otherOfficeId, fromAgentId: otherSoberId, toAgentId: otherPeer!.id,
  });

  // Porter (first office) must not gain a neighbor from the second office's same-named agent.
  // This assertion catches duplicate matches (if both Sobers were returned) but cannot distinguish
  // which row was joined, since neighbors() returns names, not ids.
  expect(await neighbors(db, porterId)).toEqual(["Sober"]);

  // allows() for Porter -> "Sober" must still resolve within Porter's own office.
  expect(await allows(db, porterId, "Sober")).toBe(true);

  const firstOfficeSober = await resolveByName(db, officeId, "Sober");
  const secondOfficeSober = await resolveByName(db, otherOfficeId, "Sober");
  expect(firstOfficeSober?.id).toBe(soberId);
  expect(secondOfficeSober?.id).toBe(otherSoberId);
  expect(firstOfficeSober?.id).not.toBe(secondOfficeSober?.id);

  // The second office's Sober has no edge to Porter, so it cannot reach across offices.
  expect(await allows(db, otherSoberId, "Porter")).toBe(false);
});
