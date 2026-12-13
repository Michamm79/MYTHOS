// Powers: a character's magical source. Mastery stage lives here, not on the character.
// Most powers simply move through the stages when the DM promotes them. Powers with an
// evolution track cannot reach a gated stage until the DM records the evolution.
import type { Character, EvolutionStep, Power, Ruleset, StageCeiling } from "@mythos/rules-data";
import { IssueList, type Issue } from "./issues.js";
import { rulesIndex, shiftDie } from "./lookup.js";
import { getTrait } from "./traits/registry.js";

/** Rounds feet to the nearest step (half up), never below one step. */
export const roundFeet = (feet: number, step: number): number => Math.max(step, Math.floor(feet / step + 0.5) * step);
/** Rounds to the nearest whole round (half up), never below 1. */
export const roundRounds = (rounds: number): number => Math.max(1, Math.floor(rounds + 0.5));

export function stageIndex(stageId: string, rules: Ruleset): number {
  return rulesIndex(rules).stageOrder.indexOf(stageId);
}

export const stageName = (stageId: string, rules: Ruleset): string => rulesIndex(rules).stages.get(stageId)?.name ?? stageId;

/** The evolution that unlocks a stage, if this power's track gates it. */
export const evolutionFor = (power: Power, stageId: string): EvolutionStep | undefined =>
  power.evolutionTrack.find((e) => e.gatesStage === stageId);

/** How many evolutions must be recorded before the power may sit at a stage. */
export function evolutionsRequired(power: Power, stageId: string, rules: Ruleset): number {
  const target = stageIndex(stageId, rules);
  let required = 0;
  power.evolutionTrack.forEach((e, i) => {
    if (stageIndex(e.gatesStage, rules) <= target) required = i + 1;
  });
  return required;
}

/** The ceilings that apply to this power right now, and where they come from. */
export function powerCeiling(power: Power, rules: Ruleset): { ceiling: StageCeiling; source: string } {
  const ar = rules.abilityRules;
  const base = ar.stageCeilings[power.masteryStage];
  if (!base) throw new Error(`No ceilings for mastery stage "${power.masteryStage}"`);
  const evo = evolutionFor(power, power.masteryStage);
  if (!evo?.ceilings) return { ceiling: base, source: `${stageName(power.masteryStage, rules)} stage table` };

  const c = evo.ceilings;
  const from = ar.stageCeilings[c.from];
  if (!from) throw new Error(`Evolution "${evo.name}" starts from unknown stage "${c.from}"`);
  const added = from.durationRounds + c.duration.addRounds;
  const multiplied = roundRounds(from.durationRounds * c.duration.multiplier);
  return {
    ceiling: {
      ...base,
      dieCap: shiftDie(from.dieCap, c.dieSteps),
      rangeFeet: roundFeet(from.rangeFeet * c.rangeMultiplier, ar.feetStep),
      areaFeet: roundFeet(from.areaFeet * c.areaMultiplier, ar.feetStep),
      durationRounds: c.duration.pick === "larger" ? Math.max(added, multiplied) : Math.min(added, multiplied),
    },
    source: `${evo.name} (from ${stageName(c.from, rules)} ceilings)`,
  };
}

