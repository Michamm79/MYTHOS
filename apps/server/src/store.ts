// Reading and writing campaigns, characters and history. All JSON leaving the database is re-validated.
import { randomBytes, randomUUID } from "node:crypto";
import {
  AffinityDef,
  Character,
  CharacterState,
  defaultRuleset,
  parseRuleset,
  type Ruleset,
} from "@mythos/rules-data";
import type { Db } from "./db.js";
import type { Role } from "./permissions.js";

// ---- Campaigns --------------------------------------------------------------------------------

export interface CampaignRow {
  id: string;
  name: string;
  joinCode: string;
  customRules: boolean;
}

// No 0/O/1/I/L so codes are easy to read out at the table.
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function newJoinCode(): string {
  const bytes = randomBytes(8);
  return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
}

export const newId = (prefix: string) => `${prefix}-${randomBytes(6).toString("hex")}`;

export function createCampaign(db: Db, userId: string, name: string, now: Date): CampaignRow {
  const c = { id: newId("camp"), name, joinCode: newJoinCode(), customRules: false };
  db.prepare("INSERT INTO campaigns (id, name, join_code, created_at) VALUES (?, ?, ?, ?)").run(c.id, name, c.joinCode, now.toISOString());
  db.prepare("INSERT INTO members (campaign_id, user_id, role) VALUES (?, ?, 'dm')").run(c.id, userId);
  return c;
}

const toCampaign = (r: { id: string; name: string; join_code: string; ruleset_json: string | null }): CampaignRow => ({
  id: r.id, name: r.name, joinCode: r.join_code, customRules: r.ruleset_json !== null,
});

export function getCampaign(db: Db, id: string): CampaignRow | null {
  const r = db.prepare("SELECT id, name, join_code, ruleset_json FROM campaigns WHERE id = ?").get(id) as Parameters<typeof toCampaign>[0] | undefined;
  return r ? toCampaign(r) : null;
}

export function listCampaigns(db: Db, userId: string): (CampaignRow & { role: Role })[] {
  const rows = db.prepare(
    "SELECT c.id, c.name, c.join_code, c.ruleset_json, m.role FROM campaigns c JOIN members m ON m.campaign_id = c.id WHERE m.user_id = ? ORDER BY c.created_at",
  ).all(userId) as (Parameters<typeof toCampaign>[0] & { role: Role })[];
  return rows.map((r) => ({ ...toCampaign(r), role: r.role }));
}

export function campaignByCode(db: Db, code: string): CampaignRow | null {
  const r = db.prepare("SELECT id, name, join_code, ruleset_json FROM campaigns WHERE join_code = ?").get(code.trim().toUpperCase()) as
    | Parameters<typeof toCampaign>[0]
    | undefined;
  return r ? toCampaign(r) : null;
}

export function roleIn(db: Db, campaignId: string, userId: string): Role | null {
  const r = db.prepare("SELECT role FROM members WHERE campaign_id = ? AND user_id = ?").get(campaignId, userId) as { role: Role } | undefined;
  return r?.role ?? null;
}

export function addMember(db: Db, campaignId: string, userId: string, role: Role): void {
  db.prepare("INSERT OR IGNORE INTO members (campaign_id, user_id, role) VALUES (?, ?, ?)").run(campaignId, userId, role);
}

export function members(db: Db, campaignId: string): { userId: string; username: string; role: Role }[] {
  return db.prepare(
    "SELECT u.id AS userId, u.username, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? ORDER BY m.role, u.username",
  ).all(campaignId) as { userId: string; username: string; role: Role }[];
}

export function rotateJoinCode(db: Db, campaignId: string): string {
  const code = newJoinCode();
  db.prepare("UPDATE campaigns SET join_code = ? WHERE id = ?").run(code, campaignId);
  return code;
}

// ---- Rules --------------------------------------------------------------------------------------

/** The campaign's rules: the built-in set (or the DM's edited copy) plus the campaign's own affinities. */
export function campaignRules(db: Db, campaignId: string): Ruleset {
  const r = db.prepare("SELECT ruleset_json FROM campaigns WHERE id = ?").get(campaignId) as { ruleset_json: string | null } | undefined;
  const base = r?.ruleset_json ? parseRuleset(JSON.parse(r.ruleset_json)) : defaultRuleset();
  const extra = campaignAffinities(db, campaignId).filter((a) => !base.affinities.some((b) => b.id === a.id));
  return extra.length ? { ...base, affinities: [...base.affinities, ...extra] } : base;
}

export function setCampaignRules(db: Db, campaignId: string, ruleset: Ruleset | null): void {
  db.prepare("UPDATE campaigns SET ruleset_json = ? WHERE id = ?").run(ruleset ? JSON.stringify(ruleset) : null, campaignId);
}

export function campaignAffinities(db: Db, campaignId: string): AffinityDef[] {
  const rows = db.prepare("SELECT data_json FROM campaign_affinities WHERE campaign_id = ? ORDER BY rowid").all(campaignId) as { data_json: string }[];
  return rows.map((r) => AffinityDef.parse(JSON.parse(r.data_json)));
}

export function putCampaignAffinity(db: Db, campaignId: string, affinity: AffinityDef): void {
  db.prepare("INSERT OR REPLACE INTO campaign_affinities (campaign_id, id, data_json) VALUES (?, ?, ?)").run(campaignId, affinity.id, JSON.stringify(affinity));
}

export function deleteCampaignAffinity(db: Db, campaignId: string, id: string): boolean {
  return Number(db.prepare("DELETE FROM campaign_affinities WHERE campaign_id = ? AND id = ?").run(campaignId, id).changes) > 0;
}

