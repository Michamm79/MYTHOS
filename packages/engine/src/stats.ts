// Level-driven character math: ability scores, proficiency, HP and Resonance.
// Level sets the body and the fuel; it never touches ability dice, range or duration
// (that is mastery's job).
import { ABILITY_KEYS, type AbilityKey, type AbilityScores, type Character, type Ruleset } from "@mythos/rules-data";
import { dieFaces, rulesIndex } from "./lookup.js";

export const abilityModifier = (score: number): number => Math.floor((score - 10) / 2);

export function proficiencyBonus(level: number, rules: Ruleset): number {
  const pb = rules.progression.proficiencyBonus[clampLevel(level) - 1];
  if (pb === undefined) throw new Error(`no proficiency bonus for level ${level}`);
  return pb;
}

/** Highest level whose XP threshold has been reached. */
export function levelForXp(xp: number, rules: Ruleset): number {
  let level = 1;
  rules.progression.xpThresholds.forEach((threshold, i) => {
    if (xp >= threshold) level = i + 1;
  });
  return level;
}

/** XP needed for the next level, or null at the level cap. */
export function xpForNextLevel(level: number, rules: Ruleset): number | null {
  return rules.progression.xpThresholds[level] ?? null;
}

export const clampLevel = (level: number): number => Math.min(20, Math.max(1, Math.trunc(level)));

/** Total point-buy cost, or null when some score is not buyable. */
export function pointBuyCost(scores: AbilityScores, rules: Ruleset): number | null {
  let total = 0;
  for (const key of ABILITY_KEYS) {
    const cost = rules.creation.pointBuy.costs[String(scores[key])];
    if (cost === undefined) return null;
    total += cost;
  }
  return total;
}

/** One step in how a final ability score was reached, for display. */
export interface ScoreStep {
  source: string;
  increases: Partial<Record<AbilityKey, number>>;
}

/**
 * Final ability scores: base, then background, then origin feats, then level feats in level order.
 * Each step is capped (background at the creation max; feats at their own maxScore).
 * Over-cap increases are reported by validation; here they are simply capped.
 */
export function finalAbilityScores(character: Character, rules: Ruleset): { scores: AbilityScores; steps: ScoreStep[] } {
  const idx = rulesIndex(rules);
  const scores: AbilityScores = { ...character.baseScores };
  const steps: ScoreStep[] = [];
  const apply = (source: string, increases: Partial<Record<AbilityKey, number>>, cap: number) => {
    for (const key of ABILITY_KEYS) {
      const inc = increases[key] ?? 0;
      if (inc > 0) scores[key] = Math.min(cap, scores[key] + inc);
    }
    steps.push({ source, increases });
  };

  apply("background", character.backgroundIncreases, rules.creation.maxScore);
  const background = idx.backgrounds.get(character.backgroundId);
  const bgFeat = background ? idx.feats.get(background.originFeat) : undefined;
  if (bgFeat?.abilityIncrease) apply(`feat: ${bgFeat.name}`, character.backgroundFeat.abilityIncreases, bgFeat.abilityIncrease.maxScore);
  if (character.speciesOriginFeat) {
    const f = idx.feats.get(character.speciesOriginFeat.featId);
    if (f?.abilityIncrease) apply(`feat: ${f.name}`, character.speciesOriginFeat.abilityIncreases, f.abilityIncrease.maxScore);
  }
  for (const lf of [...character.levelFeats].sort((a, b) => a.level - b.level)) {
    const f = idx.feats.get(lf.featId);
    if (f?.abilityIncrease) apply(`level ${lf.level} feat: ${f.name}`, lf.abilityIncreases, f.abilityIncrease.maxScore);
  }
  return { scores, steps };
}

/** Fixed (average) HP per level after 1st: half the die + 1, as in SRD 5.2. */
export const averageHpPerLevel = (faces: number): number => faces / 2 + 1;

export interface HpBreakdown {
  max: number;
  firstLevel: number;
  laterLevels: number[];
  constitution: number;
  perLevelBonus: number;
  adjustment: number;
}

export function maxHitPoints(character: Character, rules: Ruleset, conScore?: number): HpBreakdown {
  const idx = rulesIndex(rules);
  const faces = dieFaces(character.hitDie);
  const con = abilityModifier(conScore ?? finalAbilityScores(character, rules).scores.con);
  const level = clampLevel(character.level);

  const perLevelBonus =
    (idx.species.get(character.speciesId)?.grants.hpPerLevel ?? 0) +
    character.levelFeats.reduce((sum, lf) => sum + (idx.feats.get(lf.featId)?.grants.hpPerLevel ?? 0), 0);

  // Each level gives at least 1 HP, even with a negative Con modifier.
  const firstLevel = Math.max(1, faces + con);
  const laterLevels: number[] = [];
  for (let lvl = 2; lvl <= level; lvl++) {
    const roll = character.hpRolls[lvl - 2];
    const base = roll === null || roll === undefined ? averageHpPerLevel(faces) : roll;
    laterLevels.push(Math.max(1, base + con));
  }
  const max =
    firstLevel + laterLevels.reduce((a, b) => a + b, 0) + perLevelBonus * level + character.maxHpAdjustment;
  return { max: Math.max(1, max), firstLevel, laterLevels, constitution: con, perLevelBonus, adjustment: character.maxHpAdjustment };
}

export interface RpBreakdown {
  max: number;
  base: number;
  fromLevel: number;
  hitDiePerk: number;
  bonus: number;
}

/** Max RP = base + perLevel × (level − 1) + hit-die perk (which may grow with level) + DM bonus. */
export function maxResonance(character: Character, rules: Ruleset): RpBreakdown {
  const r = rules.resonance;
  const fromLevel = r.perLevel * (clampLevel(character.level) - 1);
  const perks = rulesIndex(rules).hitDice.get(character.hitDie)?.perks;
  const growth = perks && perks.rpEveryLevels > 0 ? Math.floor((clampLevel(character.level) - 1) / perks.rpEveryLevels) : 0;
  const hitDiePerk = (perks?.rpBonus ?? 0) + growth;
  const max = Math.max(0, r.base + fromLevel + hitDiePerk + character.rpBonus);
  return { max, base: r.base, fromLevel, hitDiePerk, bonus: character.rpBonus };
}

/** RP regained on a short rest: ⅓ of max (per ruleset), rounded up. */
export function shortRestRpGain(maxRp: number, rules: Ruleset): number {
  const { numerator, denominator } = rules.resonance.shortRest;
  return Math.ceil((maxRp * numerator) / denominator);
}

/** RP after a short rest, never above max. */
export function rpAfterShortRest(currentRp: number, maxRp: number, rules: Ruleset): number {
  return Math.min(maxRp, currentRp + shortRestRpGain(maxRp, rules));
}

/** Attack bonus and save DC for an ability governed by a given score (8 + PB + mod for saves). */
export function resonanceNumbers(score: number, pb: number): { attackBonus: number; saveDc: number } {
  const mod = abilityModifier(score);
  return { attackBonus: pb + mod, saveDc: 8 + pb + mod };
}
