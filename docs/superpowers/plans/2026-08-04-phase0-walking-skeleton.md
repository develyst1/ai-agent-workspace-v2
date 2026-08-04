# Phase 0 — Headless Walking Skeleton Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** สั่ง requirement 1 ครั้งจาก CLI แล้ว Porter สร้าง REQ → `handoff` ให้ Sober → Sober รับงานต่อและปิด turn ของตัวเอง **โดยมนุษย์ไม่แตะอะไรระหว่างทาง**

**Architecture:** orchestrator เป็น Node process เดียว วนอ่าน mailbox ใน Postgres แล้วปลุก agent ทีละ turn ด้วย `query()` ของ Claude Agent SDK — agent ไม่เรียกกันเอง แค่หย่อนข้อความลง mailbox ผ่าน in-process MCP tool แล้ว dispatcher เป็นคนปลุกปลายทาง ทุก transition เขียนลงตาราง `events`

**Tech Stack:** Node 26 · TypeScript · `@anthropic-ai/claude-agent-sdk` · Drizzle ORM + postgres-js · Zod · Vitest

## Global Constraints

- **Runtime คือ Node ไม่ใช่ Bun** — Agent SDK spawn ตัว Claude Code CLI เป็น subprocess และ Node คือ runtime ที่ vendor รองรับ ห้ามเปลี่ยนไป `bun run` ในแพ็กเกจนี้
- **Package manager คือ `npm`** (เครื่องเป้าหมายไม่มี pnpm)
- **ห้ามเขียน credential ลงไฟล์ใดๆ ที่ commit ได้ — เด็ดขาด** ทุกคำสั่งที่ต้องต่อ DB ให้ใช้ตัวแปรที่ source มาจาก `.env` (`$DATABASE_URL`, `$TEST_DATABASE_URL`, `$ADMIN_DATABASE_URL`) ห้ามพิมพ์ host/user/password ลงในคำสั่ง ในโค้ด หรือในเอกสาร
- **DB**: เซิร์ฟเวอร์ที่ `.env` ชี้ไปมี DB ของลูกค้าอีก 10 ตัวอยู่ด้วย **ห้ามรัน DDL/DML ใดๆ นอก database `agent_office` และ `agent_office_test`**
- ก่อนรันคำสั่งที่ใช้ `$DATABASE_URL` ให้ source ก่อนเสมอ: `set -a; . ./.env; set +a`
- **`.env` ต้องอยู่ใน `.gitignore` เสมอ** — commit ได้เฉพาะ `.env.example` ที่เป็น placeholder ห้ามมีรหัสผ่านจริงใน commit ใดๆ
- `cwd` ที่ส่งเข้า `query()` ต้องเป็น absolute path เดิมทุก turn ของ agent คนนั้น — Agent SDK เก็บ session ที่ `~/.claude/projects/<encoded-cwd>/<session-id>.jsonl` ถ้า `cwd` เพี้ยน `resume` จะ**เงียบๆ เปิด session ใหม่** ไม่ error
- ทุกไฟล์ TypeScript ใช้ `import type` สำหรับ type-only import
- ทุก task จบด้วย commit

---

## File Structure

| ไฟล์ | หน้าที่ |
|---|---|
| `package.json`, `tsconfig.json`, `vitest.config.ts`, `drizzle.config.ts` | scaffold |
| `.env.example`, `.gitignore` | config (ไม่มีความลับ) |
| `src/db/schema.ts` | 6 ตาราง |
| `src/db/client.ts` | drizzle connection |
| `src/core/types.ts` | union type ที่ใช้ร่วมกัน |
| `src/core/events.ts` | `recordEvent()` |
| `src/core/mailbox.ts` | `push` / `claimNext` / `complete` |
| `src/core/router.ts` | `allows` / `neighbors` |
| `src/core/brief.ts` | `buildBrief` |
| `src/tools/handlers.ts` | logic ของ `handoff` / `set_status` (pure, เทสต์ได้) |
| `src/tools/officeTools.ts` | ห่อ handlers เป็น SDK MCP server (บาง) |
| `src/runner/mapMessage.ts` | `SDKMessage` → `OfficeEvent` |
| `src/runner/options.ts` | `buildQueryOptions` |
| `src/runner/agentRunner.ts` | `runTurn` |
| `src/dispatcher.ts` | ลูปหลัก |
| `src/seed.ts` | office + Porter + Sober + edges |
| `src/cli/send.ts`, `src/cli/run.ts` | entry point |
| `tests/helpers/db.ts` | truncate ระหว่างเทสต์ |
| `tests/*.test.ts` | เทสต์ต่อโมดูล |

---

## Task 1: Scaffold, database, schema

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `drizzle.config.ts`, `.gitignore`, `.env.example`, `src/db/schema.ts`, `src/db/client.ts`, `tests/helpers/db.ts`, `tests/schema.test.ts`

**Interfaces:**
- Consumes: —
- Produces: `db` (drizzle instance), ตาราง `offices` `agents` `edges` `messages` `items` `events` พร้อม type `Office` `Agent` `Message` `Item`

- [ ] **Step 1: สร้าง `.gitignore` และ `.env` ก่อนอย่างอื่นทั้งหมด**

`.gitignore` (สร้างไฟล์นี้ก่อน — ป้องกันไม่ให้ `.env` หลุดเข้า git):
```
node_modules/
.env
dist/
```

จากนั้นสร้าง `.env` **ด้วยมือ** ตามโครงนี้ — ค่าจริงอยู่ในบันทึกของเจ้าของโปรเจค **ไม่อยู่ในเอกสารนี้ และห้ามเขียนค่าจริงกลับลงเอกสารใดๆ**:
```
DATABASE_URL=postgresql://<user>:<password>@<host>:5432/agent_office
TEST_DATABASE_URL=postgresql://<user>:<password>@<host>:5432/agent_office_test
ADMIN_DATABASE_URL=postgresql://<user>:<password>@<host>:5432/postgres
OFFICE_WORKSPACE_ROOT=/c/Users/Admin/develyst/ai-agent-work/workspaces
```

แล้วตรวจทันที:
```bash
git check-ignore .env
```
Expected: พิมพ์ `.env` — **ถ้าไม่พิมพ์อะไรเลย หยุดทันที** ห้ามทำ step ต่อไป

- [ ] **Step 2: สร้าง database ทั้งสองตัวบนเซิร์ฟเวอร์**

```bash
set -a; . ./.env; set +a
psql "$ADMIN_DATABASE_URL" \
  -c "CREATE DATABASE agent_office;" \
  -c "CREATE DATABASE agent_office_test;"
```
Expected: `CREATE DATABASE` สองบรรทัด

- [ ] **Step 3: init แพ็กเกจและติดตั้ง dependency**

