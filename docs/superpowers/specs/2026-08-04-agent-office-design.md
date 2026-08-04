# ai-agent-workspace-v2 — Agent Office Design

- วันที่: 2026-08-04
- สถานะ: DRAFT — รออนุมัติ
- ต่อยอดจาก: `ai-agent-workspace` (v1)

---

## 1. ปัญหา

v1 คือ **protocol ที่เขียนเป็นภาษาคน แล้วใช้มนุษย์เป็น scheduler รันมัน**

โครงสร้างที่ใช้ได้ดีและต้องรักษาไว้:

- pipeline ที่มี traceability: REQ (PM) → SPEC + TASK (SA) → code (BE/FE) → TEST (QA)
- state machine ที่ชัด: `DRAFT → READY_FOR_SA → IN_SPEC → SPEC_DONE → IN_TEST → TEST_PASSED → DELIVERED`
- กฏว่าใครเท่านั้นที่ขยับ status ได้
- chain of command: Human ↔ PM ↔ SA ↔ (BE, FE) โดยมี QA ห้อยจาก PM
- DATA REQUEST loop: ห้ามแตะ DB/environment จริง มนุษย์เป็นแหล่งข้อมูลจริงแหล่งเดียว

### สิ่งที่พัง (มีหลักฐานในไฟล์ v1)

| # | อาการ | หลักฐาน |
|---|---|---|
| 1 | มนุษย์เป็น message bus — ทุก handoff ต้องเปิดหน้าต่างถูกอันแล้วพิมพ์ "ไปเลย" | `PROTOCOL.md` §Nudges: *"The human keeps all role chats open and acts as the team's clock tick"* |
| 2 | กฏบังคับใช้ไม่ได้จริงเพราะเป็นแค่ prompt | `PROTOCOL.md` มีขั้นตอนกู้ "Routing violation" ทั้งย่อหน้า; `PM.md` เขียนว่า *"the chain violation this team keeps making"* |
| 3 | context บวมทุก session | `smart-scheduler/ai-worker/board.md` = 445 บรรทัด / 174 KB + `PROTOCOL.md` 16 KB + role file — อ่านใหม่ทุกครั้งก่อนทำงานจริง |
| 4 | state กระจาย → drift | `project-understanding.md` ถูกเขียนใหม่ทั้งไฟล์เพราะ *"had gone stale enough to mislead"* — ports ผิดหมด |
| 5 | แม้แต่นาฬิกายังต้องถามมนุษย์ | `PROTOCOL.md` §Date discipline: *"ask the human before writing any log line"* |
| 6 | 1 คน 1 เครื่อง แชร์ไม่ได้ ไม่มีใครเห็นสถานะแบบ real-time | — |

### เป้าหมายของ v2

> **compile `PROTOCOL.md` ให้เป็น runtime** — routing graph, mailbox, state machine, budget กลายเป็นโค้ดที่บังคับได้จริง และ RPG คือ view ที่วาดจาก event stream

---

## 2. การตัดสินใจหลัก

