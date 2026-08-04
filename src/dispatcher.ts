import { eq } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import type { Agent, Message, Office } from "./db/schema.ts";
import { agents, offices } from "./db/schema.ts";
import { claimNext, complete } from "./core/mailbox.ts";
import { recordEvent } from "./core/events.ts";
import { runTurn } from "./runner/agentRunner.ts";
import type { TurnResult } from "./runner/agentRunner.ts";

export type RunTurnFn = (
  database: Db, agent: Agent, office: Office, incoming: Message,
) => Promise<TurnResult>;

export const DEFAULT_MAX_TURNS = 20;

export async function runOffice(
  database: Db,
  officeSlug: string,
  opts: { runTurnFn?: RunTurnFn; maxTurns?: number } = {},
): Promise<number> {
  const runner = opts.runTurnFn ?? runTurn;
  const maxTurns = opts.maxTurns ?? DEFAULT_MAX_TURNS;

  const [office] = await database.select().from(offices).where(eq(offices.slug, officeSlug));
  if (!office) throw new Error(`ไม่พบ office slug "${officeSlug}"`);

  const staff = await database.select().from(agents).where(eq(agents.officeId, office.id)).orderBy(agents.name);

  let turns = 0;
  while (turns < maxTurns) {
    let didWork = false;

    for (const agent of staff) {
      if (turns >= maxTurns) break;

      const incoming = await claimNext(database, agent.id);
      if (!incoming) continue;

      didWork = true;
      turns += 1;
      console.log(`[turn ${turns}] ${agent.name} ← ${incoming.body.slice(0, 60)}`);

      try {
        const result = await runner(database, agent, office, incoming);
        console.log(`[turn ${turns}] ${agent.name} จบ (${result.costUsd.toFixed(4)} USD)`);
      } catch (error) {
        try {
          await recordEvent(database, office.id, agent.id, {
            type: "turn_failed",
            payload: { message: String(error) },
          });
        } catch {
          // logging must never be what breaks the loop
        }
        console.error(`[turn ${turns}] ${agent.name} พัง:`, error);
      } finally {
        await complete(database, incoming.id);
      }
    }

    if (!didWork) break;
  }

  console.log(`เสร็จสิ้น — รันไปทั้งหมด ${turns} turn`);
  return turns;
}