```bash
cd /c/Users/Admin/develyst/ai-agent-work/ai-agent-workspace-v2
npm init -y
npm pkg set name="agent-office" type="module" private=true
npm i @anthropic-ai/claude-agent-sdk drizzle-orm postgres zod
npm i -D typescript tsx vitest drizzle-kit @types/node
```
Expected: `node_modules/` ถูกสร้าง ไม่มี ERR

- [ ] **Step 4: เขียนไฟล์ config ที่เหลือ**

`.env.example` (placeholder เท่านั้น — ไฟล์นี้ commit ได้):
```
DATABASE_URL=postgresql://<user>:<password>@<host>:5432/agent_office
TEST_DATABASE_URL=postgresql://<user>:<password>@<host>:5432/agent_office_test
ADMIN_DATABASE_URL=postgresql://<user>:<password>@<host>:5432/postgres
OFFICE_WORKSPACE_ROOT=/c/Users/Admin/develyst/ai-agent-work/workspaces
```

`tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "verbatimModuleSyntax": true,
    "allowImportingTsExtensions": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["src", "tests"]
}
```

`vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 20000,
  },
});
```

`drizzle.config.ts`:
```ts
import type { Config } from "drizzle-kit";

export default {
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL! },
} satisfies Config;
```

- [ ] **Step 5: เขียน `src/db/schema.ts`**

```ts
import {
  pgTable, uuid, text, integer, numeric, timestamp, jsonb, index, uniqueIndex,
} from "drizzle-orm/pg-core";

export const offices = pgTable("offices", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  workspacePath: text("workspace_path").notNull(),
  status: text("status").notNull().default("active"),
  rulesMd: text("rules_md").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  officeId: uuid("office_id").notNull().references(() => offices.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  role: text("role").notNull(),
  model: text("model").notNull(),
  effort: text("effort").notNull().default("high"),
  perTurnBudgetUsd: numeric("per_turn_budget_usd").notNull().default("1.00"),
  rulesMd: text("rules_md").notNull().default(""),
  deniedTools: jsonb("denied_tools").$type<string[]>().notNull().default([]),
  sessionId: text("session_id"),
  status: text("status").notNull().default("idle"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("agents_office_name_uq").on(t.officeId, t.name)]);

export const edges = pgTable("edges", {
  id: uuid("id").primaryKey().defaultRandom(),
  officeId: uuid("office_id").notNull().references(() => offices.id, { onDelete: "cascade" }),
  fromAgentId: uuid("from_agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  toAgentId: uuid("to_agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
}, (t) => [uniqueIndex("edges_uq").on(t.fromAgentId, t.toAgentId)]);

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  officeId: uuid("office_id").notNull().references(() => offices.id, { onDelete: "cascade" }),
  fromKind: text("from_kind").notNull(),
  fromAgentId: uuid("from_agent_id").references(() => agents.id, { onDelete: "cascade" }),
  toKind: text("to_kind").notNull(),
  toAgentId: uuid("to_agent_id").references(() => agents.id, { onDelete: "cascade" }),
  itemKey: text("item_key"),
  body: text("body").notNull(),
  chainDepth: integer("chain_depth").notNull().default(0),
  state: text("state").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
}, (t) => [index("messages_inbox_idx").on(t.toAgentId, t.state, t.createdAt)]);

export const items = pgTable("items", {
  id: uuid("id").primaryKey().defaultRandom(),
  officeId: uuid("office_id").notNull().references(() => offices.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  status: text("status").notNull(),
  ownerAgentId: uuid("owner_agent_id").references(() => agents.id, { onDelete: "set null" }),
  filePath: text("file_path"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("items_office_key_uq").on(t.officeId, t.key)]);

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  officeId: uuid("office_id").notNull().references(() => offices.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
  type: text("type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("events_office_idx").on(t.officeId, t.createdAt)]);

export type Office = typeof offices.$inferSelect;
export type Agent = typeof agents.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Item = typeof items.$inferSelect;
```

- [ ] **Step 6: เขียน `src/db/client.ts`**

```ts
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";

const url = process.env.TEST_DATABASE_URL && process.env.NODE_ENV === "test"
  ? process.env.TEST_DATABASE_URL
  : process.env.DATABASE_URL;

if (!url) throw new Error("DATABASE_URL is not set");

export const sql = postgres(url, { max: 5 });
export const db = drizzle(sql, { schema });
export type Db = typeof db;
```

- [ ] **Step 7: เพิ่ม script ลง package.json**

```bash
npm pkg set scripts.typecheck="tsc --noEmit"
npm pkg set scripts.test="vitest run"
npm pkg set scripts.db:push="tsx --env-file=.env node_modules/drizzle-kit/bin.cjs push"
npm pkg set scripts.seed="tsx --env-file=.env src/seed.ts"
npm pkg set scripts.office:send="tsx --env-file=.env src/cli/send.ts"
npm pkg set scripts.office:run="tsx --env-file=.env src/cli/run.ts"
```

`npm test` ไม่โหลด `.env` ให้เอง — ทุก task ในแผนนี้จึงรันเทสต์ด้วยรูปแบบเดียวกันคือ
`set -a; . ./.env; set +a; npx vitest run <path>`

- [ ] **Step 8: push schema เข้า database ทั้งสองตัว**

```bash
set -a; . ./.env; set +a
npx tsx node_modules/drizzle-kit/bin.cjs push --force
DATABASE_URL="$TEST_DATABASE_URL" npx tsx node_modules/drizzle-kit/bin.cjs push --force
```
Expected: `[✓] Changes applied` ทั้งสองครั้ง

- [ ] **Step 9: เขียน test helper `tests/helpers/db.ts`**

```ts
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../../src/db/schema.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL is not set — ดู .env.example");

export const sql = postgres(url, { max: 3 });
export const db = drizzle(sql, { schema });

export async function resetDb(): Promise<void> {
  await sql`TRUNCATE events, messages, items, edges, agents, offices RESTART IDENTITY CASCADE`;
}
```

- [ ] **Step 10: เขียน failing test `tests/schema.test.ts`**

```ts
import { beforeEach, expect, test } from "vitest";
import { db, resetDb } from "./helpers/db.ts";
import { offices } from "../src/db/schema.ts";

beforeEach(resetDb);

test("insert an office and read it back", async () => {
  await db.insert(offices).values({
    slug: "demo",
    name: "Demo Office",
    workspacePath: "/tmp/demo",
  });

  const rows = await db.select().from(offices);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.slug).toBe("demo");
  expect(rows[0]!.status).toBe("active");
});
```

- [ ] **Step 11: รันเทสต์**

