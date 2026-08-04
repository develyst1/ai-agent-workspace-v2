import { query } from "@anthropic-ai/claude-agent-sdk";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import type { Agent, Message, Office } from "../db/schema.ts";
import { agents } from "../db/schema.ts";
import { buildBrief } from "../core/brief.ts";
import { recordEvent } from "../core/events.ts";
import { createOfficeTools } from "../tools/officeTools.ts";
import { buildQueryOptions } from "./options.ts";
import { extractCostUsd, extractSessionId, mapMessage } from "./mapMessage.ts";

export type TurnResult = { costUsd: number; sessionId: string | null };

export async function runTurn(
  database: Db, agent: Agent, office: Office, incoming: Message,
): Promise<TurnResult> {
  const brief = await buildBrief(database, agent, office, incoming);

  const tools = createOfficeTools({
    db: database,
    officeId: office.id,
    agentId: agent.id,
    agentName: agent.name,
    chainDepth: incoming.chainDepth,
  });

  const options = buildQueryOptions(agent, office, tools);
  const requestedSession = agent.sessionId;

  let costUsd = 0;
  let sessionId: string | null = null;

  try {
    for await (const message of query({ prompt: brief, options } as never)) {
      const found = extractSessionId(message);
      if (found) sessionId = found;

      const cost = extractCostUsd(message);
      if (cost !== null) costUsd = cost;

      const event = mapMessage(message);
      if (event) await recordEvent(database, office.id, agent.id, event);
    }
  } catch (error) {
    await recordEvent(database, office.id, agent.id, {
      type: "turn_stream_failed",
      payload: { message: String(error), costUsd, sessionId },
    });
    throw error;
  } finally {
    if (requestedSession && sessionId && sessionId !== requestedSession) {
      await recordEvent(database, office.id, agent.id, {
        type: "SESSION_LOST",
        payload: { requested: requestedSession, got: sessionId, cwd: office.workspacePath },
      });
    }

    if (sessionId) {
      await database.update(agents).set({ sessionId }).where(eq(agents.id, agent.id));
    }
  }

  return { costUsd, sessionId };
}
