// The live character sheet: HP, RP, hit dice, items and active abilities.
// Every action is a pure function: it takes the current state and returns the new state plus
// plain-language events, so the server can store them and the sheet can show what happened.
import type { Character, CharacterState, CharacterStateInput, Ruleset } from "@mythos/rules-data";
import { CharacterState as CharacterStateSchema } from "@mythos/rules-data";
import { rollDice, type Roller, randomRoller, formatDice } from "./dice.js";
import { effectiveMaxHp, maxRp, type StateEvent } from "./hp.js";
import { dieFaces } from "./lookup.js";
import { abilityModifier, finalAbilityScores, shortRestRpGain } from "./stats.js";
import { bindTraits } from "./traits/registry.js";

export type { StateEvent } from "./hp.js";

export interface StateChange {
  ok: true;
  state: CharacterState;
  events: StateEvent[];
}
export interface ActionFailure {
  ok: false;
  code: string;
  message: string;
}
export type ActionResult<T = object> = (StateChange & T) | ActionFailure;

const fail = (code: string, message: string): ActionFailure => ({ ok: false, code, message });
const conMod = (c: Character, rules: Ruleset) => abilityModifier(finalAbilityScores(c, rules).scores.con);

/** A freshly rested character: full HP and RP, no hit dice spent. */
export function freshState(character: Character, rules: Ruleset, extra: Partial<CharacterStateInput> = {}): CharacterState {
  const base = CharacterStateSchema.parse({ currentHp: 1, currentRp: 0, ...extra });
  return { ...base, currentHp: effectiveMaxHp(character, base, rules), currentRp: maxRp(character, rules) };
}

export function takeDamage(character: Character, state: CharacterState, rules: Ruleset, amount: number): ActionResult {
  if (!Number.isInteger(amount) || amount < 0) return fail("amount.invalid", "Damage must be a whole number, 0 or more.");
  const s = structuredClone(state);
  const absorbed = Math.min(s.tempHp, amount);
  s.tempHp -= absorbed;
  s.currentHp = Math.max(0, s.currentHp - (amount - absorbed));
  const events: StateEvent[] = [
    { kind: "hp.damage", message: `Took ${amount} damage${absorbed ? ` (${absorbed} absorbed by temporary HP)` : ""}.` },
  ];
  if (s.currentHp === 0) events.push({ kind: "hp.zero", message: "Dropped to 0 HP: unconscious; death saving throws apply (SRD)." });
  return { ok: true, state: s, events };
}

export function heal(character: Character, state: CharacterState, rules: Ruleset, amount: number): ActionResult {
  if (!Number.isInteger(amount) || amount < 0) return fail("amount.invalid", "Healing must be a whole number, 0 or more.");
  const max = effectiveMaxHp(character, state, rules);
  const s = { ...state, currentHp: Math.min(max, state.currentHp + amount) };
  return { ok: true, state: s, events: [{ kind: "hp.heal", message: `Regained ${s.currentHp - state.currentHp} HP.` }] };
}

/** Temporary HP don't stack: keep whichever is higher. */
export function grantTempHp(state: CharacterState, amount: number): ActionResult {
  if (!Number.isInteger(amount) || amount < 0) return fail("amount.invalid", "Temporary HP must be a whole number, 0 or more.");
  const s = { ...state, tempHp: Math.max(state.tempHp, amount) };
  return { ok: true, state: s, events: [{ kind: "hp.temp", message: `Temporary HP: ${s.tempHp}.` }] };
}

export interface ShortRestOptions {
  /** Hit dice to spend, rolled with `roller`… */
  hitDice?: number;
  roller?: Roller;
  /** …or the results the player rolled at the table. */
  hitDiceRolls?: number[];
}

/** Short rest: regain ⅓ of max RP (rounded up) and optionally spend hit dice to heal. */
export function shortRest(character: Character, state: CharacterState, rules: Ruleset, opts: ShortRestOptions = {}): ActionResult {
  const faces = dieFaces(character.hitDie);
  const available = character.level - state.hitDiceSpent;
  const rolls = opts.hitDiceRolls ?? Array.from({ length: opts.hitDice ?? 0 }, () => (opts.roller ?? randomRoller)(faces));
  if (rolls.length > available) return fail("hitDice.notEnough", `Only ${available} hit dice left to spend.`);
  if (rolls.some((r) => !Number.isInteger(r) || r < 1 || r > faces)) return fail("hitDice.roll", `Hit die rolls must be 1–${faces}.`);

  const s = structuredClone(state);
  const events: StateEvent[] = [];
  const max = maxRp(character, rules);
  const rpBefore = s.currentRp;
  s.currentRp = Math.min(max, s.currentRp + shortRestRpGain(max, rules));
  events.push({ kind: "rest.short.rp", message: `Short rest: regained ${s.currentRp - rpBefore} RP (⅓ of ${max}, rounded up; never above max).` });

  if (rolls.length > 0) {
    const con = conMod(character, rules);
    const healed = rolls.reduce((t, r) => t + Math.max(rules.rest.hitDieMinimumHeal, r + con), 0);
    const hpMax = effectiveMaxHp(character, s, rules);
    const before = s.currentHp;
    s.currentHp = Math.min(hpMax, s.currentHp + healed);
    s.hitDiceSpent += rolls.length;
    events.push({ kind: "rest.short.hitDice", message: `Spent ${rolls.length} hit dice (${rolls.join(", ")}, ${con >= 0 ? "+" : ""}${con} Con each): regained ${s.currentHp - before} HP.` });
  }
  return { ok: true, state: s, events };
}

