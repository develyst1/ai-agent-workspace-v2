import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { ToolContext, ToolResult } from "./handlers.ts";
import { handleHandoff, handleSetStatus } from "./handlers.ts";

function render(result: ToolResult) {
  return {
    content: [{ type: "text" as const, text: result.text }],
    isError: result.isError,
  };
}

export function createOfficeTools(ctx: ToolContext) {
  return createSdkMcpServer({
    name: "office",
    version: "0.1.0",
    tools: [
      tool(
        "handoff",
        "ส่งงานต่อให้เพื่อนร่วมทีมแล้วจบ turn ของคุณ",
        {
          to: z.string().describe("ชื่อเพื่อนร่วมทีมที่จะส่งงานให้"),
          body: z.string().describe("สรุปสิ่งที่ส่งต่อและสิ่งที่อยากให้เขาทำ"),
          itemKey: z.string().optional().describe("รหัสงาน เช่น REQ-001"),
        },
        async (args) => render(await handleHandoff(ctx, args)),
      ),
      tool(
        "set_status",
        "สร้างรายการงานใหม่หรือเปลี่ยนสถานะรายการเดิม",
        {
          key: z.string().describe("รหัสงาน เช่น REQ-001"),
          kind: z.string().describe("ประเภท: REQ, SPEC หรือ TASK"),
          title: z.string().describe("ชื่องานสั้นๆ"),
          status: z.string().describe("สถานะ เช่น READY_FOR_SA, IN_SPEC"),
        },
        async (args) => render(await handleSetStatus(ctx, args)),
      ),
    ],
  });
}
