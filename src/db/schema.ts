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
