// Builds what the AI sees: fixed MYTHOS principles (cacheable) plus this power's current limits,
// worked out by the rules engine so the AI aims at the right numbers. The engine still has the last word.
import type { Ability, CategoryProfile, Character, Power, Ruleset } from "@mythos/rules-data";
import {
  abilityModifier,
  componentLimits,
  finalAbilityScores,
  maxResonance,
  powerCeiling,
  rulesIndex,
  stageIndex,
  stageName,
} from "@mythos/engine";

export const SYSTEM_PROMPT = `You turn a player's plain-language description of a magical ability into a structured, game-ready ability for MYTHOS, the magic system of a homebrew D&D 5e (SRD 5.2) campaign set in Enchala.

Core principle: the system limits how strong an ability can be, never what kind of thing it can be. Interpret the player's idea faithfully and generously. Never reject an idea because of its kind; if it is ambitious, scale its numbers, duration, range or cost down to what the power's current mastery allows, and say so in your reasoning.

How to build the ability:
- Split it into components when it does more than one thing (e.g. damage plus a slow). Each component has one effect type from the list you are given. Use a new short id only if none fits; the DM will review it.
- Stay within the limits given for each effect type. A separate rules engine will clamp anything above them, so aiming over the limits only produces corrections.
- Dice: use them for damage, healing, and rolled bonuses. Effect types marked "no dice" never roll.
- Ranges, areas and speeds are in feet, in multiples of 5. Durations are instant, a number of rounds, concentration, or until the end of the battle.
- Potency: minor (small, local), moderate (clear tactical effect), major (battle-shaping), abstract (acts on intangible things such as lies, fear or memory). Only use tiers the stage allows.
- Persistent abilities (e.g. a summoned weapon that stays) roll a single die; basic attacks with them are free.
- Pick the governing ability score that fits how the power is used.
- RP cost: price each way of using it at least at the minimum formula given. Price higher only when the effect is unusually strong for its numbers.
- Upgrades are optional extra RP a player can spend when casting (e.g. +1 die for 1 RP); include them only when they fit naturally.
- Put rule text that does not fit the fields (what happens on a miss, interactions, limits) in specialRules.
- Ask the player a question only when the description is genuinely ambiguous about what the ability does; otherwise leave questionsForPlayer empty.
- Put anything that needs the DM's judgment in notesForDm.

Write names and text in a style that fits the player's description. Keep reasoning short and concrete.`;

export interface PromptInput {
  character: Character;
  power: Power;
  rules: Ruleset;
  /** The player's own words. */
  description: string;
  look?: string;
  expectedResult?: string;
  /** When growing an existing ability after an evolution or promotion. */
  existing?: Ability;
}

function categoryLine(cat: CategoryProfile, input: PromptInput): string {
  const { power, rules, character } = input;
  if (cat.minStage && stageIndex(power.masteryStage, rules) < stageIndex(cat.minStage, rules))
    return `- ${cat.id} (${cat.name}): not available until ${stageName(cat.minStage, rules)}.`;
  const ctx = { character, power, rules };
  const near = componentLimits({ category: cat.id, summary: "", delivery: "automatic", range: { kind: "touch", feet: 0 }, targets: 1, potency: "minor", overrideCeilings: false }, cat, { persistent: false }, ctx);
  const far = componentLimits({ category: cat.id, summary: "", delivery: "automatic", range: { kind: "ranged", feet: 30 }, targets: 1, potency: "minor", overrideCeilings: false }, cat, { persistent: false }, ctx);
  const dice = !near.usesDice
    ? "no dice"
    : `up to ${near.maxDice}${near.dieCap}${far.dieCap !== near.dieCap ? ` (${far.maxDice}${far.dieCap} at range)` : ""}`;
  const extras = [
    cat.rpCostModifier ? `cost ${cat.rpCostModifier > 0 ? "+" : ""}${cat.rpCostModifier} RP` : "",
    cat.alwaysDmReview ? "always reviewed by the DM" : "",
  ].filter(Boolean);
  return `- ${cat.id} (${cat.name}): ${cat.description} Limits: ${dice}; range ${near.rangeFeet} ft; up to ${near.targets} target(s)${extras.length ? `; ${extras.join("; ")}` : ""}.`;
}

/** The per-request context: character, power, current limits, and the player's description. */
export function buildUserPrompt(input: PromptInput): string {
  const { character, power, rules } = input;
  const idx = rulesIndex(rules);
  const { ceiling, source } = powerCeiling(power, rules);
  const scores = finalAbilityScores(character, rules).scores;
  const mods = Object.entries(scores).map(([k, v]) => `${k.toUpperCase()} ${v} (${abilityModifier(v) >= 0 ? "+" : ""}${abilityModifier(v)})`).join(", ");
  const affinity = idx.affinities.get(power.affinityId);
  const c = rules.abilityRules.costs;
  const potency = Object.entries(ceiling.potency).map(([tier, access]) => `${tier}: ${access}`).join(", ");
  const others = character.abilities.filter((a) => a.id !== input.existing?.id).map((a) => `${a.name} (${a.components.map((x) => x.category).join(", ")})`);

  const lines = [
    "## Character",
    `${character.name}, level ${character.level}. ${mods}. Max RP ${maxResonance(character, rules).max}. Academy gear: ${character.academyGear ? "yes" : "no"}.`,
    "",
    "## Power",
    `${power.name}: ${affinity ? `${affinity.name} affinity. ${affinity.description}` : power.affinityId}${power.description ? ` ${power.description}` : ""}`,
    `Mastery stage: ${stageName(power.masteryStage, rules)} (limits from: ${source}).`,
    others.length ? `Other abilities: ${others.join("; ")}.` : "No other abilities yet.",
    "",
    "## Limits at this stage",
    `Areas up to ${ceiling.areaFeet} ft. Movement speed or teleport distance up to ${ceiling.speedFeet} ft. Timed durations up to ${ceiling.durationRounds} rounds. Flat bonuses or penalties up to ${ceiling.magnitude}.`,
    `Potency: ${potency}.`,
    "Effect types:",
    ...rules.abilityRules.categories.map((cat) => categoryLine(cat, input)),
    "",
    "## Minimum RP cost",
    `${c.base} + ${c.perExtraDie} per die after the first + ${c.perDieStep} per die size above ${c.dieStepBaseline}` +
      ` + ${c.persistent} if persistent + action surcharge (${Object.entries(c.actionSurcharge).map(([k, v]) => `${k} ${v}`).join(", ")})` +
      ` + potency surcharge (${Object.entries(c.potencySurcharge).map(([k, v]) => `${k} ${v}`).join(", ")})` +
      ` + the effect type's cost modifier. Never below ${c.minimum}. Upgrades cost at least ${c.upgradeMinimum}.`,
    "",
  ];
  if (input.existing) {
    lines.push(
      "## Growing an existing ability",
      "The power's limits have changed. Re-propose this ability within the new limits, keeping its identity, and apply what the player says has changed.",
      "Current ability:",
      JSON.stringify(stripForPrompt(input.existing)),
      "",
    );
  }
  lines.push("## The player's description", input.description.trim());
  if (input.look?.trim()) lines.push("", "How it looks:", input.look.trim());
  if (input.expectedResult?.trim()) lines.push("", "What they expect it to do:", input.expectedResult.trim());
  return lines.join("\n");
}

function stripForPrompt(a: Ability) {
  const { id: _id, powerId: _p, status: _s, pendingGrowth: _g, exclusiveWith: _e, ...rest } = a;
  return rest;
}
