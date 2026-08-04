import type { Db } from "../db/client.ts";
import type { OfficeEvent } from "./types.ts";
import { events } from "../db/schema.ts";

export async function recordEvent(
  database: Db, officeId: string, agentId: string | null, event: OfficeEvent,
): Promise<void> {
  await database.insert(events).values({
    officeId,
    agentId,
    type: event.type,
    payload: event.payload,
  });
}