| # | เรื่อง | เลือก | เหตุผล |
|---|---|---|---|
| 1 | Human I/O | **Hybrid** — `handoff()` งานบังคับตาม chain, `ask_human()` ยิงตรงได้จากทุก role พร้อม CC ให้ PM | DATA REQUEST คือ pass-through อยู่แล้ว (`PROTOCOL.md` สั่งให้ PM ส่ง SQL ดิบๆ แบบ copy-paste-ready) — ผ่าน PM ไม่เพิ่มคุณค่า มีแต่ latency ส่วนคำถามเชิงธุรกิจยังผ่าน PM เพราะต้องแปลภาษา |
| 2 | Agent runtime | **resumable session + ฉีด situation brief สดทุก turn** + retire/distill เมื่อ context โต | ตรงกับบทเรียนของ v1 เอง: *"your chat memory of them is stale"* — session ที่เปิดค้างยาวๆ พาปัญหา #3/#4 กลับมา |
| 3 | Source of truth | **coordination → Postgres · artifacts + code → Git** | `board.md` บวมเพราะทำ 2 หน้าที่ (coordination state + ความรู้สะสม) แยกออกจากกันแล้วจบ · agent ยังใช้ Agent SDK อ่าน/เขียนไฟล์ได้ถนัด · git history = audit trail ฟรี |
| 4 | Tenancy | **org → หลาย office (1 project = 1 office) · user เข้าได้หลาย office** | ตรงกับ v1 ที่แต่ละ project มีทีมของตัวเอง · context ของ agent ไม่ปนข้าม project · 1 office = 1 แผนที่ Phaser |
| 5 | RPG depth | **จอเฝ้าดู + คลิกเปิด panel** (เฟส 1) | engine ต้องใช้งานได้ก่อน เกมเป็น skin ที่ subscribe event stream — ระบบเดินต่อได้แม้เกมยังไม่เสร็จ |
| 6 | Engine | **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`) บน server ของเราเอง | เจ้าของเลือก: คุมได้เต็มที่และใช้ subscription ที่จะซื้ออยู่แล้ว |
| 7 | Budget guard | **ครบ 4 ชั้น** (โควต้า / loop depth / office hours / kill switch) | agent วิ่งเองไม่มีคนเฝ้า |

### ข้อควรตรวจสอบแยก (ไม่บล็อกงานออกแบบ)

**แผน Claude Max ผูกกับบุคคล** การใช้เป็น backend ให้หลายคนผ่านเว็บอาจผิด usage policy และเป็น single point of failure ของทั้งระบบ — เจ้าของรับทราบและเลือกเดินทางนี้แล้ว ให้ไปยืนยันเงื่อนไขกับ Anthropic แยกต่างหาก

สถาปัตยกรรมนี้รองรับการย้ายอยู่แล้วโดยไม่ต้องออกแบบเพิ่ม: **agent สื่อสารกันผ่าน mailbox อย่างเดียว** ตัว engine จึงเป็นชิ้นล่างสุดที่ถอดเปลี่ยนได้ (→ API key หรือ Managed Agents) โดยไม่แตะ orchestrator

---

## 3. หลักการที่ทั้งระบบยึด

> **agent ไม่เรียกกันเอง — agent แค่หย่อนข้อความลง mailbox แล้ว orchestrator เป็นคนปลุกปลายทาง**

ต่างจาก "ให้ agent สั่ง command เปิด session ของอีกคน" ตรงนี้:

| agent เรียกกันเอง | orchestrator ปลุก |
|---|---|
| loop A→B→A→B ไม่มีที่หยุด | มี depth limit ที่จุดเดียว |
| กฏ chain ยังบังคับไม่ได้ | `handoff(to)` ที่ผิด edge → reject ตั้งแต่ tool call |
| ไม่รู้ว่าใครกำลังทำอะไร | ทุก transition เป็น event → feed เข้า Phaser ได้ตรงๆ |
| คุมค่าใช้จ่ายไม่ได้ | จุดเดียวที่คุม concurrency + budget |

---

## 4. สถาปัตยกรรม

```
┌──────────────── Browser ────────────────┐
│  Next.js app  ·  Phaser office scene    │
└────────┬───────────────────────▲────────┘
    REST │ (สั่งงาน/ตอบคำถาม/แก้กฏ)  │ SSE (event stream)
┌────────▼───────────────────────┴─────────────────────┐
│                 Orchestrator  (Node)                 │
│                                                      │
│   Dispatcher ──── Router ──── BudgetGuard ─── Clock  │
│        │            ▲                                │
│        │            │  handoff() / ask_human()        │
│   ┌────▼────────────┴──────────────────────────┐     │
│   │  AgentRunner — 1 turn = 1 query()          │     │
│   └────┬───────────────────────────────────────┘     │
└────────┼─────────────────────────────────────────────┘
   ┌─────┴──────┬──────────────────┬─────────────────┐
   ▼            ▼                  ▼                 ▼
