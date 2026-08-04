import { beforeEach, expect, test } from "vitest";
import { db, resetDb } from "./helpers/db.ts";
import { offices } from "../src/db/schema.ts";

beforeEach(resetDb);

test("insert an office and read it back", async () => {
  await db.insert(offices).values({
    slug: "demo",
    name: "Demo Office",
    workspacePath: "/tmp/demo",
  });

  const rows = await db.select().from(offices);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.slug).toBe("demo");
  expect(rows[0]!.status).toBe("active");
});
