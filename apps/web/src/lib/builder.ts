// Pure helpers for building a character in the wizard. The engine decides validity; these only
// shape the draft and work out which choices a step needs.
import { ABILITY_KEYS, Character, type AbilityKey, type Ruleset } from "@mythos/rules-data";
import { rulesIndex, validateCharacter, type Issue } from "@mythos/engine";

export const ABILITY_NAMES: Record<AbilityKey, string> = {
  str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma",
};

/** The draft the wizard edits: a character input without an id. */
export type Draft = Omit<Character, "id">;

export function newDraft(rules: Ruleset): Draft {
  const species = rules.species[0]!;
  const background = rules.backgrounds[0]!;
  return {
    name: "",
    level: 1,
    speciesId: species.id,
    size: species.sizes.length === 1 ? species.sizes[0] : undefined,
    speciesSkillChoices: [],
    backgroundId: background.id,
    backgroundIncreases: {},
    backgroundFeat: { abilityIncreases: {}, skillChoices: [] },
    abilityScoreMethod: "standard-array",
    baseScores: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
    hitDie: "d8",
    hpRolls: [],
    savingThrowProficiencies: [],
    skillProficiencies: [],
    levelFeats: [],
    academyGear: false,
    affinityIds: [],
    rpBonus: 0,
    maxHpAdjustment: 0,
    acBonus: 0,
    notes: "",
    powers: [],
    abilities: [],
    mutations: [],
  };
}

/** A full character for checking (the server assigns the real id). */
export const asCharacter = (d: Draft): Character => Character.parse({ ...d, id: "draft", name: d.name || "Unnamed" });

export function draftIssues(d: Draft, rules: Ruleset): Issue[] {
  try {
    return validateCharacter(asCharacter(d), rules);
  } catch (e) {
    return [{ severity: "error", code: "draft.invalid", path: "", message: e instanceof Error ? e.message : String(e) }];
  }
}

/** Which wizard step each issue belongs to, by its path. */
export type StepId = "basics" | "species" | "background" | "scores" | "body" | "proficiencies" | "magic" | "review";
export function stepForIssue(i: Issue): StepId {
  const p = i.path;
  if (p.startsWith("species") || p === "size") return "species";
  if (p.startsWith("background")) return "background";
  if (p.startsWith("baseScores")) return "scores";
  if (p.startsWith("hitDie") || p.startsWith("hpRolls")) return "body";
  if (p.startsWith("savingThrow") || p.startsWith("skill")) return "proficiencies";
  if (p.startsWith("affinit") || p.startsWith("powers") || p.startsWith("abilities")) return "magic";
  return "review";
}

/** Standard array: which value each ability holds, or null if not yet assigned. */
export function standardArrayAssignment(d: Draft, rules: Ruleset): Record<AbilityKey, number | null> {
  const pool = [...rules.creation.standardArray];
  const out = {} as Record<AbilityKey, number | null>;
  for (const k of ABILITY_KEYS) {
    const i = pool.indexOf(d.baseScores[k]);
    if (i >= 0) {
      out[k] = d.baseScores[k];
      pool.splice(i, 1);
    } else out[k] = null;
  }
  return out;
}

/** Background increases as a pattern: "2-1" (+2/+1) or "1-1-1". */
export function increasePattern(inc: Partial<Record<AbilityKey, number>>): "2-1" | "1-1-1" {
  return Object.values(inc).some((v) => v === 2) ? "2-1" : Object.keys(inc).length === 3 ? "1-1-1" : "2-1";
}

export function setPlusTwoPlusOne(options: AbilityKey[], two: AbilityKey, one: AbilityKey): Partial<Record<AbilityKey, number>> {
  if (two === one || !options.includes(two) || !options.includes(one)) return {};
  return { [two]: 2, [one]: 1 };
}

export const evenSpread = (options: AbilityKey[]): Partial<Record<AbilityKey, number>> =>
  Object.fromEntries(options.map((k) => [k, 1]));

/** Skills granted outright by species, background and feats: shown as already known. */
export function fixedSkills(d: Draft, rules: Ruleset): string[] {
  const idx = rulesIndex(rules);
  const out = new Set<string>();
  idx.species.get(d.speciesId)?.grants.skills.forEach((s) => out.add(s));
  const bg = idx.backgrounds.get(d.backgroundId);
  bg?.grants.skills.forEach((s) => out.add(s));
  d.speciesSkillChoices.forEach((s) => out.add(s));
  d.backgroundFeat.skillChoices.forEach((s) => out.add(s));
  d.speciesOriginFeat?.skillChoices.forEach((s) => out.add(s));
  return [...out];
}

export const slugify = (s: string, fallback: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || fallback;