```bash
set -a; . ./.env; set +a; npx vitest run tests/schema.test.ts
```
Expected: `1 passed`

- [ ] **Step 12: typecheck และ commit**

```bash
npm run typecheck
git add -A
git commit -m "feat: scaffold orchestrator with drizzle schema for 6 tables"
```
Expected: typecheck ไม่มี error; commit สำเร็จ; `git show --stat HEAD` ต้อง **ไม่มี** `.env`

---

## Task 2: Seed — 1 office, Porter, Sober, edges

**Files:**
- Create: `src/seed.ts`, `tests/seed.test.ts`

**Interfaces:**
- Consumes: `db`, ตารางจาก Task 1
- Produces: `seedDemoOffice(db): Promise<{ officeId: string; porterId: string; soberId: string }>`

- [ ] **Step 1: เขียน failing test `tests/seed.test.ts`**

```ts
import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { agents, edges } from "../src/db/schema.ts";

beforeEach(resetDb);

test("seeds one office with Porter and Sober linked both ways", async () => {
  const { officeId, porterId, soberId } = await seedDemoOffice(db);

  const seeded = await db.select().from(agents).where(eq(agents.officeId, officeId));
  expect(seeded.map((a) => a.name).sort()).toEqual(["Porter", "Sober"]);

  const links = await db.select().from(edges).where(eq(edges.officeId, officeId));
  const pairs = links.map((e) => `${e.fromAgentId}->${e.toAgentId}`).sort();
  expect(pairs).toEqual([`${porterId}->${soberId}`, `${soberId}->${porterId}`].sort());
});

test("is idempotent — running twice does not duplicate", async () => {
  await seedDemoOffice(db);
  await seedDemoOffice(db);
  const seeded = await db.select().from(agents);
  expect(seeded).toHaveLength(2);
});
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าพัง**

```bash
set -a; . ./.env; set +a; npx vitest run tests/seed.test.ts
```
Expected: FAIL — `Cannot find module '../src/seed.ts'`

- [ ] **Step 3: เขียน `src/seed.ts`**

```ts
import { eq } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { agents, edges, offices } from "./db/schema.ts";

const OFFICE_RULES = `# กฏออฟฟิศ

คุณเป็นสมาชิกทีมพัฒนาซอฟต์แวร์ที่ทำงานร่วมกันผ่านการส่งงานต่อ (handoff)

- คุณคุยกับเพื่อนร่วมทีมได้เฉพาะผ่าน tool \`handoff\` เท่านั้น ห้ามสมมติว่าอีกฝ่ายเห็นสิ่งที่คุณคิด
- ทุก turn คุณจะได้รับสรุปสถานการณ์สดจากระบบ — เชื่อสรุปนั้น ไม่ใช่ความจำจากบทสนทนาเก่า
- เมื่อทำงานส่วนของตัวเองเสร็จ ให้เรียก \`handoff\` ส่งต่อ แล้วจบ turn
- ถ้าไม่มีอะไรต้องทำ ให้ตอบสั้นๆ ว่าไม่มีงานค้าง แล้วจบ turn ห้ามหางานทำเอง
`;

const PORTER_RULES = `คุณคือ **Porter** ตำแหน่ง Project Manager

หน้าที่: รับความต้องการจากมนุษย์ แปลงเป็น requirement ที่ทดสอบได้ แล้วส่งให้ Sober

เมื่อได้รับความต้องการใหม่:
1. เรียก \`set_status\` สร้างรายการใหม่ kind = "REQ" status = "READY_FOR_SA" ตั้ง key เป็น REQ-001, REQ-002 ไล่ไป
2. เรียก \`handoff\` ส่งให้ Sober พร้อมสรุปสั้นๆ ว่าต้องการอะไรและ "เสร็จ" หน้าตาเป็นยังไง
3. จบ turn

ห้ามออกแบบทางเทคนิค นั่นเป็นงานของ Sober
`;

const SOBER_RULES = `คุณคือ **Sober** ตำแหน่ง SA Lead

หน้าที่: รับ REQ จาก Porter แปลงเป็นแนวทางเทคนิค

เมื่อได้รับ REQ:
1. อ่านสิ่งที่ Porter ส่งมา
2. เรียก \`set_status\` เปลี่ยน REQ นั้นเป็น status = "IN_SPEC"
3. เขียนสรุปแนวทางเทคนิคสั้นๆ 3-5 บรรทัดในคำตอบของคุณ
4. จบ turn (เฟสนี้ยังไม่ต้องสร้าง SPEC/TASK)

ห้ามคุยกับมนุษย์โดยตรง
`;

export async function seedDemoOffice(
  database: Db,
): Promise<{ officeId: string; porterId: string; soberId: string }> {
  const existing = await database.select().from(offices).where(eq(offices.slug, "demo"));
  if (existing[0]) {
    const staff = await database.select().from(agents).where(eq(agents.officeId, existing[0].id));
    const porter = staff.find((a) => a.name === "Porter")!;
    const sober = staff.find((a) => a.name === "Sober")!;
    return { officeId: existing[0].id, porterId: porter.id, soberId: sober.id };
  }

  const [office] = await database.insert(offices).values({
    slug: "demo",
    name: "Demo Office",
    workspacePath: process.env.OFFICE_WORKSPACE_ROOT
      ? `${process.env.OFFICE_WORKSPACE_ROOT}/demo`
      : "/tmp/agent-office-demo",
    rulesMd: OFFICE_RULES,
  }).returning();

  const inserted = await database.insert(agents).values([
    {
      officeId: office!.id, name: "Porter", role: "PM",
      model: "claude-sonnet-5", effort: "medium", rulesMd: PORTER_RULES,
      deniedTools: ["Bash(psql *)", "Bash(mysql *)", "Bash(cat *.env*)"],
    },
    {
      officeId: office!.id, name: "Sober", role: "SA Lead",
      model: "claude-opus-5", effort: "high", rulesMd: SOBER_RULES,
      deniedTools: ["Bash(psql *)", "Bash(mysql *)", "Bash(cat *.env*)"],
    },
  ]).returning();

  const porter = inserted.find((a) => a.name === "Porter")!;
  const sober = inserted.find((a) => a.name === "Sober")!;

  await database.insert(edges).values([
    { officeId: office!.id, fromAgentId: porter.id, toAgentId: sober.id },
    { officeId: office!.id, fromAgentId: sober.id, toAgentId: porter.id },
  ]);

  return { officeId: office!.id, porterId: porter.id, soberId: sober.id };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { db } = await import("./db/client.ts");
  const result = await seedDemoOffice(db);
  console.log("seeded:", result);
  process.exit(0);
}
```

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

```bash
set -a; . ./.env; set +a; npx vitest run tests/seed.test.ts
```
Expected: `2 passed`

- [ ] **Step 5: สร้าง workspace directory และ seed ของจริง**

```bash
mkdir -p /c/Users/Admin/develyst/ai-agent-work/workspaces/demo
cd /c/Users/Admin/develyst/ai-agent-work/workspaces/demo && git init -q && cd -
npm run seed
```
Expected: `seeded: { officeId: '...', porterId: '...', soberId: '...' }`

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: seed demo office with Porter and Sober"
```

