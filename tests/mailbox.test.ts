import { beforeEach, expect, test } from "vitest";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { claimNext, complete, push } from "../src/core/mailbox.ts";

let officeId: string, porterId: string, soberId: string;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId, soberId } = await seedDemoOffice(db));
});

test("claimNext returns null when the inbox is empty", async () => {
  expect(await claimNext(db, porterId)).toBeNull();
});

test("push then claimNext returns the message and marks it in_flight", async () => {
  await push(db, {
    officeId, fromKind: "human", toKind: "agent", toAgentId: porterId,
    body: "ทำระบบ login",
  });

  const claimed = await claimNext(db, porterId);
  expect(claimed?.body).toBe("ทำระบบ login");
  expect(claimed?.state).toBe("in_flight");
});

test("a claimed message is not handed out twice", async () => {
  await push(db, {
    officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน",
  });

  expect(await claimNext(db, porterId)).not.toBeNull();
  expect(await claimNext(db, porterId)).toBeNull();
});

test("claims oldest first", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "หนึ่ง" });
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "สอง" });

  expect((await claimNext(db, porterId))?.body).toBe("หนึ่ง");
  expect((await claimNext(db, porterId))?.body).toBe("สอง");
});

test("does not claim another agent's message", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: soberId, body: "ของ Sober" });
  expect(await claimNext(db, porterId)).toBeNull();
});

test("informational messages are never claimed", async () => {
  await push(db, {
    officeId, fromKind: "agent", fromAgentId: soberId,
    toKind: "agent", toAgentId: porterId, body: "FYI", state: "informational",
  });
  expect(await claimNext(db, porterId)).toBeNull();
});

test("complete moves a claimed message to done", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน" });
  const claimed = (await claimNext(db, porterId))!;
  await complete(db, claimed.id);

  const again = await claimNext(db, porterId);
  expect(again).toBeNull();
});
