import { expect, test } from "vitest";
import { extractCostUsd, extractSessionId, mapMessage } from "../src/runner/mapMessage.ts";

test("init system message yields a session id and a turn_started event", () => {
  const m = { type: "system", subtype: "init", session_id: "sess-abc" };
  expect(extractSessionId(m)).toBe("sess-abc");
  expect(mapMessage(m)).toEqual({ type: "turn_started", payload: { sessionId: "sess-abc" } });
});

test("assistant text becomes an agent_said event", () => {
  const m = {
    type: "assistant",
    message: { content: [{ type: "text", text: "กำลังอ่าน requirement" }] },
  };
  expect(mapMessage(m)).toEqual({
    type: "agent_said",
    payload: { text: "กำลังอ่าน requirement" },
  });
});

test("assistant tool_use becomes a tool_use event", () => {
  const m = {
    type: "assistant",
    message: { content: [{ type: "tool_use", name: "mcp__office__handoff", input: { to: "Sober" } }] },
  };
  expect(mapMessage(m)).toEqual({
    type: "tool_use",
    payload: { tool: "mcp__office__handoff", input: { to: "Sober" } },
  });
});

test("result message yields cost and a turn_ended event", () => {
  const m = { type: "result", subtype: "success", session_id: "sess-abc", total_cost_usd: 0.0123 };
  expect(extractCostUsd(m)).toBeCloseTo(0.0123);
  expect(extractSessionId(m)).toBe("sess-abc");
  expect(mapMessage(m)).toEqual({
    type: "turn_ended",
    payload: { subtype: "success", costUsd: 0.0123 },
  });
});

test("unknown message types are ignored", () => {
  expect(mapMessage({ type: "stream_event" })).toBeNull();
  expect(mapMessage({})).toBeNull();
  expect(extractSessionId({ type: "assistant" })).toBeNull();
  expect(extractCostUsd({ type: "assistant" })).toBeNull();
});