---

## Task 3: Mailbox

**Files:**
- Create: `src/core/mailbox.ts`, `tests/mailbox.test.ts`

**Interfaces:**
- Consumes: `db`, `messages`
- Produces:
  - `push(database, input: PushInput): Promise<Message>` โดย `PushInput = { officeId, fromKind: "human"|"agent", fromAgentId?: string|null, toKind: "human"|"agent", toAgentId?: string|null, body: string, itemKey?: string|null, chainDepth?: number }`
  - `claimNext(database, agentId: string): Promise<Message | null>` — atomic, ใช้ `FOR UPDATE SKIP LOCKED`
  - `complete(database, messageId: string): Promise<void>`

- [ ] **Step 1: เขียน failing test `tests/mailbox.test.ts`**

```ts
import { beforeEach, expect, test } from "vitest";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { claimNext, complete, push } from "../src/core/mailbox.ts";

let officeId: string, porterId: string, soberId: string;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId, soberId } = await seedDemoOffice(db));
});

test("claimNext returns null when the inbox is empty", async () => {
  expect(await claimNext(db, porterId)).toBeNull();
});

test("push then claimNext returns the message and marks it in_flight", async () => {
  await push(db, {
    officeId, fromKind: "human", toKind: "agent", toAgentId: porterId,
    body: "ทำระบบ login",
  });

  const claimed = await claimNext(db, porterId);
  expect(claimed?.body).toBe("ทำระบบ login");
  expect(claimed?.state).toBe("in_flight");
});

test("a claimed message is not handed out twice", async () => {
  await push(db, {
    officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน",
  });

  expect(await claimNext(db, porterId)).not.toBeNull();
  expect(await claimNext(db, porterId)).toBeNull();
});

test("claims oldest first", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "หนึ่ง" });
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "สอง" });

  expect((await claimNext(db, porterId))?.body).toBe("หนึ่ง");
  expect((await claimNext(db, porterId))?.body).toBe("สอง");
});

test("does not claim another agent's message", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: soberId, body: "ของ Sober" });
  expect(await claimNext(db, porterId)).toBeNull();
});

test("informational messages are never claimed", async () => {
  await push(db, {
    officeId, fromKind: "agent", fromAgentId: soberId,
    toKind: "agent", toAgentId: porterId, body: "FYI", state: "informational",
  });
  expect(await claimNext(db, porterId)).toBeNull();
});

test("complete moves a claimed message to done", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน" });
  const claimed = (await claimNext(db, porterId))!;
  await complete(db, claimed.id);

  const again = await claimNext(db, porterId);
  expect(again).toBeNull();
});
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าพัง**

```bash
set -a; . ./.env; set +a; npx vitest run tests/mailbox.test.ts
```
Expected: FAIL — `Cannot find module '../src/core/mailbox.ts'`

- [ ] **Step 3: เขียน `src/core/mailbox.ts`**

```ts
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
        ORDER BY created_at ASC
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
```

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

```bash
set -a; . ./.env; set +a; npx vitest run tests/mailbox.test.ts
```
Expected: `7 passed`

- [ ] **Step 5: typecheck และ commit**

```bash
npm run typecheck
git add -A
git commit -m "feat: add mailbox with atomic claim"
```

---

## Task 4: Router

**Files:**
- Create: `src/core/router.ts`, `tests/router.test.ts`

**Interfaces:**
- Consumes: `db`, `edges`, `agents`
- Produces:
  - `allows(database, fromAgentId: string, toAgentName: string): Promise<boolean>`
  - `neighbors(database, fromAgentId: string): Promise<string[]>` — คืนชื่อ agent
  - `resolveByName(database, officeId: string, name: string): Promise<Agent | null>`

- [ ] **Step 1: เขียน failing test `tests/router.test.ts`**

```ts
import { beforeEach, expect, test } from "vitest";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { agents, edges } from "../src/db/schema.ts";
import { allows, neighbors, resolveByName } from "../src/core/router.ts";
import { eq } from "drizzle-orm";

let officeId: string, porterId: string, soberId: string;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId, soberId } = await seedDemoOffice(db));
});

test("allows a handoff along an existing edge", async () => {
  expect(await allows(db, porterId, "Sober")).toBe(true);
  expect(await allows(db, soberId, "Porter")).toBe(true);
});

test("rejects a handoff to an agent with no edge", async () => {
  const [jason] = await db.insert(agents).values({
    officeId, name: "Jason", role: "BE", model: "claude-sonnet-5",
  }).returning();
  await db.insert(edges).values({ officeId, fromAgentId: soberId, toAgentId: jason!.id });

  expect(await allows(db, porterId, "Jason")).toBe(false);
  expect(await allows(db, soberId, "Jason")).toBe(true);
});

test("rejects an unknown agent name", async () => {
  expect(await allows(db, porterId, "Somchai")).toBe(false);
});

test("neighbors lists reachable agent names", async () => {
  expect(await neighbors(db, porterId)).toEqual(["Sober"]);
});

test("resolveByName finds an agent in the office", async () => {
  const found = await resolveByName(db, officeId, "Sober");
  expect(found?.id).toBe(soberId);
  expect(await resolveByName(db, officeId, "Nobody")).toBeNull();
});
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าพัง**

```bash
set -a; . ./.env; set +a; npx vitest run tests/router.test.ts
```
Expected: FAIL — `Cannot find module '../src/core/router.ts'`

- [ ] **Step 3: เขียน `src/core/router.ts`**

```ts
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
```

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

```bash
set -a; . ./.env; set +a; npx vitest run tests/router.test.ts
```
Expected: `5 passed`

- [ ] **Step 5: Commit**

```bash
npm run typecheck
git add -A
git commit -m "feat: add router that enforces the handoff graph"
```

---

## Task 5: BriefBuilder

**Files:**
- Create: `src/core/brief.ts`, `tests/brief.test.ts`

**Interfaces:**
- Consumes: `db`, `router.neighbors`, `items`, `messages`
- Produces: `buildBrief(database, agent: Agent, office: Office, incoming: Message): Promise<string>`

- [ ] **Step 1: เขียน failing test `tests/brief.test.ts`**

