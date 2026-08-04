import type { Agent, Office } from "../db/schema.ts";

export const MAX_TURNS_PER_RUN = 30;

export function buildQueryOptions(
  agent: Agent, office: Office, officeTools: unknown,
): Record<string, unknown> {
  return {
    cwd: office.workspacePath,
    model: agent.model,
    effort: agent.effort,
    systemPrompt: `${office.rulesMd}\n\n---\n\n${agent.rulesMd}`,
    settingSources: [],
    permissionMode: "dontAsk",
    disallowedTools: agent.deniedTools,
    mcpServers: { office: officeTools },
    maxTurns: MAX_TURNS_PER_RUN,
    maxBudgetUsd: Number(agent.perTurnBudgetUsd),
    ...(agent.sessionId ? { resume: agent.sessionId } : {}),
  };
}
