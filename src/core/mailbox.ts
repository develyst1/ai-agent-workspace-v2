import { eq, sql as raw } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import type { Message } from "../db/schema.ts";
import { messages } from "../db/schema.ts";

export type PushInput = {
  officeId: string;
  fromKind: "human" | "agent";
  fromAgentId?: string | null;
  toKind: "human" | "agent";
  toAgentId?: string | null;
  body: string;
  itemKey?: string | null;
  chainDepth?: number;
  state?: "pending" | "informational";
};

export async function push(database: Db, input: PushInput): Promise<Message> {
  const [row] = await database.insert(messages).values({
    officeId: input.officeId,
    fromKind: input.fromKind,
    fromAgentId: input.fromAgentId ?? null,
    toKind: input.toKind,
    toAgentId: input.toAgentId ?? null,
    body: input.body,
    itemKey: input.itemKey ?? null,
    chainDepth: input.chainDepth ?? 0,
    state: input.state ?? "pending",
  }).returning();
  return row!;
}

// `database.execute` คืน row ดิบที่ key เป็น snake_case — ต้องแปลงเอง ห้าม cast
type RawMessageRow = Record<string, unknown>;

function toMessage(r: RawMessageRow): Message {
  return {
    id: r.id as string,
    officeId: r.office_id as string,
    fromKind: r.from_kind as string,
    fromAgentId: (r.from_agent_id as string | null) ?? null,
    toKind: r.to_kind as string,
    toAgentId: (r.to_agent_id as string | null) ?? null,
    itemKey: (r.item_key as string | null) ?? null,
    body: r.body as string,
    chainDepth: Number(r.chain_depth),
    state: r.state as string,
    createdAt: r.created_at as Date,
    claimedAt: (r.claimed_at as Date | null) ?? null,
  };
}

export async function claimNext(database: Db, agentId: string): Promise<Message | null> {
  const rows = await database.execute(raw`
    UPDATE messages
       SET state = 'in_flight', claimed_at = now()
     WHERE id = (
       SELECT id FROM messages
        WHERE to_agent_id = ${agentId}
          AND state = 'pending'
        ORDER BY created_at ASC, id ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
     )
     RETURNING *
  `);
  const list = rows as unknown as RawMessageRow[];
  return list[0] ? toMessage(list[0]) : null;
}

export async function complete(database: Db, messageId: string): Promise<void> {
  await database.update(messages).set({ state: "done" }).where(eq(messages.id, messageId));
}
