// Shapes the server returns (mirrors apps/server/src/app.ts).
import type { Character, CharacterState, Ruleset } from "@mythos/rules-data";
import type { CharacterSheet, Issue, LevelUpPreview, TraitStatus, AbilityCheck } from "@mythos/engine";

export interface User { id: string; username: string }
export type Role = "dm" | "player";
export interface CampaignSummary { id: string; name: string; role: Role; joinCode?: string }
export interface CampaignDetail {
  campaign: CampaignSummary & { customRules: boolean };
  members: { userId: string; username: string; role: Role }[];
  characters: {
    id: string; name: string; level: number; ownerId: string; mine: boolean; speciesId: string;
    powers: { id: string; name: string; stage: string }[]; pendingAbilities: number; errors: number;
  }[];
}
export interface Kept { path: string; reason: string }
export interface CharacterView {
  id: string;
  campaignId: string;
  ownerId: string;
  version: number;
  updatedAt: string;
  canEdit: boolean;
  isDm: boolean;
  character: Character;
  state: CharacterState;
  sheet: CharacterSheet;
  issues: Issue[];
  levelUp: LevelUpPreview | null;
  traitStatuses: TraitStatus[];
  abilityChecks: Record<string, Pick<AbilityCheck, "adjustments" | "issues" | "limits" | "minimumCosts" | "cast" | "usesPerFullPool" | "ceilingSource"> | null>;
  kept?: Kept[];
}
export interface ActionResponse { state: CharacterState; events: { kind: string; message: string }[]; details: Record<string, unknown>; traitStatuses: TraitStatus[] }
export interface HistoryEntry { id: number; kind: string; message: string; at: string; userId: string | null }
export interface ConflictDraft { id: string; kind: "character" | "ability"; payload: any; baseVersion: number; createdAt: string }
export type { Ruleset };
