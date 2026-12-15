// Recording an evolution on a character: unlocks the gated stage, applies the HP surge,
// logs the moment, and flags the power's abilities so the player can grow them.
// The DM decides when an evolution happens; the software only does the arithmetic.
import type { Character, CharacterState, HpSurge, Ruleset } from "@mythos/rules-data";
import type { Roller } from "./dice.js";
import { effectiveMaxHp, normalMaxHp, type StateEvent } from "./hp.js";
import { dieFaces } from "./lookup.js";
import { applyEvolution, stageName } from "./power.js";
import { abilityModifier, averageHpPerLevel, clampLevel, finalAbilityScores } from "./stats.js";
import type { ActionResult } from "./state.js";
import { traitStatuses } from "./traits/registry.js";

export interface SurgeResult {
  lastStand: boolean;
  rerolled: boolean;
  /** Max HP just before the evolution, after any losses. */
  oldMaxHp: number;
  /** Full max HP for the character's level (rerolled if chosen, plus a last-stand level), before the multiplier. */
  fullMaxHp: number;
  newMaxHp: number;
  explanation: string;
}

export interface EvolveOptions {
  /** The player's reroll: one hit-die result for each level after the first (replaces the stored HP rolls). */
  rerolledHpRolls?: number[];
  /** For a last stand: HP rolled for the extra level(s) instead of the average. */
  lastStandLevelHp?: number;
  /** Optional story note: the moment that triggered the evolution. */
  note?: string;
  /** When it happened, as the DM writes it. */
  when?: string;
}

/** Rolls a fresh hit die for every level after the first, for the reroll option. */
export function rollHpRolls(character: Character, roller: Roller): number[] {
  const faces = dieFaces(character.hitDie);
  return Array.from({ length: clampLevel(character.level) - 1 }, () => roller(faces));
}

function checkRerolls(character: Character, rolls: number[]): string | null {
  const faces = dieFaces(character.hitDie);
  const needed = clampLevel(character.level) - 1;
  if (rolls.length !== needed) return `A reroll needs ${needed} hit-die result(s), one per level after the first; got ${rolls.length}.`;
  const bad = rolls.find((r) => !Number.isInteger(r) || r < 1 || r > faces);
  return bad === undefined ? null : `${bad} isn't a possible ${character.hitDie} result.`;
}

/** Works out the HP surge without changing anything. */
export function computeHpSurge(
  character: Character,
  state: CharacterState,
  rules: Ruleset,
  surge: HpSurge,
  opts: EvolveOptions = {},
): { ok: true; surge: SurgeResult } | { ok: false; code: string; message: string } {
  const rerolls = opts.rerolledHpRolls;
  if (rerolls) {
    if (!surge.allowReroll) return { ok: false, code: "surge.noReroll", message: "This evolution doesn't allow rerolling max HP." };
    const problem = checkRerolls(character, rerolls);
    if (problem) return { ok: false, code: "surge.reroll", message: problem };
  }
  const base = rerolls ? { ...character, hpRolls: rerolls } : character;
  const oldMaxHp = effectiveMaxHp(character, state, rules);
  const levelMax = normalMaxHp(base, rules);
  const lastStand = traitStatuses(character, state, rules).some((t) => t.dmCall);
  const m = surge.multiplier;

  let extra = 0;
  if (lastStand) {
    const con = abilityModifier(finalAbilityScores(character, rules).scores.con);
    const perLevel = Math.max(1, averageHpPerLevel(dieFaces(character.hitDie)) + con);
    extra = opts.lastStandLevelHp ?? perLevel * surge.lastStandExtraLevels;
  }
  const fullMaxHp = levelMax + extra;
  const newMaxHp = Math.floor(fullMaxHp * m);
  const label = `${rerolls ? "rerolled" : "full"} max HP ${levelMax}`;
  const basis = lastStand ? `(${label} + ${extra} for one more level, last stand)` : label;
  return {
    ok: true,
    surge: {
      lastStand,
      rerolled: rerolls !== undefined,
      oldMaxHp,
      fullMaxHp,
      newMaxHp,
      explanation: `${basis} × ${m} = ${newMaxHp}. Lost max HP is negated and HP is fully restored.`,
    },
  };
}

export interface EvolveResult {
  character: Character;
  surge: SurgeResult | null;
  /** Abilities of this power now flagged for the "grow this ability" step. */
  abilitiesToGrow: string[];
}

/**
 * DM records a power's next evolution. The power jumps to the gated stage; if the evolution has an
 * HP surge, the character heals to the new max, which becomes their baseline, and earlier attrition is cleared.
 */
export function evolveCharacterPower(
  character: Character,
  state: CharacterState,
  rules: Ruleset,
  powerId: string,
  opts: EvolveOptions = {},
): ActionResult<EvolveResult> {
  const power = character.powers.find((p) => p.id === powerId);
  if (!power) return { ok: false, code: "power.unknown", message: `${character.name} has no power "${powerId}".` };
  const evolved = applyEvolution(power, rules);
  if (!evolved.ok) return { ok: false, code: `evolution.${evolved.reason}`, message: evolved.message };

  let surge: SurgeResult | null = null;
  if (evolved.evolution.hpSurge) {
    const r = computeHpSurge(character, state, rules, evolved.evolution.hpSurge, opts);
    if (!r.ok) return r;
    surge = r.surge;
  } else if (opts.rerolledHpRolls) {
    return { ok: false, code: "surge.none", message: `"${evolved.evolution.name}" has no HP surge to reroll for.` };
  }

  const record = {
    evolution: evolved.evolution.name,
    fromStage: evolved.fromStage,
    toStage: evolved.power.masteryStage,
    note: opts.note?.trim() ?? "",
    when: opts.when?.trim() ?? "",
  };
  const newPower = { ...evolved.power, evolutionLog: [...evolved.power.evolutionLog, record] };
  const abilitiesToGrow = character.abilities.filter((a) => a.powerId === powerId).map((a) => a.id);

  let c: Character = {
    ...character,
    powers: character.powers.map((p) => (p.id === powerId ? newPower : p)),
    abilities: character.abilities.map((a) => (a.powerId === powerId ? { ...a, pendingGrowth: true } : a)),
  };
  const s = structuredClone(state);
  const events: StateEvent[] = [
    { kind: "evolution", message: `${power.name}: ${evolved.evolution.name}. ${stageName(evolved.fromStage, rules)} → ${stageName(evolved.power.masteryStage, rules)}.` },
  ];

  if (surge) {
    if (opts.rerolledHpRolls) c = { ...c, hpRolls: [...opts.rerolledHpRolls] };
    // The surge becomes the new baseline: stored as a max HP adjustment so later levels add on top.
    c = { ...c, maxHpAdjustment: c.maxHpAdjustment + (surge.newMaxHp - normalMaxHp(c, rules)) };
    s.permanentMaxHpLoss = 0;
    s.maxHpLostSinceRest = 0;
    s.currentHp = surge.newMaxHp;
    events.push({ kind: "evolution.surge", message: `${surge.explanation} Max HP ${surge.oldMaxHp} → ${surge.newMaxHp}.` });
  }
  if (abilitiesToGrow.length)
    events.push({
      kind: "evolution.grow",
      message: `${abilitiesToGrow.length} abilit${abilitiesToGrow.length === 1 ? "y is" : "ies are"} ready to grow within the new ceilings.`,
    });
  return { ok: true, state: s, events, character: c, surge, abilitiesToGrow };
}