Postgres    Git workspace   ~/.claude/projects   agent memory
coordination  artifacts+code  session transcripts   (md files)
```

### ชิ้นส่วน — แต่ละชิ้นมีหน้าที่เดียว

| ชิ้น | หน้าที่ | พึ่งพา |
|---|---|---|
| **Dispatcher** | เห็น mailbox ไม่ว่าง → ปลุก agent 1 turn | Postgres, AgentRunner |
| **Router** | ตรวจ `handoff(from, to)` ว่าถูก edge ไหม | `edges` |
| **BudgetGuard** | quota · loop depth · office hours · kill switch | Postgres |
| **AgentRunner** | เรียก `query()` 1 ครั้ง แล้วแปลง `SDKMessage` → event | Agent SDK |
| **BriefBuilder** | gen situation brief จาก DB เป็น prompt | Postgres |
| **OfficeTools** | `handoff` / `ask_human` / `set_status` / `note` เป็นฟังก์ชัน TS | Postgres, Router |
| **EventBus** | event → SSE → Phaser + timeline | — |

---

## 5. วงจรหลัก — 1 turn

```
1. Dispatcher เห็น mailbox ของ Jason ไม่ว่าง
2. BudgetGuard: quota เหลือ? · ในเวลาทำงาน? · office ไม่ถูก kill? · chain_depth ไม่เกิน?
        └─ ไม่ผ่าน → ค้างงานไว้ + log เหตุผล + จบ (ไม่ทิ้งงาน)
3. BriefBuilder gen prompt สดจาก DB
4. AgentRunner เรียก query() (options ดูข้อ 6)
5. stream SDKMessage → แปลงเป็น event → เก็บ DB + ยิง SSE
6. Jason เรียก handoff("Sober", "TASK-015", "REVIEW")
        └─ Router เช็ค edge ✅ → หย่อนลง mailbox ของ Sober (chain_depth + 1)
        └─ edge ผิด ❌ → tool ตอบ error กลับ, agent อ่านแล้วแก้เอง
7. turn จบ → บันทึก session_id + total_cost_usd + context usage
        └─ context โต → ตั้งธง retire (turn หน้าให้เขียน memory แล้วเริ่ม session ใหม่)
8. Dispatcher วนต่อ → mailbox ของ Sober ไม่ว่าง → กลับข้อ 1
```

### Situation brief (หัวใจของข้อ 3)

แทนที่จะให้ agent อ่าน `board.md` 174 KB ทุกครั้ง orchestrator gen brief ที่ **scoped เฉพาะเรื่องของ agent คนนั้น**:

```
คุณคือ Jason (Backend Engineer) ของ office `smart-scheduler`

## งานค้างของคุณ
- TASK-014 (IN_PROGRESS) — weapon type filter source fix

## เปลี่ยนไปตั้งแต่ turn ที่แล้วของคุณ
- Sober ปิด TASK-013 เป็น DONE
- REQ-011 เข้า IN_SPEC

## ข้อความใหม่ใน mailbox
[จาก Sober, 14:22] TASK-015 พร้อมแล้ว: specs/SPEC-010 …

