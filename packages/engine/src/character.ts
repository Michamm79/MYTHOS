import {
  ABILITY_KEYS,
  type AbilityKey,
  type AbilityScores,
  type Character,
  type FeatCategory,
  type FeatDef,
  type OriginFeatPick,
  type Ruleset,
} from "@mythos/rules-data";
import { IssueList, type Issue } from "./issues.js";
import { dieFaces, rulesIndex } from "./lookup.js";
import { validatePower } from "./power.js";
import {
  abilityModifier,
  finalAbilityScores,
  levelForXp,
  maxHitPoints,
  maxResonance,
  pointBuyCost,
  proficiencyBonus,
  resonanceNumbers,
  xpForNextLevel,
  type HpBreakdown,
  type RpBreakdown,
  type ScoreStep,
} from "./stats.js";

type Increases = Partial<Record<AbilityKey, number>>;

/** A level at which the character must pick a feat, and what kinds are allowed there. */
export interface FeatSlot {
  level: number;
  kind: "general" | "epic-boon";
  allowed: FeatCategory[];
}

/** Classless MYTHOS: general slots take general or fighting-style feats; epic slots also allow those. */
export function featSlots(level: number, rules: Ruleset): FeatSlot[] {
  const slots: FeatSlot[] = [];
  for (const l of rules.progression.generalFeatLevels)
    if (l <= level) slots.push({ level: l, kind: "general", allowed: ["general", "fighting-style"] });
  for (const l of rules.progression.epicBoonLevels)
    if (l <= level) slots.push({ level: l, kind: "epic-boon", allowed: ["epic-boon", "general", "fighting-style"] });
  return slots.sort((a, b) => a.level - b.level);
}

/** How many skills the player picks from the general pool. */
export function skillPickCount(character: Character, rules: Ruleset): number {
  return rules.creation.skillPicks + (rulesIndex(rules).hitDice.get(character.hitDie)?.perks.extraSkillChoices ?? 0);
}

/** Every skill proficiency with where it came from. */
export function skillSources(character: Character, rules: Ruleset): { skill: string; source: string }[] {
  const idx = rulesIndex(rules);
  const out: { skill: string; source: string }[] = [];
  const bg = idx.backgrounds.get(character.backgroundId);
  const species = idx.species.get(character.speciesId);
  for (const s of bg?.grants.skills ?? []) out.push({ skill: s, source: `background: ${bg!.name}` });
  for (const s of species?.grants.skills ?? []) out.push({ skill: s, source: `species: ${species!.name}` });
  for (const s of character.speciesSkillChoices) out.push({ skill: s, source: `species: ${species?.name ?? "?"}` });
  const bgFeat = bg ? idx.feats.get(bg.originFeat) : undefined;
  for (const s of bgFeat?.grants.skills ?? []) out.push({ skill: s, source: `feat: ${bgFeat!.name}` });
  for (const s of character.backgroundFeat.skillChoices) out.push({ skill: s, source: `feat: ${bgFeat?.name ?? "?"}` });
  if (character.speciesOriginFeat) {
    const f = idx.feats.get(character.speciesOriginFeat.featId);
    for (const s of f?.grants.skills ?? []) out.push({ skill: s, source: `feat: ${f!.name}` });
    for (const s of character.speciesOriginFeat.skillChoices) out.push({ skill: s, source: `feat: ${f?.name ?? "?"}` });
  }
  for (const lf of character.levelFeats) {
    const f = idx.feats.get(lf.featId);
    for (const s of f?.grants.skills ?? []) out.push({ skill: s, source: `level ${lf.level} feat: ${f?.name}` });
    for (const s of lf.skillChoices) out.push({ skill: s, source: `level ${lf.level} feat: ${f?.name ?? "?"}` });
  }
  for (const s of character.skillProficiencies) out.push({ skill: s, source: "chosen" });
  return out;
}

const sum = (inc: Increases) => ABILITY_KEYS.reduce((t, k) => t + (inc[k] ?? 0), 0);
const nonZero = (inc: Increases) => ABILITY_KEYS.filter((k) => (inc[k] ?? 0) !== 0);

