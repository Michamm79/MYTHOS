import core from "../data/core.json" with { type: "json" };
import skills from "../data/skills.json" with { type: "json" };
import species from "../data/species.json" with { type: "json" };
import backgrounds from "../data/backgrounds.json" with { type: "json" };
import feats from "../data/feats.json" with { type: "json" };
import hitDice from "../data/hit-dice.json" with { type: "json" };
import affinities from "../data/affinities.json" with { type: "json" };
import masteryStages from "../data/mastery-stages.json" with { type: "json" };
import { Ruleset, type Grants } from "./schemas.js";

export * from "./schemas.js";

/** Parses raw data into a Ruleset and checks that every cross-reference resolves. */
export function parseRuleset(raw: unknown): Ruleset {
  const ruleset = Ruleset.parse(raw);
  const problems = checkRulesetIntegrity(ruleset);
  if (problems.length > 0) {
    throw new Error(`Ruleset "${ruleset.id}" has broken references:\n- ${problems.join("\n- ")}`);
  }
  return ruleset;
}

/** Returns human-readable problems (empty when the ruleset is consistent). */
export function checkRulesetIntegrity(rs: Ruleset): string[] {
  const problems: string[] = [];
  const skillIds = new Set(rs.skills.map((s) => s.id));
  const featById = new Map(rs.feats.map((f) => [f.id, f]));

  const dupes = (label: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) problems.push(`duplicate ${label} id "${id}"`);
      seen.add(id);
    }
  };
  dupes("skill", rs.skills.map((s) => s.id));
  dupes("species", rs.species.map((s) => s.id));
  dupes("background", rs.backgrounds.map((b) => b.id));
  dupes("feat", rs.feats.map((f) => f.id));
  dupes("affinity", rs.affinities.map((a) => a.id));
  dupes("mastery stage", rs.masteryStages.map((m) => m.id));
  dupes("hit die", rs.hitDice.map((h) => h.die));

  const checkGrants = (owner: string, g: Grants) => {
    for (const s of g.skills) if (!skillIds.has(s)) problems.push(`${owner} grants unknown skill "${s}"`);
    for (const s of g.skillChoices?.from ?? [])
      if (!skillIds.has(s)) problems.push(`${owner} offers unknown skill "${s}"`);
  };
  for (const s of rs.species) checkGrants(`species "${s.id}"`, s.grants);
  for (const f of rs.feats) checkGrants(`feat "${f.id}"`, f.grants);
  for (const b of rs.backgrounds) {
    checkGrants(`background "${b.id}"`, b.grants);
    const feat = featById.get(b.originFeat);
    if (!feat) problems.push(`background "${b.id}" references unknown feat "${b.originFeat}"`);
    else if (feat.category !== "origin") problems.push(`background "${b.id}" feat "${feat.id}" is not an origin feat`);
  }
  for (const [score] of Object.entries(rs.creation.pointBuy.costs)) {
    if (!Number.isInteger(Number(score))) problems.push(`point-buy cost key "${score}" is not a number`);
  }
  return problems;
}

/** The built-in default ruleset, seeded from SRD 5.2 and the MYTHOS design docs. */
export function defaultRuleset(): Ruleset {
  return parseRuleset({
    ...core,
    skills,
    species,
    backgrounds,
    feats,
    hitDice,
    affinities,
    masteryStages,
  });
}
