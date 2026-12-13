import type { Character, CharacterState, Ruleset } from "@mythos/rules-data";
import { maxHitPoints, maxResonance } from "./stats.js";

/** Max HP from level, Con, species, feats and DM adjustments, before any losses. */
export const normalMaxHp = (character: Character, rules: Ruleset): number => maxHitPoints(character, rules).max;

/** Max HP right now, after permanent attrition and losses since the last long rest. */
export function effectiveMaxHp(character: Character, state: CharacterState, rules: Ruleset): number {
  return Math.max(1, normalMaxHp(character, rules) - state.permanentMaxHpLoss - state.maxHpLostSinceRest);
}

export const maxRp = (character: Character, rules: Ruleset): number => maxResonance(character, rules).max;

export interface StateEvent {
  kind: string;
  message: string;
}