```ts
import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { agents, items, offices } from "../src/db/schema.ts";
import { push } from "../src/core/mailbox.ts";
import { buildBrief } from "../src/core/brief.ts";

let officeId: string, porterId: string, soberId: string;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId, soberId } = await seedDemoOffice(db));
});

async function ctx(agentId: string) {
  const [office] = await db.select().from(offices).where(eq(offices.id, officeId));
  const [agent] = await db.select().from(agents).where(eq(agents.id, agentId));
  return { office: office!, agent: agent! };
}

test("brief names the agent, its role and the incoming message", async () => {
  const msg = await push(db, {
    officeId, fromKind: "human", toKind: "agent", toAgentId: porterId,
    body: "อยากได้ระบบ login",
  });
  const { office, agent } = await ctx(porterId);

  const brief = await buildBrief(db, agent, office, msg);

  expect(brief).toContain("Porter");
  expect(brief).toContain("PM");
  expect(brief).toContain("อยากได้ระบบ login");
  expect(brief).toContain("มนุษย์");
});

test("brief lists open items owned by the agent", async () => {
  await db.insert(items).values({
    officeId, key: "REQ-001", kind: "REQ", title: "ระบบ login",
    status: "READY_FOR_SA", ownerAgentId: porterId,
  });
  const msg = await push(db, {
    officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "ต่อ",
  });
  const { office, agent } = await ctx(porterId);

  const brief = await buildBrief(db, agent, office, msg);

  expect(brief).toContain("REQ-001");
  expect(brief).toContain("READY_FOR_SA");
});

test("brief tells the agent exactly who it may hand off to", async () => {
  const msg = await push(db, {
    officeId, fromKind: "agent", fromAgentId: porterId,
    toKind: "agent", toAgentId: soberId, body: "REQ-001 พร้อมแล้ว",
  });
  const { office, agent } = await ctx(soberId);

  const brief = await buildBrief(db, agent, office, msg);

  expect(brief).toContain("handoff");
  expect(brief).toContain("Porter");
  expect(brief).not.toContain("Jason");
});

test("brief attributes an agent sender by name", async () => {
  const msg = await push(db, {
    officeId, fromKind: "agent", fromAgentId: porterId,
    toKind: "agent", toAgentId: soberId, body: "ส่งงานต่อ",
  });
  const { office, agent } = await ctx(soberId);

  const brief = await buildBrief(db, agent, office, msg);
  expect(brief).toContain("จาก Porter");
});
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าพัง**

```bash
set -a; . ./.env; set +a; npx vitest run tests/brief.test.ts
```
Expected: FAIL — `Cannot find module '../src/core/brief.ts'`

- [ ] **Step 3: เขียน `src/core/brief.ts`**

```ts
import { and, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import type { Agent, Message, Office } from "../db/schema.ts";
import { agents, items } from "../db/schema.ts";
import { neighbors } from "./router.ts";

export async function buildBrief(
  database: Db, agent: Agent, office: Office, incoming: Message,
): Promise<string> {
  const openItems = await database.select().from(items)
    .where(and(eq(items.officeId, office.id), eq(items.ownerAgentId, agent.id), ne(items.status, "DONE")));

  let senderLabel = "มนุษย์ (เจ้าของงาน)";
  if (incoming.fromKind === "agent" && incoming.fromAgentId) {
    const rows = await database.select({ name: agents.name })
      .from(agents).where(eq(agents.id, incoming.fromAgentId));
    senderLabel = `จาก ${rows[0]?.name ?? "ไม่ทราบชื่อ"}`;
  }

  const canSendTo = await neighbors(database, agent.id);

  const itemLines = openItems.length
    ? openItems.map((i) => `- ${i.key} (${i.status}) — ${i.title}`).join("\n")
    : "- ไม่มี";

  return [
    `คุณคือ **${agent.name}** ตำแหน่ง ${agent.role} ของออฟฟิศ \`${office.slug}\``,
    "",
    "## งานค้างของคุณ",
    itemLines,
    "",
    "## ข้อความที่เข้ามา",
    `[${senderLabel}] ${incoming.body}`,
    incoming.itemKey ? `(เกี่ยวกับ ${incoming.itemKey})` : null,
    "",
    "## สิ่งที่คุณทำได้",
    `- \`handoff\` ส่งงานต่อได้เฉพาะ: ${canSendTo.length ? canSendTo.join(", ") : "ไม่มีใคร"}`,
    "- `set_status` สร้างหรือเปลี่ยนสถานะรายการงาน",
    "",
    "ทำงานของคุณให้เสร็จใน turn นี้ แล้วจบ — อย่ารอคำตอบจากใคร",
  ].filter((l) => l !== null).join("\n");
}
```

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

```bash
set -a; . ./.env; set +a; npx vitest run tests/brief.test.ts
```
Expected: `4 passed`

- [ ] **Step 5: Commit**

```bash
npm run typecheck
git add -A
git commit -m "feat: build scoped situation brief per turn"
```

---

## Task 6: Office tool handlers

**Files:**
- Create: `src/tools/handlers.ts`, `src/tools/officeTools.ts`, `tests/handlers.test.ts`

**Interfaces:**
- Consumes: `mailbox.push`, `router.allows`, `router.neighbors`, `router.resolveByName`, `items`
- Produces:
  - `type ToolContext = { db: Db; officeId: string; agentId: string; agentName: string; chainDepth: number }`
  - `type ToolResult = { text: string; isError: boolean }`
  - `handleHandoff(ctx, args: { to: string; body: string; itemKey?: string }): Promise<ToolResult>`
  - `handleSetStatus(ctx, args: { key: string; kind: string; title: string; status: string }): Promise<ToolResult>`
  - `createOfficeTools(ctx): McpSdkServerConfigWithInstance`

- [ ] **Step 1: เขียน failing test `tests/handlers.test.ts`**

```ts
import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { items, messages } from "../src/db/schema.ts";
import { handleHandoff, handleSetStatus } from "../src/tools/handlers.ts";
import type { ToolContext } from "../src/tools/handlers.ts";

let officeId: string, porterId: string, soberId: string;
let porterCtx: ToolContext;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId, soberId } = await seedDemoOffice(db));
  porterCtx = { db, officeId, agentId: porterId, agentName: "Porter", chainDepth: 0 };
});

test("handoff to an allowed neighbour pushes a pending message", async () => {
  const result = await handleHandoff(porterCtx, {
    to: "Sober", body: "REQ-001 พร้อมทำ spec", itemKey: "REQ-001",
  });

  expect(result.isError).toBe(false);

  const inbox = await db.select().from(messages).where(eq(messages.toAgentId, soberId));
  expect(inbox).toHaveLength(1);
  expect(inbox[0]!.state).toBe("pending");
  expect(inbox[0]!.chainDepth).toBe(1);
  expect(inbox[0]!.fromAgentId).toBe(porterId);
});