export function validatePower(power: Power, character: Character, rules: Ruleset): Issue[] {
  const idx = rulesIndex(rules);
  const issues = new IssueList();
  const path = `powers[${power.id}]`;

  if (!idx.stages.has(power.masteryStage))
    issues.error("power.stage.unknown", `${path}.masteryStage`, `Unknown mastery stage "${power.masteryStage}".`);

  const affinity = idx.affinities.get(power.affinityId);
  if (!affinity) issues.error("power.affinity.unknown", `${path}.affinityId`, `Unknown affinity "${power.affinityId}".`);
  else if (affinity.status === "pending")
    issues.warn("affinity.pending", `${path}.affinityId`, `"${affinity.name}" is waiting for DM approval.`);
  if (!character.affinityIds.includes(power.affinityId))
    issues.warn("power.affinity.notOnCharacter", `${path}.affinityId`, `${character.name} doesn't list this power's affinity.`);

  let lastGate = -1;
  power.evolutionTrack.forEach((e, i) => {
    const gate = stageIndex(e.gatesStage, rules);
    if (gate < 0) issues.error("evolution.stage.unknown", `${path}.evolutionTrack[${i}]`, `"${e.name}" gates unknown stage "${e.gatesStage}".`);
    else if (gate <= lastGate)
      issues.error("evolution.order", `${path}.evolutionTrack[${i}]`, `Evolutions must gate later stages in order.`);
    else if (gate === 0) issues.error("evolution.firstStage", `${path}.evolutionTrack[${i}]`, `The first stage can't be gated.`);
    lastGate = Math.max(lastGate, gate);
    if (e.ceilings && !idx.stages.has(e.ceilings.from))
      issues.error("evolution.from.unknown", `${path}.evolutionTrack[${i}]`, `"${e.name}" starts from unknown stage "${e.ceilings.from}".`);
  });

  if (power.evolutionsApplied > power.evolutionTrack.length)
    issues.error("evolution.tooMany", `${path}.evolutionsApplied`, `Only ${power.evolutionTrack.length} evolution(s) exist on this track.`);
  if (idx.stages.has(power.masteryStage)) {
    const required = evolutionsRequired(power, power.masteryStage, rules);
    if (power.evolutionsApplied < required) {
      const missing = power.evolutionTrack[power.evolutionsApplied]!;
      issues.error("evolution.required", `${path}.masteryStage`,
        `${stageName(power.masteryStage, rules)} requires "${missing.name}", which the DM hasn't recorded.`);
    }
  }
  power.traits.forEach((t, i) => {
    const module = getTrait(t.type);
    if (!module) {
      issues.error("trait.unknown", `${path}.traits[${i}]`, `Unknown power trait "${t.type}".`);
      return;
    }
    const parsed = module.config.safeParse(t.config);
    if (!parsed.success)
      issues.error("trait.config", `${path}.traits[${i}]`,
        `${module.name} settings are invalid: ${parsed.error.issues.map((x) => `${x.path.join(".") || "config"}: ${x.message}`).join("; ")}.`);
  });
  for (const cue of power.narrativeCues)
    if (cue.stage !== "any" && !idx.stages.has(cue.stage))
      issues.warn("cue.stage.unknown", `${path}.narrativeCues`, `Cue "${cue.label}" refers to unknown stage "${cue.stage}".`);
  return issues.items;
}

export type PromotionResult =
  | { ok: true; power: Power }
  | { ok: false; reason: "max-stage" }
  | { ok: false; reason: "needs-evolution"; evolution: EvolutionStep };

/** DM promotes a power one stage (training and story). Gated stages need applyEvolution instead. */
export function promotePower(power: Power, rules: Ruleset): PromotionResult {
  const order = rulesIndex(rules).stageOrder;
  const next = order[stageIndex(power.masteryStage, rules) + 1];
  if (!next) return { ok: false, reason: "max-stage" };
  if (power.evolutionsApplied < evolutionsRequired(power, next, rules))
    return { ok: false, reason: "needs-evolution", evolution: evolutionFor(power, next)! };
  return { ok: true, power: { ...power, masteryStage: next } };
}

export type EvolutionResult =
  | { ok: true; power: Power; evolution: EvolutionStep; fromStage: string }
  | { ok: false; reason: "no-evolution-left" | "already-past"; message: string };

/**
 * DM records the power's next evolution: a permanent, story-triggered change that unlocks the gated stage.
 * It can happen at any earlier stage (a pivotal moment doesn't wait for training): the power jumps
 * straight to the gated stage. Stages after the last gate are reached by normal promotion.
 */
export function applyEvolution(power: Power, rules: Ruleset): EvolutionResult {
  const evolution = power.evolutionTrack[power.evolutionsApplied];
  if (!evolution) return { ok: false, reason: "no-evolution-left", message: "This power has no evolutions left." };
  if (stageIndex(power.masteryStage, rules) >= stageIndex(evolution.gatesStage, rules))
    return {
      ok: false,
      reason: "already-past",
      message: `"${evolution.name}" unlocks ${stageName(evolution.gatesStage, rules)}, but the power is already at ${stageName(power.masteryStage, rules)}.`,
    };
  return {
    ok: true,
    evolution,
    fromStage: power.masteryStage,
    power: { ...power, masteryStage: evolution.gatesStage, evolutionsApplied: power.evolutionsApplied + 1 },
  };
}

/** Narrative cues (e.g. tattoo color) for the power's current stage. */
export const currentCues = (power: Power) =>
  power.narrativeCues.filter((c) => c.stage === power.masteryStage || c.stage === "any");
