import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { agents, items } from "../db/schema.ts";
import { push } from "../core/mailbox.ts";
import { allows, neighbors, resolveByName } from "../core/router.ts";

export const MAX_CHAIN_DEPTH = 10;

export type ToolContext = {
  db: Db;
  officeId: string;
  agentId: string;
  agentName: string;
  chainDepth: number;
};

export type ToolResult = { text: string; isError: boolean };

async function assertCallerBelongsToOffice(ctx: ToolContext): Promise<ToolResult | null> {
  const rows = await ctx.db.select().from(agents).where(eq(agents.id, ctx.agentId));
  const agent = rows[0];
  if (!agent || agent.officeId !== ctx.officeId) {
    return {
      isError: true,
      text: `REJECTED: ตัวตนของผู้เรียกไม่ตรงกับออฟฟิศที่อ้าง — ไม่ดำเนินการ`,
    };
  }
  return null;
}

export async function handleHandoff(
  ctx: ToolContext,
  args: { to: string; body: string; itemKey?: string },
): Promise<ToolResult> {
  const identityError = await assertCallerBelongsToOffice(ctx);
  if (identityError) return identityError;

  if (ctx.chainDepth >= MAX_CHAIN_DEPTH) {
    return {
      isError: true,
      text: `REJECTED: โซ่งานลึกเกิน ${MAX_CHAIN_DEPTH} ระดับแล้ว หยุดส่งต่อและสรุปสถานะแทน`,
    };
  }

  const ok = await allows(ctx.db, ctx.agentId, args.to);
  if (!ok) {
    const canSendTo = await neighbors(ctx.db, ctx.agentId);
    return {
      isError: true,
      text: `REJECTED: ${ctx.agentName} ส่งตรงถึง "${args.to}" ไม่ได้ ` +
            `ส่งได้เฉพาะ: ${canSendTo.length ? canSendTo.join(", ") : "ไม่มีใคร"}`,
    };
  }

  const target = await resolveByName(ctx.db, ctx.officeId, args.to);
  if (!target) return { isError: true, text: `REJECTED: ไม่พบ agent ชื่อ "${args.to}"` };

  await push(ctx.db, {
    officeId: ctx.officeId,
    fromKind: "agent",
    fromAgentId: ctx.agentId,
    toKind: "agent",
    toAgentId: target.id,
    body: args.body,
    itemKey: args.itemKey ?? null,
    chainDepth: ctx.chainDepth + 1,
  });

  return { isError: false, text: `ส่งงานให้ ${args.to} เรียบร้อย` };
}

export async function handleSetStatus(
  ctx: ToolContext,
  args: { key: string; kind: string; title: string; status: string },
): Promise<ToolResult> {
  const identityError = await assertCallerBelongsToOffice(ctx);
  if (identityError) return identityError;

  const existing = await ctx.db.select().from(items)
    .where(and(eq(items.officeId, ctx.officeId), eq(items.key, args.key)));
  const isNew = !existing[0];

  await ctx.db.insert(items).values({
    officeId: ctx.officeId,
    key: args.key,
    kind: args.kind,
    title: args.title,
    status: args.status,
    ownerAgentId: ctx.agentId,
  }).onConflictDoUpdate({
    target: [items.officeId, items.key],
    set: { status: args.status, title: args.title, ownerAgentId: ctx.agentId, updatedAt: new Date() },
  });

  return isNew
    ? { isError: false, text: `สร้าง ${args.key} สถานะ ${args.status}` }
    : { isError: false, text: `${args.key} → ${args.status}` };
}