test("handoff to a non-neighbour is rejected and writes nothing", async () => {
  const result = await handleHandoff(porterCtx, { to: "Jason", body: "ทำให้หน่อย" });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("Sober");

  const all = await db.select().from(messages);
  expect(all).toHaveLength(0);
});

test("handoff refuses once the chain is too deep", async () => {
  const deep: ToolContext = { ...porterCtx, chainDepth: 10 };
  const result = await handleHandoff(deep, { to: "Sober", body: "วนอีกรอบ" });

  expect(result.isError).toBe(true);
  expect(result.text).toContain("ลึกเกิน");
  expect(await db.select().from(messages)).toHaveLength(0);
});

test("set_status creates an item the first time", async () => {
  const result = await handleSetStatus(porterCtx, {
    key: "REQ-001", kind: "REQ", title: "ระบบ login", status: "READY_FOR_SA",
  });

  expect(result.isError).toBe(false);
  const rows = await db.select().from(items);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.status).toBe("READY_FOR_SA");
  expect(rows[0]!.ownerAgentId).toBe(porterId);
});

test("set_status updates an existing item instead of duplicating", async () => {
  await handleSetStatus(porterCtx, {
    key: "REQ-001", kind: "REQ", title: "ระบบ login", status: "READY_FOR_SA",
  });
  const soberCtx: ToolContext = { db, officeId, agentId: soberId, agentName: "Sober", chainDepth: 1 };
  await handleSetStatus(soberCtx, {
    key: "REQ-001", kind: "REQ", title: "ระบบ login", status: "IN_SPEC",
  });

  const rows = await db.select().from(items);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.status).toBe("IN_SPEC");
  expect(rows[0]!.ownerAgentId).toBe(soberId);
});
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าพัง**

```bash
set -a; . ./.env; set +a; npx vitest run tests/handlers.test.ts
```
Expected: FAIL — `Cannot find module '../src/tools/handlers.ts'`

- [ ] **Step 3: เขียน `src/tools/handlers.ts`**

```ts
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { items } from "../db/schema.ts";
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

export async function handleHandoff(
  ctx: ToolContext,
  args: { to: string; body: string; itemKey?: string },
): Promise<ToolResult> {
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
  const existing = await ctx.db.select().from(items)
    .where(and(eq(items.officeId, ctx.officeId), eq(items.key, args.key)));

  if (existing[0]) {
    await ctx.db.update(items)
      .set({ status: args.status, title: args.title, ownerAgentId: ctx.agentId, updatedAt: new Date() })
      .where(eq(items.id, existing[0].id));
    return { isError: false, text: `${args.key} → ${args.status}` };
  }

  await ctx.db.insert(items).values({
    officeId: ctx.officeId,
    key: args.key,
    kind: args.kind,
    title: args.title,
    status: args.status,
    ownerAgentId: ctx.agentId,
  });
  return { isError: false, text: `สร้าง ${args.key} สถานะ ${args.status}` };
}
```

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

```bash
set -a; . ./.env; set +a; npx vitest run tests/handlers.test.ts
```
Expected: `5 passed`

- [ ] **Step 5: เขียน `src/tools/officeTools.ts` (ห่อบางๆ ไม่มี logic)**

```ts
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
```

- [ ] **Step 6: typecheck และ commit**

```bash
npm run typecheck
set -a; . ./.env; set +a; npx vitest run
git add -A
git commit -m "feat: add handoff and set_status tools with chain enforcement"
```
Expected: typecheck ผ่าน, เทสต์ทั้งหมดผ่าน

---

## Task 7: SDKMessage → OfficeEvent

**Files:**
- Create: `src/core/types.ts`, `src/core/events.ts`, `src/runner/mapMessage.ts`, `tests/mapMessage.test.ts`

**Interfaces:**
- Consumes: `db`, `events`
- Produces:
  - `type OfficeEvent = { type: string; payload: Record<string, unknown> }`
  - `mapMessage(m: unknown): OfficeEvent | null`
  - `extractSessionId(m: unknown): string | null`
  - `extractCostUsd(m: unknown): number | null`
  - `recordEvent(database, officeId, agentId, event): Promise<void>`

- [ ] **Step 1: เขียน failing test `tests/mapMessage.test.ts`**

```ts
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
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าพัง**

```bash
set -a; . ./.env; set +a; npx vitest run tests/mapMessage.test.ts
```
Expected: FAIL — `Cannot find module '../src/runner/mapMessage.ts'`

- [ ] **Step 3: เขียน `src/core/types.ts`**

```ts
export type OfficeEvent = {
  type: string;
  payload: Record<string, unknown>;
};
```

- [ ] **Step 4: เขียน `src/runner/mapMessage.ts`**

```ts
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
```

- [ ] **Step 5: เขียน `src/core/events.ts`**

```ts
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
```

- [ ] **Step 6: รันเทสต์ให้ผ่าน**

```bash
set -a; . ./.env; set +a; npx vitest run tests/mapMessage.test.ts
```
Expected: `5 passed`

- [ ] **Step 7: Commit**

```bash
npm run typecheck
git add -A
git commit -m "feat: map SDK messages to office events"
```

---

## Task 8: Query options + AgentRunner

**Files:**
- Create: `src/runner/options.ts`, `src/runner/agentRunner.ts`, `tests/options.test.ts`

**Interfaces:**
- Consumes: `Agent`, `Office`, `createOfficeTools`, `mapMessage`, `recordEvent`, `agents`
- Produces:
  - `buildQueryOptions(agent, office, tools): Record<string, unknown>`
  - `runTurn(database, agent, office, incoming): Promise<{ costUsd: number; sessionId: string | null }>`

- [ ] **Step 1: เขียน failing test `tests/options.test.ts`**

```ts
import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { agents, offices } from "../src/db/schema.ts";
import { buildQueryOptions } from "../src/runner/options.ts";

let officeId: string, porterId: string;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId } = await seedDemoOffice(db));
});

test("options pin cwd, model and the agent's own rules", async () => {
  const [office] = await db.select().from(offices).where(eq(offices.id, officeId));
  const [agent] = await db.select().from(agents).where(eq(agents.id, porterId));

  const opts = buildQueryOptions(agent!, office!, { fake: true } as never);

  expect(opts.cwd).toBe(office!.workspacePath);
  expect(opts.model).toBe("claude-sonnet-5");
  expect(opts.systemPrompt).toContain("Porter");
  expect(opts.systemPrompt).toContain("กฏออฟฟิศ");
});