/** Checks a character against the ruleset. Errors must be fixed; warnings are for the DM's attention. */
export function validateCharacter(character: Character, rules: Ruleset): Issue[] {
  const idx = rulesIndex(rules);
  const issues = new IssueList();
  const c = rules.creation;

  // --- Species, background, hit die -------------------------------------------------------
  const species = idx.species.get(character.speciesId);
  if (!species) issues.error("species.unknown", "speciesId", `Unknown species "${character.speciesId}".`);
  else if (character.size && !species.sizes.includes(character.size))
    issues.error("species.size", "size", `${species.name} can be ${species.sizes.join(" or ")}, not ${character.size}.`);

  const background = idx.backgrounds.get(character.backgroundId);
  if (!background) issues.error("background.unknown", "backgroundId", `Unknown background "${character.backgroundId}".`);

  if (!idx.hitDice.has(character.hitDie))
    issues.error("hitDie.unknown", "hitDie", `Hit die ${character.hitDie} is not offered by these rules.`);

  // --- Ability score generation ------------------------------------------------------------
  const base = character.baseScores;
  const baseValues = ABILITY_KEYS.map((k) => base[k]);
  switch (character.abilityScoreMethod) {
    case "standard-array": {
      const want = [...c.standardArray].sort((a, b) => a - b).join(",");
      const got = [...baseValues].sort((a, b) => a - b).join(",");
      if (want !== got)
        issues.error("scores.standardArray", "baseScores", `Standard array must use exactly ${c.standardArray.join(", ")}.`);
      break;
    }
    case "point-buy": {
      const cost = pointBuyCost(base, rules);
      const buyable = Object.keys(c.pointBuy.costs).map(Number);
      if (cost === null)
        issues.error("scores.pointBuy.range", "baseScores", `Point-buy scores must be between ${Math.min(...buyable)} and ${Math.max(...buyable)}.`);
      else if (cost > c.pointBuy.budget)
        issues.error("scores.pointBuy.budget", "baseScores", `Point buy costs ${cost}, over the budget of ${c.pointBuy.budget}.`);
      else if (cost < c.pointBuy.budget)
        issues.warn("scores.pointBuy.unspent", "baseScores", `${c.pointBuy.budget - cost} point-buy points unspent.`);
      break;
    }
    case "rolled":
      for (const k of ABILITY_KEYS)
        if (base[k] < c.rolled.min || base[k] > c.rolled.max)
          issues.error("scores.rolled.range", `baseScores.${k}`, `Rolled scores must be ${c.rolled.min}–${c.rolled.max}.`);
      break;
    case "manual":
      issues.warn("scores.manual", "baseScores", "Scores were entered manually; the DM should confirm them.");
      for (const k of ABILITY_KEYS)
        if (base[k] < 1 || base[k] > 30) issues.error("scores.manual.range", `baseScores.${k}`, "Scores must be 1–30.");
      break;
  }

  // --- Background ability increases (+2/+1 or +1/+1/+1) ----------------------------------------
  if (background) {
    const inc = character.backgroundIncreases;
    const used = nonZero(inc);
    const pattern = used.map((k) => inc[k]).sort().join(",");
    if (used.some((k) => !background.abilityOptions.includes(k)))
      issues.error("background.increases.options", "backgroundIncreases",
        `${background.name} increases must go to ${background.abilityOptions.map((k) => k.toUpperCase()).join(", ")}.`);
    if (pattern !== "1,2" && pattern !== "1,1,1")
      issues.error("background.increases.pattern", "backgroundIncreases", "Background increases must be +2/+1 or +1/+1/+1.");
    for (const k of used)
      if (base[k] + (inc[k] ?? 0) > c.maxScore)
        issues.error("background.increases.cap", `backgroundIncreases.${k}`, `${k.toUpperCase()} would exceed ${c.maxScore}.`);
  }

  // --- Origin feats -----------------------------------------------------------------------------
  const takenFeats: { feat: FeatDef; path: string }[] = [];
  const bgFeat = background ? idx.feats.get(background.originFeat) : undefined;
  if (bgFeat) {
    checkFeatChoices(bgFeat, character.backgroundFeat, "backgroundFeat", issues);
    takenFeats.push({ feat: bgFeat, path: "backgroundFeat" });
  }
  if (species?.grants.originFeatChoice) {
    if (!character.speciesOriginFeat)
      issues.error("species.originFeat.missing", "speciesOriginFeat", `${species.name} gets an origin feat; choose one.`);
    else {
      const f = idx.feats.get(character.speciesOriginFeat.featId);
      if (!f) issues.error("feat.unknown", "speciesOriginFeat.featId", `Unknown feat "${character.speciesOriginFeat.featId}".`);
      else if (f.category !== "origin")
        issues.error("species.originFeat.category", "speciesOriginFeat.featId", `${f.name} is not an origin feat.`);
      else {
        checkFeatChoices(f, character.speciesOriginFeat, "speciesOriginFeat", issues);
        takenFeats.push({ feat: f, path: "speciesOriginFeat" });
      }
    }
  } else if (character.speciesOriginFeat) {
    issues.error("species.originFeat.notAllowed", "speciesOriginFeat", `${species?.name ?? "This species"} does not grant an origin feat.`);
  }

  // --- Species skill choices ----------------------------------------------------------------------
  const speciesChoice = species?.grants.skillChoices;
  const wantSpecies = speciesChoice?.count ?? 0;
  if (species && character.speciesSkillChoices.length !== wantSpecies)
    issues.error("species.skills.count", "speciesSkillChoices", `${species.name} chooses ${wantSpecies} skill(s); ${character.speciesSkillChoices.length} chosen.`);
  for (const s of character.speciesSkillChoices)
    if (speciesChoice?.from && !speciesChoice.from.includes(s))
      issues.error("species.skills.option", "speciesSkillChoices", `${species?.name} can't choose "${s}".`);

  // --- Saving throws --------------------------------------------------------------------------------
  const saves = character.savingThrowProficiencies;
  if (new Set(saves).size !== saves.length)
    issues.error("saves.duplicate", "savingThrowProficiencies", "A saving throw is listed twice.");
  if (saves.length !== c.savingThrowPicks)
    issues.error("saves.count", "savingThrowProficiencies", `Choose ${c.savingThrowPicks} saving throws (${saves.length} chosen).`);

  // --- Skills ----------------------------------------------------------------------------------------
  const wantSkills = skillPickCount(character, rules);
  if (character.skillProficiencies.length !== wantSkills)
    issues.error("skills.count", "skillProficiencies", `Choose ${wantSkills} skills (${character.skillProficiencies.length} chosen).`);
  const seen = new Map<string, string>();
  for (const { skill, source } of skillSources(character, rules)) {
    if (!idx.skills.has(skill)) issues.error("skills.unknown", "skills", `Unknown skill "${skill}" (${source}).`);
    const prior = seen.get(skill);
    if (prior)
      issues.error("skills.duplicate", "skills", `${idx.skills.get(skill)?.name ?? skill} is granted twice (${prior}; ${source}). Pick a different skill.`);
    else seen.set(skill, source);
  }

  // --- Level feats ---------------------------------------------------------------------------------------
  const slots = featSlots(character.level, rules);
  const slotLevels = new Set(slots.map((s) => s.level));
  const running: AbilityScores = { ...base };
  for (const k of ABILITY_KEYS) running[k] = Math.min(c.maxScore, running[k] + (character.backgroundIncreases[k] ?? 0));
  for (const { feat, path } of takenFeats) {
    const inc = path === "backgroundFeat" ? character.backgroundFeat.abilityIncreases : character.speciesOriginFeat?.abilityIncreases ?? {};
    for (const k of ABILITY_KEYS) running[k] = Math.min(feat.abilityIncrease?.maxScore ?? c.maxScore, running[k] + (inc[k] ?? 0));
  }
  for (const slot of slots) {
    const picks = character.levelFeats.filter((lf) => lf.level === slot.level);
    if (picks.length === 0)
      issues.error("feats.slot.empty", `levelFeats@${slot.level}`, `Level ${slot.level} feat not chosen yet.`);
    if (picks.length > 1)
      issues.error("feats.slot.multiple", `levelFeats@${slot.level}`, `Only one feat can be taken at level ${slot.level}.`);
  }
  [...character.levelFeats]
    .sort((a, b) => a.level - b.level)
    .forEach((lf) => {
      const path = `levelFeats@${lf.level}`;
      if (!slotLevels.has(lf.level)) {
        issues.error("feats.slot.none", path, `There is no feat slot at level ${lf.level} for a level ${character.level} character.`);
        return;
      }
      const feat = idx.feats.get(lf.featId);
      if (!feat) {
        issues.error("feat.unknown", `${path}.featId`, `Unknown feat "${lf.featId}".`);
        return;
      }
      const slot = slots.find((s) => s.level === lf.level)!;
      if (!slot.allowed.includes(feat.category))
        issues.error("feats.slot.category", path, `${feat.name} (${feat.category}) can't fill a ${slot.kind} slot.`);
      const pre = feat.prerequisite;
      if (pre.minLevel && lf.level < pre.minLevel)
        issues.error("feats.prereq.level", path, `${feat.name} requires level ${pre.minLevel}.`);
      if (pre.anyAbilityAtLeast && !pre.anyAbilityAtLeast.abilities.some((k) => running[k] >= pre.anyAbilityAtLeast!.minScore))
        issues.error("feats.prereq.ability", path,
          `${feat.name} requires ${pre.anyAbilityAtLeast.abilities.map((k) => k.toUpperCase()).join(" or ")} ${pre.anyAbilityAtLeast.minScore}+.`);
      checkFeatChoices(feat, lf, path, issues, running);
      for (const k of ABILITY_KEYS)
        running[k] = Math.min(feat.abilityIncrease?.maxScore ?? c.maxScore, running[k] + (lf.abilityIncreases[k] ?? 0));
      takenFeats.push({ feat, path });
    });

  const counts = new Map<string, number>();
  for (const { feat, path } of takenFeats) {
    const n = (counts.get(feat.id) ?? 0) + 1;
    counts.set(feat.id, n);
    if (n > 1 && !feat.repeatable) issues.error("feats.repeat", path, `${feat.name} can only be taken once.`);
  }

  // --- HP rolls ---------------------------------------------------------------------------------------------
  const faces = dieFaces(character.hitDie);
  if (character.hpRolls.length > character.level - 1)
    issues.error("hp.rolls.extra", "hpRolls", `Only ${character.level - 1} HP roll(s) apply at level ${character.level}.`);
  character.hpRolls.forEach((r, i) => {
    if (r !== null && (r < 1 || r > faces))
      issues.error("hp.rolls.range", `hpRolls[${i}]`, `Level ${i + 2} HP roll must be 1–${faces} on a ${character.hitDie}.`);
  });

  // --- Affinities, XP ----------------------------------------------------------------------------------------
  for (const a of character.affinityIds) {
    const def = idx.affinities.get(a);
    if (!def) issues.error("affinity.unknown", "affinityIds", `Unknown affinity "${a}". Propose it for the DM to approve.`);
    else if (def.status === "pending")
      issues.warn("affinity.pending", "affinityIds", `"${def.name}" is waiting for DM approval.`);
  }
  if (character.affinityIds.length === 0) issues.warn("affinity.none", "affinityIds", "No affinity chosen yet.");

  // --- Powers, abilities, mutations ------------------------------------------------------------
  const dupeIds = (label: string, path: string, ids: string[]) => {
    const seenIds = new Set<string>();
    for (const id of ids) {
      if (seenIds.has(id)) issues.error(`${label}.duplicate`, path, `Two ${label}s share the id "${id}".`);
      seenIds.add(id);
    }
  };
  dupeIds("power", "powers", character.powers.map((p) => p.id));
  dupeIds("ability", "abilities", character.abilities.map((a) => a.id));
  dupeIds("mutation", "mutations", character.mutations.map((m) => m.id));
  for (const p of character.powers) issues.items.push(...validatePower(p, character, rules));
  const powerIds = new Set(character.powers.map((p) => p.id));
  for (const a of character.abilities)
    if (!powerIds.has(a.powerId))
      issues.error("ability.power.unknown", `abilities[${a.id}].powerId`, `"${a.name}" belongs to unknown power "${a.powerId}".`);

  if (character.xp !== undefined) {
    const xpLevel = levelForXp(character.xp, rules);
    if (xpLevel > character.level)
      issues.warn("xp.levelUp", "xp", `${character.xp} XP is enough for level ${xpLevel}; ready to level up.`);
    else if (xpLevel < character.level)
      issues.warn("xp.behind", "xp", `${character.xp} XP is normally level ${xpLevel}, but the character is level ${character.level}.`);
  }

  return issues.items;
}

