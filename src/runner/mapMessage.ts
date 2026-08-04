import type { OfficeEvent } from "../core/types.ts";

type Bag = Record<string, unknown>;

function asBag(m: unknown): Bag | null {
  return typeof m === "object" && m !== null ? (m as Bag) : null;
}

export function extractSessionId(m: unknown): string | null {
  const bag = asBag(m);
  if (!bag) return null;
  const isInit = bag.type === "system" && bag.subtype === "init";
  const isResult = bag.type === "result";
  if (!isInit && !isResult) return null;
  return typeof bag.session_id === "string" ? bag.session_id : null;
}

export function extractCostUsd(m: unknown): number | null {
  const bag = asBag(m);
  if (!bag || bag.type !== "result") return null;
  return typeof bag.total_cost_usd === "number" ? bag.total_cost_usd : null;
}

export function mapMessage(m: unknown): OfficeEvent | null {
  const bag = asBag(m);
  if (!bag) return null;

  if (bag.type === "system" && bag.subtype === "init") {
    return { type: "turn_started", payload: { sessionId: bag.session_id as string } };
  }

  if (bag.type === "result") {
    return {
      type: "turn_ended",
      payload: {
        subtype: bag.subtype as string,
        costUsd: typeof bag.total_cost_usd === "number" ? bag.total_cost_usd : null,
      },
    };
  }

  if (bag.type === "assistant") {
    const inner = asBag(bag.message);
    const blocks = Array.isArray(inner?.content) ? (inner.content as Bag[]) : [];

    for (const block of blocks) {
      if (block.type === "tool_use") {
        return {
          type: "tool_use",
          payload: { tool: block.name as string, input: block.input as Bag },
        };
      }
    }
    for (const block of blocks) {
      if (block.type === "text" && typeof block.text === "string" && block.text.trim() !== "") {
        return { type: "agent_said", payload: { text: block.text } };
      }
    }
  }

  return null;
}
