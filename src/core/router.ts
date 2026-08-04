import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import type { Agent } from "../db/schema.ts";
import { agents, edges } from "../db/schema.ts";

export async function resolveByName(
  database: Db, officeId: string, name: string,
): Promise<Agent | null> {
  const rows = await database.select().from(agents)
    .where(and(eq(agents.officeId, officeId), eq(agents.name, name)));
  return rows[0] ?? null;
}

export async function neighbors(database: Db, fromAgentId: string): Promise<string[]> {
  const rows = await database
    .select({ name: agents.name })
    .from(edges)
    .innerJoin(agents, eq(agents.id, edges.toAgentId))
    .where(eq(edges.fromAgentId, fromAgentId));
  return rows.map((r) => r.name).sort();
}

export async function allows(
  database: Db, fromAgentId: string, toAgentName: string,
): Promise<boolean> {
  const names = await neighbors(database, fromAgentId);
  return names.includes(toAgentName);
}