// ---- Characters ----------------------------------------------------------------------------------

export interface StoredCharacter {
  id: string;
  campaignId: string;
  ownerId: string;
  character: Character;
  state: CharacterState;
  version: number;
  updatedAt: string;
}

type CharRow = { id: string; campaign_id: string; owner_id: string; data_json: string; state_json: string; version: number; updated_at: string };
const toStored = (r: CharRow): StoredCharacter => ({
  id: r.id,
  campaignId: r.campaign_id,
  ownerId: r.owner_id,
  character: Character.parse(JSON.parse(r.data_json)),
  state: CharacterState.parse(JSON.parse(r.state_json)),
  version: r.version,
  updatedAt: r.updated_at,
});

export function getCharacter(db: Db, id: string): StoredCharacter | null {
  const r = db.prepare("SELECT * FROM characters WHERE id = ?").get(id) as CharRow | undefined;
  return r ? toStored(r) : null;
}

export function listCharacters(db: Db, campaignId: string): StoredCharacter[] {
  return (db.prepare("SELECT * FROM characters WHERE campaign_id = ? ORDER BY updated_at DESC").all(campaignId) as CharRow[]).map(toStored);
}

export function insertCharacter(db: Db, c: Omit<StoredCharacter, "version" | "updatedAt">, now: Date): StoredCharacter {
  db.prepare("INSERT INTO characters (id, campaign_id, owner_id, data_json, state_json, version, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?)")
    .run(c.id, c.campaignId, c.ownerId, JSON.stringify(c.character), JSON.stringify(c.state), now.toISOString());
  return getCharacter(db, c.id)!;
}

/** Saves the character sheet; returns false if someone else saved since `expectedVersion`. */
export function updateCharacter(db: Db, id: string, character: Character, expectedVersion: number, now: Date): boolean {
  const r = db.prepare("UPDATE characters SET data_json = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?")
    .run(JSON.stringify(character), now.toISOString(), id, expectedVersion);
  return Number(r.changes) > 0;
}

export function updateState(db: Db, id: string, state: CharacterState, now: Date): void {
  db.prepare("UPDATE characters SET state_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(state), now.toISOString(), id);
}

export function deleteCharacter(db: Db, id: string): void {
  db.prepare("DELETE FROM characters WHERE id = ?").run(id);
}

// ---- History -------------------------------------------------------------------------------------

export interface HistoryEntry {
  id: number;
  characterId: string | null;
  userId: string | null;
  kind: string;
  message: string;
  at: string;
}

export function log(db: Db, e: { campaignId: string; characterId?: string; userId?: string; kind: string; message: string }, now: Date): void {
  db.prepare("INSERT INTO history (campaign_id, character_id, user_id, kind, message, at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(e.campaignId, e.characterId ?? null, e.userId ?? null, e.kind, e.message, now.toISOString());
}

export function characterHistory(db: Db, characterId: string, limit = 100): HistoryEntry[] {
  return db.prepare(
    "SELECT id, character_id AS characterId, user_id AS userId, kind, message, at FROM history WHERE character_id = ? ORDER BY id DESC LIMIT ?",
  ).all(characterId, limit) as unknown as HistoryEntry[];
}

export const newUserId = () => randomUUID();

// ---- Conflict drafts --------------------------------------------------------------------------------

export interface ConflictDraft {
  id: string;
  characterId: string;
  userId: string;
  kind: "character" | "ability";
  /** What the person tried to save: a whole character, or one ability. */
  payload: unknown;
  /** The version they were editing, before the other save. */
  baseVersion: number;
  createdAt: string;
}

/** Keeps the most recent drafts per person and character. */
const DRAFTS_KEPT = 20;

export function saveConflictDraft(db: Db, d: Omit<ConflictDraft, "id" | "createdAt">, now: Date): ConflictDraft {
  const draft: ConflictDraft = { ...d, id: newId("draft"), createdAt: now.toISOString() };
  db.prepare("INSERT INTO conflict_drafts (id, character_id, user_id, kind, payload_json, base_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(draft.id, d.characterId, d.userId, d.kind, JSON.stringify(d.payload), d.baseVersion, draft.createdAt);
  db.prepare(
    `DELETE FROM conflict_drafts WHERE character_id = ? AND user_id = ? AND id NOT IN
       (SELECT id FROM conflict_drafts WHERE character_id = ? AND user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)`,
  ).run(d.characterId, d.userId, d.characterId, d.userId, DRAFTS_KEPT);
  return draft;
}

type DraftRow = { id: string; character_id: string; user_id: string; kind: "character" | "ability"; payload_json: string; base_version: number; created_at: string };
const toDraft = (r: DraftRow): ConflictDraft => ({
  id: r.id, characterId: r.character_id, userId: r.user_id, kind: r.kind,
  payload: JSON.parse(r.payload_json), baseVersion: r.base_version, createdAt: r.created_at,
});

export function conflictDrafts(db: Db, characterId: string, userId: string): ConflictDraft[] {
  return (db.prepare("SELECT * FROM conflict_drafts WHERE character_id = ? AND user_id = ? ORDER BY created_at DESC, rowid DESC")
    .all(characterId, userId) as DraftRow[]).map(toDraft);
}

export function deleteConflictDraft(db: Db, id: string, characterId: string, userId: string): boolean {
  return Number(db.prepare("DELETE FROM conflict_drafts WHERE id = ? AND character_id = ? AND user_id = ?").run(id, characterId, userId).changes) > 0;
}