test("options isolate the agent from the host machine's settings", async () => {
  const [office] = await db.select().from(offices).where(eq(offices.id, officeId));
  const [agent] = await db.select().from(agents).where(eq(agents.id, porterId));

  const opts = buildQueryOptions(agent!, office!, { fake: true } as never);

  expect(opts.settingSources).toEqual([]);
  expect(opts.permissionMode).toBe("dontAsk");
  expect(opts.disallowedTools).toContain("Bash(psql *)");
  expect(opts.maxTurns).toBe(30);
  expect(opts.maxBudgetUsd).toBe(1);
});

test("resume is set only when the agent already has a session", async () => {
  const [office] = await db.select().from(offices).where(eq(offices.id, officeId));
  const [fresh] = await db.select().from(agents).where(eq(agents.id, porterId));
  expect(buildQueryOptions(fresh!, office!, {} as never).resume).toBeUndefined();

  await db.update(agents).set({ sessionId: "sess-xyz" }).where(eq(agents.id, porterId));
  const [returning] = await db.select().from(agents).where(eq(agents.id, porterId));
  expect(buildQueryOptions(returning!, office!, {} as never).resume).toBe("sess-xyz");
});
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าพัง**

```bash
set -a; . ./.env; set +a; npx vitest run tests/options.test.ts
```
Expected: FAIL — `Cannot find module '../src/runner/options.ts'`

- [ ] **Step 3: เขียน `src/runner/options.ts`**

```ts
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
```

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

```bash
set -a; . ./.env; set +a; npx vitest run tests/options.test.ts
```
Expected: `3 passed`

- [ ] **Step 5: เขียน `src/runner/agentRunner.ts`**

```ts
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
```

- [ ] **Step 6: typecheck และ commit**

```bash
npm run typecheck
set -a; . ./.env; set +a; npx vitest run
git add -A
git commit -m "feat: run one agent turn via the Agent SDK"
```

---

## Task 9: Dispatcher

**Files:**
- Create: `src/dispatcher.ts`, `tests/dispatcher.test.ts`

**Interfaces:**
- Consumes: `mailbox.claimNext`, `mailbox.complete`, `agents`, `offices`
- Produces: `runOffice(database, officeSlug, opts?: { runTurnFn?: RunTurnFn; maxTurns?: number }): Promise<number>` — คืนจำนวน turn ที่รันไป โดย `RunTurnFn = (db, agent, office, incoming) => Promise<TurnResult>`

- [ ] **Step 1: เขียน failing test `tests/dispatcher.test.ts`**

```ts
import { beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb } from "./helpers/db.ts";
import { seedDemoOffice } from "../src/seed.ts";
import { messages } from "../src/db/schema.ts";
import { push } from "../src/core/mailbox.ts";
import { runOffice } from "../src/dispatcher.ts";
import { handleHandoff } from "../src/tools/handlers.ts";

let officeId: string, porterId: string, soberId: string;

beforeEach(async () => {
  await resetDb();
  ({ officeId, porterId, soberId } = await seedDemoOffice(db));
});

test("runs nothing when every inbox is empty", async () => {
  const turns = await runOffice(db, "demo", { runTurnFn: async () => ({ costUsd: 0, sessionId: null }) });
  expect(turns).toBe(0);
});

test("drains one message and marks it done", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน" });

  const turns = await runOffice(db, "demo", { runTurnFn: async () => ({ costUsd: 0, sessionId: null }) });

  expect(turns).toBe(1);
  const rows = await db.select().from(messages);
  expect(rows[0]!.state).toBe("done");
});

test("follows a handoff produced during a turn", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน" });

  const turns = await runOffice(db, "demo", {
    runTurnFn: async (database, agent, office, incoming) => {
      if (agent.name === "Porter") {
        await handleHandoff(
          { db: database, officeId: office.id, agentId: agent.id, agentName: agent.name, chainDepth: incoming.chainDepth },
          { to: "Sober", body: "ต่อให้ที" },
        );
      }
      return { costUsd: 0, sessionId: null };
    },
  });

  expect(turns).toBe(2);
  const inbox = await db.select().from(messages).where(eq(messages.toAgentId, soberId));
  expect(inbox).toHaveLength(1);
  expect(inbox[0]!.state).toBe("done");
});

test("stops at maxTurns even if work remains", async () => {
  await push(db, { officeId, fromKind: "human", toKind: "agent", toAgentId: porterId, body: "งาน" });

  const turns = await runOffice(db, "demo", {
    maxTurns: 2,
    runTurnFn: async (database, agent, office, incoming) => {
      const other = agent.name === "Porter" ? "Sober" : "Porter";
      await handleHandoff(
        { db: database, officeId: office.id, agentId: agent.id, agentName: agent.name, chainDepth: incoming.chainDepth },
        { to: other, body: "วนต่อ" },
      );
      return { costUsd: 0, sessionId: null };
    },
  });

  expect(turns).toBe(2);
});
```

- [ ] **Step 2: รันเทสต์ให้เห็นว่าพัง**

```bash
set -a; . ./.env; set +a; npx vitest run tests/dispatcher.test.ts
```
Expected: FAIL — `Cannot find module '../src/dispatcher.ts'`

- [ ] **Step 3: เขียน `src/dispatcher.ts`**

```ts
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

  const staff = await database.select().from(agents).where(eq(agents.officeId, office.id));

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
        await recordEvent(database, office.id, agent.id, {
          type: "turn_failed",
          payload: { message: String(error) },
        });
        console.error(`[turn ${turns}] ${agent.name} พัง:`, error);
      }

      await complete(database, incoming.id);
    }

    if (!didWork) break;
  }

  console.log(`เสร็จสิ้น — รันไปทั้งหมด ${turns} turn`);
  return turns;
}
```

- [ ] **Step 4: รันเทสต์ให้ผ่าน**

```bash
set -a; . ./.env; set +a; npx vitest run tests/dispatcher.test.ts
```
Expected: `4 passed`

- [ ] **Step 5: Commit**

```bash
npm run typecheck
git add -A
git commit -m "feat: add dispatcher loop with injectable turn runner"
```

---

## Task 10: CLI และการทดสอบยอมรับของจริง

**Files:**
- Create: `src/cli/send.ts`, `src/cli/run.ts`, `README.md`

**Interfaces:**
- Consumes: `runOffice`, `push`, `seedDemoOffice`
- Produces: คำสั่ง `npm run office:send -- "<requirement>"` และ `npm run office:run`

- [ ] **Step 1: เขียน `src/cli/send.ts`**