/** Long rest: power traits run first (e.g. partial max-HP recovery), then HP, RP and hit dice refill. */
export function longRest(character: Character, state: CharacterState, rules: Ruleset): ActionResult {
  let s = structuredClone(state);
  const events: StateEvent[] = [];
  let traitsHandledLoss = false;
  for (const power of character.powers)
    for (const bound of bindTraits(power, character, rules)) {
      if (!bound.module.onLongRest) continue;
      if (s.maxHpLostSinceRest > 0) traitsHandledLoss = true;
      const r = bound.module.onLongRest(bound.ctx(s));
      s = r.state;
      events.push(...r.events);
    }
  if (!traitsHandledLoss && s.maxHpLostSinceRest > 0) {
    events.push({ kind: "rest.long.maxHp", message: `Long rest: ${s.maxHpLostSinceRest} lost max HP fully returned.` });
    s.maxHpLostSinceRest = 0;
  }
  const regained = rules.rest.longRestHitDice === "all" ? s.hitDiceSpent : Math.max(1, Math.floor(character.level / 2));
  s.hitDiceSpent = Math.max(0, s.hitDiceSpent - regained);
  s.currentHp = effectiveMaxHp(character, s, rules);
  s.currentRp = maxRp(character, rules);
  s.tempHp = 0;
  s.activeAbilities = [];
  events.push({ kind: "rest.long", message: `Long rest: HP ${s.currentHp}, RP ${s.currentRp}, hit dice restored.` });
  return { ok: true, state: s, events };
}

export function addItem(state: CharacterState, itemId: string, count = 1): CharacterState {
  return { ...state, inventory: { ...state.inventory, [itemId]: Math.max(0, (state.inventory[itemId] ?? 0) + count) } };
}

/** Drinks an elixir or potion from the inventory. */
export function useItem(character: Character, state: CharacterState, rules: Ruleset, itemId: string, roller: Roller = randomRoller): ActionResult {
  const item = rules.items.find((i) => i.id === itemId);
  if (!item) return fail("item.unknown", `Unknown item "${itemId}".`);
  if ((state.inventory[itemId] ?? 0) < 1) return fail("item.none", `No ${item.name} left.`);
  let s = addItem(state, itemId, -1);
  const events: StateEvent[] = [];
  if (item.restoresHp) {
    const { total, rolls } = rollDice(item.restoresHp, roller);
    const max = effectiveMaxHp(character, s, rules);
    const before = s.currentHp;
    s = { ...s, currentHp: Math.min(max, s.currentHp + total) };
    events.push({ kind: "item.hp", message: `${item.name}: ${formatDice(item.restoresHp)} = ${total} (${rolls.join(", ")}); regained ${s.currentHp - before} HP.` });
  }
  if (item.restoresRp) {
    const max = maxRp(character, rules);
    let total = 0;
    let detail = "";
    if (item.restoresRp.dice) {
      const r = rollDice(item.restoresRp.dice, roller);
      total += r.total;
      detail = `${formatDice(item.restoresRp.dice)} = ${r.total}`;
    }
    if (item.restoresRp.fractionOfMax) {
      const part = Math.ceil(max * item.restoresRp.fractionOfMax);
      total += part;
      detail = detail ? `${detail} + ${part}` : `${part} (${item.restoresRp.fractionOfMax * 100}% of ${max}, rounded up)`;
    }
    const before = s.currentRp;
    s = { ...s, currentRp: Math.min(max, s.currentRp + total) };
    events.push({ kind: "item.rp", message: `${item.name}: ${detail}; regained ${s.currentRp - before} RP.` });
  }
  return { ok: true, state: s, events };
}

export function endAbility(state: CharacterState, abilityId: string): CharacterState {
  return { ...state, activeAbilities: state.activeAbilities.filter((a) => a !== abilityId) };
}

/** Ends everything that lasts until the end of the battle (and anything else still active). */
export function endBattle(state: CharacterState): CharacterState {
  return { ...state, activeAbilities: [] };
}