function checkFeatChoices(
  feat: FeatDef,
  pick: Pick<OriginFeatPick, "abilityIncreases" | "skillChoices">,
  path: string,
  issues: IssueList,
  scoresBefore?: AbilityScores,
): void {
  const inc = pick.abilityIncreases;
  const spec = feat.abilityIncrease;
  if (!spec) {
    if (nonZero(inc).length > 0)
      issues.error("feat.increases.notAllowed", `${path}.abilityIncreases`, `${feat.name} gives no ability increase.`);
  } else {
    if (sum(inc) !== spec.total)
      issues.error("feat.increases.total", `${path}.abilityIncreases`, `${feat.name} gives +${spec.total} total (${sum(inc)} assigned).`);
    for (const k of nonZero(inc)) {
      const v = inc[k] ?? 0;
      if (!spec.options.includes(k))
        issues.error("feat.increases.option", `${path}.abilityIncreases.${k}`, `${feat.name} can't increase ${k.toUpperCase()}.`);
      if (v < 0 || v > spec.maxPerAbility)
        issues.error("feat.increases.perAbility", `${path}.abilityIncreases.${k}`, `${feat.name} gives at most +${spec.maxPerAbility} to one ability.`);
      if (scoresBefore && scoresBefore[k] + v > spec.maxScore)
        issues.error("feat.increases.cap", `${path}.abilityIncreases.${k}`, `${k.toUpperCase()} would exceed ${spec.maxScore}.`);
    }
  }
  const want = feat.grants.skillChoices?.count ?? 0;
  if (pick.skillChoices.length !== want)
    issues.error("feat.skills.count", `${path}.skillChoices`, `${feat.name} chooses ${want} skill(s); ${pick.skillChoices.length} chosen.`);
  const from = feat.grants.skillChoices?.from;
  for (const s of pick.skillChoices)
    if (from && !from.includes(s)) issues.error("feat.skills.option", `${path}.skillChoices`, `${feat.name} can't choose "${s}".`);
}