## สิ่งที่คุณทำได้
handoff → Sober เท่านั้น | ask_human ได้โดยตรง | set_status: IN_PROGRESS, REVIEW, BLOCKED
```

**ห้าม**ให้ agent เชื่อความจำใน chat เรื่องสถานะ — brief คือความจริง

---

## 6. การเรียก Agent SDK

```ts
import { query, createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";

const q = query({
  prompt: brief,
  options: {
    resume: agent.sessionId,          // ต่อ session เดิม (undefined = เริ่มใหม่)
    cwd: office.workspacePath,        // ⚠️ ต้องตรงเป๊ะทุกครั้ง — ดู "กับดัก" ข้างล่าง
    model: agent.model,               // เลือกโมเดลรายคน
    systemPrompt: `${office.rulesMd}\n\n${agent.rulesMd}`,
    settingSources: [],               // ไม่ยืม ~/.claude หรือ project settings ของ server
    mcpServers: { office: officeTools },
    permissionMode: "dontAsk",        // agent วิ่งเอง ไม่มีคนกดอนุมัติ
    disallowedTools: agent.deniedTools,
    maxTurns: 30,                     // เพดาน tool round-trip ใน turn เดียว
    maxBudgetUsd: agent.perTurnBudget, // เพดานเงินใน turn เดียว (SDK มีให้)
  },
});

for await (const m of q) {
  if (m.type === "system" && m.subtype === "init") saveSessionId(m.session_id);
  if (m.type === "result") recordCost(m.total_cost_usd);
  eventBus.emit(toOfficeEvent(m));
}
```

### OfficeTools — in-process MCP

```ts
const officeTools = createSdkMcpServer({
  name: "office",
  tools: [
    tool("handoff", "ส่งงานต่อให้เพื่อนร่วมทีม", {
      to: z.string(), itemKey: z.string(), status: z.string(), note: z.string(),
    }, async (args) => {
      const ok = await router.allows(ctx.agentId, args.to);
      if (!ok) return {
        content: [{ type: "text", text:
          `REJECTED: ${ctx.agentName} ส่งตรงถึง ${args.to} ไม่ได้ ` +
          `ส่งได้เฉพาะ: ${await router.neighbors(ctx.agentId)}` }],
        isError: true,
      };
      await mailbox.push({ ...args, from: ctx.agentId, depth: ctx.depth + 1 });
      return { content: [{ type: "text", text: `ส่ง ${args.itemKey} ให้ ${args.to} แล้ว` }] };
    }),

    tool("ask_human", "ถามเจ้าของงานโดยตรง (บล็อกงานชิ้นนี้จนกว่าจะได้คำตอบ)", {
      question: z.string(), kind: z.enum(["data_request", "decision", "clarification"]),
    }, async (args) => { /* ดู "ความหมายของ CC" ข้างล่าง */ }),

    tool("set_status", "เปลี่ยนสถานะงาน", { /* … */ }),
    tool("note", "บันทึกสิ่งที่เรียนรู้ลง memory ของตัวเอง", { /* … */ }),
  ],
});
```

**เหตุผลที่ enforcement อยู่ใน tool handler ไม่ใช่ hook:** `handoff` เป็นฟังก์ชัน TypeScript ของเราเอง มี DB อยู่ในมือแล้ว — return `isError` ตรงนั้นง่ายกว่าและอ่านง่ายกว่า ไม่ต้องเพิ่ม hook layer

**ความหมายของ CC ใน `ask_human`** — เขียน `messages` 2 แถว:

| แถว | `to_agent` | `state` | ผลของมัน |
|---|---|---|---|
| คำถาม | `human` | `pending` | ขึ้น inbox ในเว็บ · งานชิ้นนั้นเป็น `BLOCKED` · agent จบ turn แล้วรอ |
| สำเนา | PM ของ office | `informational` | **ไม่ปลุก PM ให้เริ่ม turn** โผล่ใน brief ของ PM รอบถัดไปเท่านั้น |

เมื่อมนุษย์ตอบ → เขียนคำตอบลงแถวคำถาม แล้วหย่อนข้อความเข้า mailbox ของ agent ที่ถาม → Dispatcher ปลุกด้วย `resume` ตามปกติ

### กับดักที่ต้องกันตั้งแต่วันแรก

Agent SDK เก็บ session ที่ `~/.claude/projects/<encoded-cwd>/<session-id>.jsonl`
(`<encoded-cwd>` = absolute path ที่แทนอักขระไม่ใช่ alphanumeric ด้วย `-`)

**ถ้า `cwd` ไม่ตรง `resume` จะเงียบๆ เปิด session ใหม่แทนที่จะ error** → agent ความจำหายโดยไม่มีใครรู้

มาตรการ: assert `cwd` ทุก turn และเทียบ `session_id` ที่ได้กลับมากับที่ส่งไป ถ้าไม่ตรง → log `SESSION_LOST` เป็น event ที่มองเห็นได้ ไม่ใช่ปล่อยผ่าน

### การเลือกโมเดลรายคน

| โมเดล | ราคา /1M (in/out) | role ที่เหมาะ |
|---|---|---|
| `claude-opus-5` | $5 / $25 | SA Lead (ออกแบบ), engineer ตอน task ยาก |
| `claude-sonnet-5` | $3 / $15 *(intro $2 / $10 ถึง 2026-08-31)* | PM, งาน implement ทั่วไป |
| `claude-haiku-4-5` | $1 / $5 | งานกลไก — สรุป log, จัดฟอร์แมต |

`effort` (`low`…`max`) เป็นอีก lever ตั้งรายคนได้

---

## 7. Data model — 8 ตาราง

| ตาราง | เก็บอะไร |
|---|---|
| `users` | คนที่ login ได้ |
| `office_members` | user ↔ office — **flat ไม่มี RBAC** (ทีมเล็ก) |
| `offices` | `name` · `workspace_path` · `os_user` · `status` · `rules_md` · `tz` · `work_hours` · `daily_budget_usd` · `spent_today` · `spend_date` |
| `agents` | `name` · `role` · `model` · `effort` · `per_turn_budget_usd` · `rules_md` · `denied_tools` · `session_id` · `desk_x/y` · `status` |
| `edges` | `(office_id, from_agent, to_agent)` — **routing graph เป็นข้อมูล ไม่ใช่ if-else** |
| `messages` | mailbox: `to_agent` · `payload` · `state` · `chain_depth` — คำถามถึงมนุษย์คือแถวที่ `to_agent = 'human'` |
| `items` | **ดัชนี**งาน: `key`(REQ-001) · `kind` · `status` · `owner` · `file_path` — เนื้อจริงอยู่ในไฟล์ |
| `events` | ทุก transition — เลี้ยง SSE + Phaser + audit ด้วยตารางเดียว |

**สิ่งที่หายไปจาก v1 และไม่ต้องมีอีก:** `board.md` (= query จาก `items`) · `log/YYYY-MM-DD.md` (= `events`) · **date discipline ทั้งย่อหน้า** (= `now()`)

โควต้าเป็น 2 คอลัมน์บน `offices` ไม่ต้องมีตาราง `spend` แยก

---

## 8. Security — พอดี ไม่เกิน

**Threat model จริง:** agent รัน bash ได้บนเครื่องเรา และมีหลายโปรเจคของหลายลูกค้าอยู่บนเครื่องเดียวกัน

| # | มาตรการ | ได้อะไร |
|---|---|---|
| 1 | **1 office = 1 OS user** — `/srv/offices/<slug>/` owner `office-<slug>` | ตัวกั้นจริงข้อเดียว: filesystem isolation + session isolation (คนละ `~/.claude`) + จำกัดวงความเสียหาย |
| 2 | `disallowedTools`: `Bash(psql *)`, `Bash(mysql *)`, `Bash(mongo *)`, `Bash(cat *.env*)` | ทำให้ "เผลอ" เป็นไปไม่ได้ — เคสที่เกิดจริงใน v1 (2026-08-02) |
| 3 | prod `.env` ไม่อยู่ใน workspace repo (gitignore) | ไม่ต้องเขียน scanner |
| 4 | engineer role ปิด `WebFetch` / `WebSearch` | กัน prompt injection จากเนื้อหาภายนอก (SA/PM เปิดได้ตามต้องการ) |
| 5 | ไม่มีสตริงจากผู้ใช้วิ่งเข้า shell — input ลง DB, BriefBuilder อ่านจาก DB ประกอบเป็น prompt | |

> **ข้อจำกัดที่ยอมรับ:** ข้อ 2 เป็น denylist — กันอุบัติเหตุ ไม่ได้กันคนตั้งใจ agent ที่อยากเลี่ยงเขียนสคริปต์อ้อมได้ **ตัวกั้นจริงคือข้อ 1**

**ไม่ทำ:** container/gVisor per agent · audit log แยก · secret vault · 2FA · rate limit ต่อ user

---

## 9. Budget guard — 4 ชั้น

| ชั้น | กันอะไร | ทำยังไง |
|---|---|---|
| โควต้ารายวัน/เดือน ต่อ office | ค่าใช้จ่ายบานปลาย | เกิน → หยุดรับงานใหม่ งานค้างใน mailbox จนรีเซ็ตหรือเจ้าของอนุมัติเพิ่ม |
| loop guard (`chain_depth`) | A→B→A→B ไม่หยุด | เกินเพดาน หรือวนซ้ำคู่เดิม → หยุดแล้วส่ง escalation หามนุษย์ |
| office hours | เผาเงินตอนกลางคืน | นอกเวลา agent ไม่เริ่ม turn ใหม่ งานค้างเดินต่อตอนเช้า |
| kill switch | เหตุฉุกเฉิน | ปุ่มเดียวในเว็บ → `Query.interrupt()` ทุก session ที่วิ่ง + หยุดจ่ายงานใหม่ |

ชั้นในสุด (`maxTurns`, `maxBudgetUsd` ต่อ turn) มากับ SDK ไม่ต้องเขียนเอง

---

## 10. RPG layer

| event | ที่เห็นในเกม |
|---|---|
| `turn_started` | นั่งพิมพ์ |
| `tool_use` | speech bubble สั้น (`Read src/auth.ts`) |
| `handoff` | เดินไปโต๊ะปลายทาง แล้วเดินกลับ |
| `ask_human` | `!` ลอยหัว + โต๊ะเจ้าของงานกระพริบ |
| `blocked` / งบหมด | `zzz` |
| `turn_end` | นั่งเฉย |

- คลิกตัวละคร → panel ขวาเป็น **React ธรรมดา** (งานค้าง · log · กฏ · ค่าใช้จ่ายวันนี้) — ไม่ทำ UI ในเกม
- เดินเส้น L ไม่มี pathfinding · จอเดียวไม่มีกล้อง · tileset ของฟรี (Kenney / LPC)
- **Phaser เป็น subscriber ของ SSE เท่านั้น** ไม่มี state เป็นของตัวเอง → ถอดทิ้งได้โดยระบบยังทำงาน

---

## 11. เฟส

| เฟส | ได้อะไร | เสร็จเมื่อ |
|---|---|---|
| **0** headless skeleton | 1 office · 2 agent (Porter, Sober) · mailbox · dispatcher · handoff · brief | **สั่ง requirement 1 ครั้ง แล้ว Porter→Sober เดินเองจบ โดยมนุษย์ไม่แตะอะไรเลย** |
| **1** enforcement + human loop | Router(edges) · `ask_human` · budget 4 ชั้น · kill switch · OS user per office | handoff ผิด chain โดน reject · งบหมดแล้วหยุดจริง · ถามมนุษย์แล้วรอเป็น |
| **2** web | login · office/board/agent panel · inbox ตอบคำถาม · CRUD agent + กฏ · timeline | **ระบบใช้งานจริงได้ตั้งแต่เฟสนี้** |
| **3** RPG skin | Phaser subscribe SSE เดิม | สนุก แต่ไม่ใช่ blocker |
| **4** ย้ายของจริง | ลาก `smart-scheduler` มาวิ่ง | เทียบกับ v1 ว่าเร็วขึ้นจริงไหม |

---

## 12. ไม่ทำใน v1 (กันบานปลาย)

- multi-server / `SessionStore` adapter — 1 เครื่องพอ
- RBAC ละเอียดในเว็บ — ทีมเล็ก flat พอ
- subagent / multiagent ของ SDK — chain ที่ออกแบบเองพอแล้ว
- RAG / vector search บน log
- gameplay (XP, level, mood, อัปเกรดห้อง)
- template store / agent marketplace
- **ไม่ย้าย artifact 400+ ไฟล์จาก v1** — เริ่มสะอาด ปล่อย v1 เป็น read-only archive

---

## 13. Stack

- **Web**: Next.js (App Router) + React panel
- **Game**: Phaser 3 (client-side, subscribe SSE)
- **Orchestrator**: Node + TypeScript, process แยกจาก Next.js
- **Engine**: `@anthropic-ai/claude-agent-sdk`
- **DB**: PostgreSQL (Drizzle — ตรงกับ stack เดิมของทีม)
- **Realtime**: SSE (ไม่ต้อง WebSocket — ทิศทางเดียวพอ)

---

## 14. คำถามที่ยังเปิดอยู่

1. เงื่อนไขแผน Claude Max กับการใช้เป็น backend หลายผู้ใช้ — เจ้าของไปยืนยันกับ Anthropic
2. เพดาน `chain_depth` ที่เหมาะสม — เริ่มที่ 10 แล้วปรับจากของจริง
3. เกณฑ์ retire session (context usage เท่าไหร่) — เริ่มที่ 60% แล้วปรับ
4. รูปแบบ agent memory file — เริ่มจาก 1 เรื่อง 1 ไฟล์ พร้อมสรุป 1 บรรทัดบนสุด
