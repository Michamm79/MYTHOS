// Casting an ability during play: works out the cost, checks concurrency, and pays it with RP,
// or through a power trait (e.g. the life-force drain) when RP runs short.
import type { ActionType, Character, CharacterState, Ruleset } from "@mythos/rules-data";
import { checkAbility, type CastProfile } from "./ability.js";
import type { StateEvent } from "./hp.js";
import type { ActionResult } from "./state.js";
import { bindTraits } from "./traits/registry.js";

export interface CastOptions {
  abilityId: string;
  /** How it's used (must be one of the ability's action options). Ignored when refreshing. */
  action?: ActionType;
  /** Optional upgrades bought for this cast: index into ability.upgrades and how many times. */
  upgrades?: { index: number; times: number }[];
  /** Without gear: pay extra to cast at full strength. */
  pushThrough?: boolean;
  /** Extend an active ability for its refresh cost instead of casting it anew. */
  refresh?: boolean;
  /** While a trait imposes disadvantage, pay its extra cost to roll normally. */
  rollNormally?: boolean;
}

export interface CastDetails {
  cost: { total: number; parts: { label: string; rp: number }[] };
  paid: { rp: number; hp: number; maxHp: number };
  rollMode: "normal" | "disadvantage";
  /** The cast as it happens: full strength when pushed through. */
  cast: CastProfile;
}

const fail = (code: string, message: string) => ({ ok: false as const, code, message });

export function castAbility(character: Character, state: CharacterState, rules: Ruleset, opts: CastOptions): ActionResult<CastDetails> {
  const ability = character.abilities.find((a) => a.id === opts.abilityId);
  if (!ability) return fail("ability.unknown", `${character.name} has no ability "${opts.abilityId}".`);
  const power = character.powers.find((p) => p.id === ability.powerId);
  if (!power) return fail("ability.power.unknown", `"${ability.name}" belongs to unknown power "${ability.powerId}".`);

  const events: StateEvent[] = [];
  if (ability.status !== "approved") events.push({ kind: "cast.unapproved", message: `"${ability.name}" hasn't been approved by the DM yet.` });

  // The stored ability is already within limits once approved; re-checking keeps casting safe if rules changed.
  const check = checkAbility(ability, { character, power, rules, library: character.abilities });
  const a = check.ability;
  const parts: { label: string; rp: number }[] = [];

  // --- Base cost: a fresh cast or a refresh -----------------------------------------------------
  const active = state.activeAbilities.includes(a.id);
  if (opts.refresh) {
    if (!active) return fail("refresh.notActive", `"${a.name}" isn't active, so it can't be refreshed.`);
    if (a.refreshRpCost === undefined) return fail("refresh.none", `"${a.name}" can't be refreshed.`);
    parts.push({ label: "Refresh", rp: a.refreshRpCost });
  } else {
    const type = opts.action ?? a.actions[0]!.type;
    const option = a.actions.find((x) => x.type === type);
    if (!option) return fail("action.unavailable", `"${a.name}" can't be used as a ${type.replace("-", " ")}.`);
    parts.push({ label: `Cast (${type.replace("-", " ")})`, rp: option.rpCost });
  }

  // --- Upgrades ----------------------------------------------------------------------------------
  for (const u of opts.upgrades ?? []) {
    const def = a.upgrades[u.index];
    if (!def) return fail("upgrade.unknown", `"${a.name}" has no upgrade #${u.index + 1}.`);
    if (!Number.isInteger(u.times) || u.times < 1 || u.times > def.maxTimes)
      return fail("upgrade.times", `"${def.summary}" can be bought 1–${def.maxTimes} time(s).`);
    parts.push({ label: `Upgrade: ${def.summary}${u.times > 1 ? ` ×${u.times}` : ""}`, rp: def.rpCost * u.times });
  }

  // --- Gear: push through to full strength ------------------------------------------------------------
  let cast = check.cast;
  if (opts.pushThrough) {
    if (cast.pushThroughRp === null)
      events.push({ kind: "cast.pushThrough.unneeded", message: "Nothing is reduced for this cast, so no push-through is needed." });
    else {
      parts.push({ label: "Push through (full strength without gear)", rp: cast.pushThroughRp });
      cast = {
        ...cast,
        pushThroughRp: null,
        components: a.components.map((c) => ({ range: c.range, ...(c.area ? { areaFeet: c.area.feet } : {}), targets: c.targets })),
        duration: a.duration,
        notes: ["Pushed through: full strength."],
      };
    }
  }

  // --- Concurrency -------------------------------------------------------------------------------------
  if (!opts.refresh) {
    for (const otherId of state.activeAbilities) {
      const other = character.abilities.find((x) => x.id === otherId);
      if (a.exclusiveWith.includes(otherId) || other?.exclusiveWith.includes(a.id))
        return fail("cast.exclusive", `"${a.name}" can't be active at the same time as "${other?.name ?? otherId}". End it first.`);
    }
  }

  // --- Traits: roll mode, and the extra cost of rolling normally ---------------------------------------------
  const traits = bindTraits(power, character, rules);
  let rollMode: "normal" | "disadvantage" = "normal";
  for (const t of traits) if (t.module.status?.(t.ctx(state)).rollMode === "disadvantage") rollMode = "disadvantage";
  if (opts.rollNormally && rollMode === "disadvantage") {
    const extra = traits.map((t) => t.module.rollNormallyCost?.(t.ctx(state))).find((x) => x != null);
    if (extra != null) {
      parts.push({ label: "Roll normally", rp: extra });
      rollMode = "normal";
    }
  }

  // --- Payment -----------------------------------------------------------------------------------------------
  const total = parts.reduce((t, p) => t + p.rp, 0);
  let s = structuredClone(state);
  const rpPaid = Math.min(total, s.currentRp);
  s.currentRp -= rpPaid;
  const short = total - rpPaid;
  let hp = 0;
  let maxHp = 0;
  if (short > 0) {
    const payer = traits.find((t) => t.module.coverShortfall);
    const payment = payer?.module.coverShortfall!(payer.ctx(s), short, a) ?? null;
    if (!payment) return fail("rp.notEnough", `"${a.name}" costs ${total} RP; only ${state.currentRp} RP left.`);
    s = payment.state;
    hp = payment.hpPaid;
    maxHp = payment.maxHpPaid;
    events.push(...payment.events);
  }
  for (const t of traits) if (t.module.afterCast) s = t.module.afterCast(t.ctx(s), short > 0);

  if (!opts.refresh && a.duration.kind !== "instant" && !s.activeAbilities.includes(a.id)) s.activeAbilities = [...s.activeAbilities, a.id];
  events.unshift({
    kind: opts.refresh ? "cast.refresh" : "cast",
    message: `${opts.refresh ? "Refreshed" : "Cast"} "${a.name}" for ${total} RP${short > 0 ? ` (${rpPaid} from RP, ${short} from a trait)` : ""}.${rollMode === "disadvantage" ? " Rolls at disadvantage." : ""}`,
  });
  return { ok: true, state: s, events, cost: { total, parts }, paid: { rp: rpPaid, hp, maxHp }, rollMode, cast };
}
