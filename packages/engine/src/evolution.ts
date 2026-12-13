// Recording an evolution on a character: unlocks the gated stage and applies the HP surge.
// The DM decides when an evolution happens; the software only does the arithmetic.
import type { Character, CharacterState, HpSurge, Ruleset } from "@mythos/rules-data";
import { effectiveMaxHp, normalMaxHp, type StateEvent } from "./hp.js";
import { dieFaces } from "./lookup.js";
import { applyEvolution } from "./power.js";
import { abilityModifier, averageHpPerLevel, finalAbilityScores } from "./stats.js";
import type { ActionResult } from "./state.js";
import { traitStatuses } from "./traits/registry.js";

export type SurgeSituation = "no-loss" | "minor-loss" | "significant-loss" | "last-stand";

export interface SurgeResult {
  situation: SurgeSituation;
  oldMaxHp: number;
  newMaxHp: number;
  explanation: string;
}

export interface EvolveOptions {
  /** For significant loss: a rerolled normal max HP to use instead of the fixed one. */
  rerolledMaxHp?: number;
  /** For a last stand: HP rolled for the extra level(s) instead of the average. */
  lastStandLevelHp?: number;
}

/** Works out the HP surge without changing anything. */
export function computeHpSurge(character: Character, state: CharacterState, rules: Ruleset, surge: HpSurge, opts: EvolveOptions = {}): SurgeResult {
  const normal = normalMaxHp(character, rules);
  const current = effectiveMaxHp(character, state, rules);
  const lost = normal - current;
  const atEdge = traitStatuses(character, state, rules).some((t) => t.dmCall);
  const m = surge.multiplier;

  if (atEdge) {
    const con = abilityModifier(finalAbilityScores(character, rules).scores.con);
    const perLevel = Math.max(1, averageHpPerLevel(dieFaces(character.hitDie)) + con);
    const extra = opts.lastStandLevelHp ?? perLevel * surge.lastStandExtraLevels;
    const base = normal + extra;
    return { situation: "last-stand", oldMaxHp: current, newMaxHp: Math.floor(base * m),
      explanation: `Last stand: (normal max ${normal} + ${extra} for one more level) × ${m}.` };
  }
  if (lost <= 0)
    return { situation: "no-loss", oldMaxHp: current, newMaxHp: Math.floor(current * m), explanation: `No max HP lost: ${current} × ${m}.` };
  if (lost / normal >= surge.significantLossFraction) {
    const base = opts.rerolledMaxHp ?? normal;
    return { situation: "significant-loss", oldMaxHp: current, newMaxHp: Math.floor(base * m),
      explanation: `Significant loss (${lost} below normal): ${opts.rerolledMaxHp ? `rerolled max ${base}` : `normal max ${normal}`} × ${m}.` };
  }
  return { situation: "minor-loss", oldMaxHp: current, newMaxHp: Math.floor(current * m), explanation: `Minor loss: current max ${current} × ${m}.` };
}

/**
 * DM records a power's next evolution: the power reaches the gated stage, and if the evolution has an HP surge,
 * the new max HP becomes the character's baseline and earlier attrition is cleared.
 */
export function evolveCharacterPower(
  character: Character,
  state: CharacterState,
  rules: Ruleset,
  powerId: string,
  opts: EvolveOptions = {},
): ActionResult<{ character: Character; surge: SurgeResult | null }> {
  const power = character.powers.find((p) => p.id === powerId);
  if (!power) return { ok: false, code: "power.unknown", message: `${character.name} has no power "${powerId}".` };
  const evolved = applyEvolution(power, rules);
  if (!evolved.ok) return { ok: false, code: `evolution.${evolved.reason}`, message: evolved.message };

  const events: StateEvent[] = [{ kind: "evolution", message: `${power.name}: ${evolved.evolution.name}. Now ${evolved.power.masteryStage}.` }];
  let c: Character = { ...character, powers: character.powers.map((p) => (p.id === powerId ? evolved.power : p)) };
  let s = structuredClone(state);
  let surge: SurgeResult | null = null;

  if (evolved.evolution.hpSurge) {
    surge = computeHpSurge(character, state, rules, evolved.evolution.hpSurge, opts);
    // The surge becomes the new baseline: stored as a max HP adjustment so later levels add on top.
    const normalBefore = normalMaxHp(c, rules);
    c = { ...c, maxHpAdjustment: c.maxHpAdjustment + (surge.newMaxHp - normalBefore) };
    s.permanentMaxHpLoss = 0;
    s.maxHpLostSinceRest = 0;
    const gained = surge.newMaxHp - surge.oldMaxHp;
    s.currentHp = Math.min(surge.newMaxHp, s.currentHp + Math.max(0, gained));
    events.push({ kind: "evolution.surge", message: `${surge.explanation} Max HP ${surge.oldMaxHp} → ${surge.newMaxHp}; earlier attrition cleared.` });
  }
  return { ok: true, state: s, events, character: c, surge };
}
