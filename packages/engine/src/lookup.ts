import type {
  AffinityDef, BackgroundDef, CategoryProfile, Die, FeatDef, HitDieOption, MasteryStageDef, Ruleset, SkillDef, SpeciesDef,
} from "@mythos/rules-data";
import { DIE_SIZES } from "@mythos/rules-data";

/** Fast id lookups over a ruleset. */
export class RulesIndex {
  readonly species: Map<string, SpeciesDef>;
  readonly backgrounds: Map<string, BackgroundDef>;
  readonly feats: Map<string, FeatDef>;
  readonly skills: Map<string, SkillDef>;
  readonly hitDice: Map<Die, HitDieOption>;
  readonly affinities: Map<string, AffinityDef>;
  readonly categories: Map<string, CategoryProfile>;
  readonly stages: Map<string, MasteryStageDef>;
  /** Stage ids sorted from lowest to highest. */
  readonly stageOrder: string[];

  constructor(readonly rules: Ruleset) {
    this.species = new Map(rules.species.map((s) => [s.id, s]));
    this.backgrounds = new Map(rules.backgrounds.map((b) => [b.id, b]));
    this.feats = new Map(rules.feats.map((f) => [f.id, f]));
    this.skills = new Map(rules.skills.map((s) => [s.id, s]));
    this.hitDice = new Map(rules.hitDice.map((h) => [h.die, h]));
    this.affinities = new Map(rules.affinities.map((a) => [a.id, a]));
    this.categories = new Map(rules.abilityRules.categories.map((c) => [c.id, c]));
    this.stages = new Map(rules.masteryStages.map((m) => [m.id, m]));
    this.stageOrder = [...rules.masteryStages].sort((a, b) => a.order - b.order).map((m) => m.id);
  }
}

const indexCache = new WeakMap<Ruleset, RulesIndex>();
export function rulesIndex(rules: Ruleset): RulesIndex {
  let idx = indexCache.get(rules);
  if (!idx) {
    idx = new RulesIndex(rules);
    indexCache.set(rules, idx);
  }
  return idx;
}

/** Number of faces on a die, e.g. "d8" → 8. */
export const dieFaces = (die: Die): number => Number(die.slice(1));

/** Position of a die in d4 < d6 < d8 < d10 < d12. */
export const dieStep = (die: Die): number => DIE_SIZES.indexOf(die);

/** Moves a die up or down by `steps`, staying within d4–d12. */
export function shiftDie(die: Die, steps: number): Die {
  const i = Math.min(DIE_SIZES.length - 1, Math.max(0, dieStep(die) + steps));
  return DIE_SIZES[i]!;
}