// ---------------------------------------------------------------------------------------------------------------
// Derived character sheet
// ---------------------------------------------------------------------------------------------------------------

export interface CharacterSheet {
  name: string;
  level: number;
  proficiencyBonus: number;
  xpForNextLevel: number | null;
  abilityScores: AbilityScores;
  abilityModifiers: Record<AbilityKey, number>;
  scoreSteps: ScoreStep[];
  savingThrows: Record<AbilityKey, { modifier: number; proficient: boolean }>;
  skills: { id: string; name: string; ability: AbilityKey; modifier: number; proficient: boolean; source?: string }[];
  hitPoints: HpBreakdown;
  resonance: RpBreakdown;
  hitDie: string;
  armorClass: number;
  initiative: number;
  passivePerception: number;
  speed: number;
  darkvision: number;
  size: string;
  /** Attack bonus and save DC for an ability governed by each score. */
  resonanceByAbility: Record<AbilityKey, { attackBonus: number; saveDc: number }>;
  feats: { name: string; source: string; summary: string }[];
  issues: Issue[];
}

export function deriveCharacterSheet(character: Character, rules: Ruleset): CharacterSheet {
  const idx = rulesIndex(rules);
  const { scores, steps } = finalAbilityScores(character, rules);
  const pb = proficiencyBonus(character.level, rules);
  const mods = Object.fromEntries(ABILITY_KEYS.map((k) => [k, abilityModifier(scores[k])])) as Record<AbilityKey, number>;

  const species = idx.species.get(character.speciesId);
  const background = idx.backgrounds.get(character.backgroundId);

  const feats: CharacterSheet["feats"] = [];
  const bgFeat = background ? idx.feats.get(background.originFeat) : undefined;
  if (bgFeat) feats.push({ name: bgFeat.name, source: `background: ${background!.name}`, summary: bgFeat.summary });
  const spFeat = character.speciesOriginFeat ? idx.feats.get(character.speciesOriginFeat.featId) : undefined;
  if (spFeat) feats.push({ name: spFeat.name, source: `species: ${species?.name}`, summary: spFeat.summary });
  for (const lf of [...character.levelFeats].sort((a, b) => a.level - b.level)) {
    const f = idx.feats.get(lf.featId);
    if (f) feats.push({ name: f.name, source: `level ${lf.level}`, summary: f.summary });
  }
  const allGrants = [species?.grants, bgFeat?.grants, spFeat?.grants, ...character.levelFeats.map((lf) => idx.feats.get(lf.featId)?.grants)];
  const acFromGrants = allGrants.reduce((t, g) => t + (g?.acBonus ?? 0), 0);
  const initiativeProf = allGrants.some((g) => g?.initiativeProficiency);

  const proficientSkills = new Map(skillSources(character, rules).map((s) => [s.skill, s.source]));
  const skills = rules.skills.map((s) => {
    const proficient = proficientSkills.has(s.id);
    return {
      id: s.id,
      name: s.name,
      ability: s.ability,
      modifier: mods[s.ability] + (proficient ? pb : 0),
      proficient,
      ...(proficient ? { source: proficientSkills.get(s.id)! } : {}),
    };
  });

  const savingThrows = Object.fromEntries(
    ABILITY_KEYS.map((k) => {
      const proficient = character.savingThrowProficiencies.includes(k);
      return [k, { modifier: mods[k] + (proficient ? pb : 0), proficient }];
    }),
  ) as CharacterSheet["savingThrows"];

  const perception = skills.find((s) => s.id === "perception");

  return {
    name: character.name,
    level: character.level,
    proficiencyBonus: pb,
    xpForNextLevel: xpForNextLevel(character.level, rules),
    abilityScores: scores,
    abilityModifiers: mods,
    scoreSteps: steps,
    savingThrows,
    skills,
    hitPoints: maxHitPoints(character, rules, scores.con),
    resonance: maxResonance(character, rules),
    hitDie: character.hitDie,
    armorClass: 10 + mods.dex + acFromGrants + character.acBonus,
    initiative: mods.dex + (initiativeProf ? pb : 0),
    passivePerception: 10 + (perception?.modifier ?? mods.wis),
    speed: species?.speed ?? 30,
    darkvision: species?.darkvision ?? 0,
    size: character.size ?? species?.sizes[0] ?? "Medium",
    resonanceByAbility: Object.fromEntries(ABILITY_KEYS.map((k) => [k, resonanceNumbers(scores[k], pb)])) as CharacterSheet["resonanceByAbility"],
    feats,
    issues: validateCharacter(character, rules),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Level-up preview
// ---------------------------------------------------------------------------------------------------------------

export interface LevelUpPreview {
  fromLevel: number;
  toLevel: number;
  /** HP gained if the player takes the fixed average (they may roll instead). */
  hpGainAverage: number;
  hpRollRange: [number, number];
  rpGain: number;
  proficiencyBonus: { from: number; to: number };
  newFeatSlot: FeatSlot | null;
  xpRequired: number | null;
}

/** What the next level brings, or null at level 20. Mastery is unaffected: only the DM promotes mastery. */
export function previewLevelUp(character: Character, rules: Ruleset): LevelUpPreview | null {
  if (character.level >= 20) return null;
  const to = character.level + 1;
  const next: Character = { ...character, level: to };
  const hpNow = maxHitPoints(character, rules).max;
  const hpNext = maxHitPoints(next, rules).max;
  const faces = dieFaces(character.hitDie);
  const con = abilityModifier(finalAbilityScores(character, rules).scores.con);
  const perLevel = maxHitPoints(character, rules).perLevelBonus;
  return {
    fromLevel: character.level,
    toLevel: to,
    hpGainAverage: hpNext - hpNow,
    hpRollRange: [Math.max(1, 1 + con) + perLevel, Math.max(1, faces + con) + perLevel],
    rpGain: maxResonance(next, rules).max - maxResonance(character, rules).max,
    proficiencyBonus: { from: proficiencyBonus(character.level, rules), to: proficiencyBonus(to, rules) },
    newFeatSlot: featSlots(to, rules).find((s) => s.level === to) ?? null,
    xpRequired: rules.progression.xpThresholds[to - 1] ?? null,
  };
}