```ts
import { eq } from "drizzle-orm";
import { db, sql } from "../db/client.ts";
import { agents, offices } from "../db/schema.ts";
import { push } from "../core/mailbox.ts";

const body = process.argv.slice(2).join(" ").trim();
if (!body) {
  console.error('ใช้: npm run office:send -- "ความต้องการของคุณ"');
  process.exit(1);
}

const [office] = await db.select().from(offices).where(eq(offices.slug, "demo"));
if (!office) {
  console.error('ยังไม่มี office "demo" — รัน `npm run seed` ก่อน');
  process.exit(1);
}

const staff = await db.select().from(agents).where(eq(agents.officeId, office.id));
const porter = staff.find((a) => a.name === "Porter");
if (!porter) {
  console.error("ไม่พบ Porter ในออฟฟิศนี้");
  process.exit(1);
}

await push(db, {
  officeId: office.id,
  fromKind: "human",
  toKind: "agent",
  toAgentId: porter.id,
  body,
});

console.log(`ส่งให้ Porter แล้ว: ${body}`);
await sql.end();
```

- [ ] **Step 2: เขียน `src/cli/run.ts`**

```ts
import { db, sql } from "../db/client.ts";
import { runOffice } from "../dispatcher.ts";

const slug = process.argv[2] ?? "demo";
await runOffice(db, slug);
await sql.end();
```

- [ ] **Step 3: ตรวจว่า CLI ส่งงานได้ (ยังไม่เรียก SDK)**

```bash
npm run office:send -- "อยากได้หน้า login ที่จำ user ได้ 30 วัน"
```
Expected: `ส่งให้ Porter แล้ว: อยากได้หน้า login ...`

ยืนยันในฐานข้อมูล:
```bash
psql "$DATABASE_URL" \
  -c "SELECT from_kind, state, body FROM messages;"
```
Expected: 1 แถว `human | pending | อยากได้หน้า login ...`

- [ ] **Step 4: การทดสอบยอมรับ — รันของจริง**

> ขั้นนี้เรียก Claude จริงและมีค่าใช้จ่าย ต้อง login Claude Code บนเครื่องนี้ไว้แล้ว
> นี่คือการตรวจด้วยตา **ไม่ใช่เทสต์อัตโนมัติ** — ผลลัพธ์ของ LLM ไม่ deterministic จึงไม่เขียนเป็น assertion

```bash
npm run office:run
```

Expected — ต้องเห็นครบทั้ง 4 อย่างนี้:
1. `[turn 1] Porter ← อยากได้หน้า login ...`
2. `[turn 2] Sober ← ...` — **บรรทัดนี้คือหัวใจ: Sober ถูกปลุกโดยไม่มีมนุษย์แตะ**
3. `เสร็จสิ้น — รันไปทั้งหมด 2 turn`
4. ไม่มี `SESSION_LOST`

- [ ] **Step 5: ยืนยันผลในฐานข้อมูล**

```bash
psql "$DATABASE_URL" -c \
"SELECT key, kind, status FROM items ORDER BY key;"

psql "$DATABASE_URL" -c \
"SELECT a.name, m.state, m.chain_depth, left(m.body, 50) AS body
   FROM messages m LEFT JOIN agents a ON a.id = m.to_agent_id
  ORDER BY m.created_at;"

psql "$DATABASE_URL" -c \
"SELECT type, count(*) FROM events GROUP BY type ORDER BY 2 DESC;"
```

Expected:
- `items`: มี `REQ-001` สถานะ `IN_SPEC` (Porter สร้างเป็น `READY_FOR_SA` แล้ว Sober เปลี่ยน)
- `messages`: 2 แถว state `done` ทั้งคู่ แถวที่สอง `chain_depth = 1` ปลายทาง Sober
- `events`: มี `turn_started`, `tool_use`, `agent_said`, `turn_ended` — **ไม่มี `SESSION_LOST` และไม่มี `turn_failed`**

- [ ] **Step 6: ตรวจว่า session ถูกเก็บและ resume ได้**

```bash
psql "$DATABASE_URL" -c \
"SELECT name, session_id FROM agents ORDER BY name;"
ls ~/.claude/projects/ | head
```
Expected: ทั้ง Porter และ Sober มี `session_id` ไม่เป็น NULL และมีโฟลเดอร์ที่ชื่อมาจาก `workspacePath` อยู่ใน `~/.claude/projects/`

ทดสอบ resume — ส่งงานใบที่สองแล้วดูว่า `session_id` **ไม่เปลี่ยน**:
```bash
npm run office:send -- "เพิ่มปุ่ม logout ด้วย"
npm run office:run
psql "$DATABASE_URL" -c \
"SELECT type, count(*) FROM events WHERE type = 'SESSION_LOST' GROUP BY type;"
```
Expected: `(0 rows)` — ถ้ามีแถว แปลว่า `cwd` ไม่เสถียร ให้แก้ก่อนไปเฟส 1

- [ ] **Step 7: เขียน `README.md`**

```markdown
# agent-office

โต๊ะทำงานเอไอ — agent ส่งงานต่อกันเองผ่าน mailbox โดยมนุษย์ไม่ต้องเป็นตัวกลาง

## เริ่มใช้งาน

```bash
npm install
cp .env.example .env      # แล้วใส่ค่าจริง
npm run db:push
npm run seed
```

## ใช้งาน

```bash
npm run office:send -- "อยากได้หน้า login"
npm run office:run
```

## พัฒนา

```bash
npm run typecheck
npm test
```

## สถานะ

เฟส 0 — headless walking skeleton
เป้าหมาย: สั่งงาน 1 ครั้ง แล้ว Porter → Sober เดินเองจบ

ดูสเปกเต็มที่ `docs/superpowers/specs/2026-08-04-agent-office-design.md`
```

- [ ] **Step 8: รันเทสต์ทั้งหมดและ commit**

```bash
npm run typecheck
set -a; . ./.env; set +a; npx vitest run
git add -A
git commit -m "feat: add CLI entry points and phase 0 README"
```
Expected: typecheck ผ่าน · เทสต์ทั้งหมดผ่าน · `git show --stat HEAD` ไม่มี `.env`

---

## เกณฑ์ผ่านเฟส 0

- [ ] `npm test` ผ่านทั้งหมด
- [ ] `npm run office:send -- "..."` ตามด้วย `npm run office:run` ทำให้ **Porter และ Sober ทำงานคนละ turn โดยมนุษย์ไม่แตะระหว่างทาง**
- [ ] `handoff` ไปหา agent ที่ไม่มี edge ถูก reject (มีเทสต์คุมแล้วใน Task 6)
- [ ] ไม่มี event `SESSION_LOST` หลังรันสองรอบ
- [ ] `.env` ไม่เคยถูก commit

## ยกไปเฟส 1

`ask_human` · budget guard 4 ชั้น (โควต้า/office hours/kill switch — ตอนนี้มีแค่ chain depth) · OS user ต่อ office · retire/distill session เมื่อ context โต · เว็บ
