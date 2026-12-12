import type { BackgroundDef, Die, FeatDef, HitDieOption, Ruleset, SkillDef, SpeciesDef } from "@mythos/rules-data";

/** Fast id lookups over a ruleset. */
export class RulesIndex {
  readonly species: Map<string, SpeciesDef>;
  readonly backgrounds: Map<string, BackgroundDef>;
  readonly feats: Map<string, FeatDef>;
  readonly skills: Map<string, SkillDef>;
  readonly hitDice: Map<Die, HitDieOption>;
  readonly affinityIds: Set<string>;

  constructor(readonly rules: Ruleset) {
    this.species = new Map(rules.species.map((s) => [s.id, s]));
    this.backgrounds = new Map(rules.backgrounds.map((b) => [b.id, b]));
    this.feats = new Map(rules.feats.map((f) => [f.id, f]));
    this.skills = new Map(rules.skills.map((s) => [s.id, s]));
    this.hitDice = new Map(rules.hitDice.map((h) => [h.die, h]));
    this.affinityIds = new Set(rules.affinities.map((a) => a.id));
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
