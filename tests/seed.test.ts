import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { agents, edges } from "../src/db/schema.ts";

beforeEach(resetDb);

test("seeds one office with Porter and Sober linked both ways", async () => {
  const { officeId, porterId, soberId } = await seedDemoOffice(db);

  const seeded = await db.select().from(agents).where(eq(agents.officeId, officeId));
  expect(seeded.map((a) => a.name).sort()).toEqual(["Porter", "Sober"]);

  const links = await db.select().from(edges).where(eq(edges.officeId, officeId));
  const pairs = links.map((e) => `${e.fromAgentId}->${e.toAgentId}`).sort();
  expect(pairs).toEqual([`${porterId}->${soberId}`, `${soberId}->${porterId}`].sort());
});

test("is idempotent — running twice does not duplicate", async () => {
  await seedDemoOffice(db);
  await seedDemoOffice(db);
  const seeded = await db.select().from(agents);
  expect(seeded).toHaveLength(2);
});
