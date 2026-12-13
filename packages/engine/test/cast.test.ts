import { describe, expect, it } from "vitest";
import { defaultRuleset, type CharacterInput } from "@mythos/rules-data";
import { castAbility, endAbility, freshState, type ActionResult } from "../src/index.js";
import { flameSenseLike, makeAbility, makeCharacter, makePower, soulArmorLike, soulBladeLike, teamBuffLike } from "./fixtures.js";

const rs = defaultRuleset();
const ok = <T,>(r: ActionResult<T>) => {
  if (!r.ok) throw new Error(r.message);
  return r;
};
const approved = { status: "approved" as const };
const caster = (o: Partial<CharacterInput> = {}) =>
  makeCharacter({
    powers: [makePower()],
    abilities: [soulBladeLike(approved), soulArmorLike(approved), teamBuffLike(approved), flameSenseLike(approved),
      makeAbility({ ...approved, id: "bolt", name: "Bolt" })],
    ...o,
  });

describe("casting", () => {
  const c = caster();
  it("spends RP and tracks lasting abilities as active", () => {
    const r = ok(castAbility(c, freshState(c, rs), rs, { abilityId: "soul-blade" }));
    expect(r.state).toMatchObject({ currentRp: 5, activeAbilities: ["soul-blade"] });
    expect(r.cost).toEqual({ total: 2, parts: [{ label: "Cast (action)", rp: 2 }] });
    expect(r.paid).toEqual({ rp: 2, hp: 0, maxHp: 0 });
  });
  it("instant abilities aren't tracked as active", () => {
    expect(ok(castAbility(c, freshState(c, rs), rs, { abilityId: "bolt" })).state.activeAbilities).toEqual([]);
  });
  it("each action option has its own cost", () => {
    expect(ok(castAbility(c, freshState(c, rs), rs, { abilityId: "soul-armor", action: "bonus-action" })).cost.total).toBe(2);
    expect(castAbility(c, freshState(c, rs), rs, { abilityId: "soul-armor", action: "reaction" })).toMatchObject({ ok: false, code: "action.unavailable" });
  });
  it("upgrades add their cost and respect their limit", () => {
    expect(ok(castAbility(c, freshState(c, rs), rs, { abilityId: "flame-sense", upgrades: [{ index: 0, times: 2 }] })).cost.total).toBe(3);
    expect(castAbility(c, freshState(c, rs), rs, { abilityId: "flame-sense", upgrades: [{ index: 0, times: 3 }] })).toMatchObject({ ok: false, code: "upgrade.times" });
  });
  it("without gear, pushing through costs +1 RP and casts at full strength", () => {
    const plain = ok(castAbility(c, freshState(c, rs), rs, { abilityId: "flame-sense" }));
    expect(plain.cast.components[0]!.range.feet).toBe(45);
    const pushed = ok(castAbility(c, freshState(c, rs), rs, { abilityId: "flame-sense", pushThrough: true }));
    expect(pushed.cost.total).toBe(2);
    expect(pushed.cast).toMatchObject({ components: [{ range: { feet: 60 } }], pushThroughRp: null });
  });
  it("pushing through when nothing is reduced costs nothing", () => {
    const geared = caster({ academyGear: true });
    const r = ok(castAbility(geared, freshState(geared, rs), rs, { abilityId: "flame-sense", pushThrough: true }));
    expect(r.cost.total).toBe(1);
    expect(r.events.map((e) => e.kind)).toContain("cast.pushThrough.unneeded");
  });
  it("refreshing an active ability costs its refresh cost", () => {
    const active = ok(castAbility(c, freshState(c, rs), rs, { abilityId: "soul-armor" })).state;
    const r = ok(castAbility(c, active, rs, { abilityId: "soul-armor", refresh: true }));
    expect(r.cost.total).toBe(1);
    expect(r.state.currentRp).toBe(5);
    expect(castAbility(c, freshState(c, rs), rs, { abilityId: "soul-armor", refresh: true })).toMatchObject({ ok: false, code: "refresh.notActive" });
  });
  it("abilities that can't be active together are refused until one ends", () => {
    const sensing = ok(castAbility(c, freshState(c, rs), rs, { abilityId: "flame-sense" })).state;
    expect(castAbility(c, sensing, rs, { abilityId: "team-buff" })).toMatchObject({ ok: false, code: "cast.exclusive" });
    expect(castAbility(c, endAbility(sensing, "flame-sense"), rs, { abilityId: "team-buff" }).ok).toBe(true);
  });
  it("without a trait, running out of RP stops the cast", () => {
    expect(castAbility(c, { ...freshState(c, rs), currentRp: 1 }, rs, { abilityId: "soul-blade" })).toMatchObject({ ok: false, code: "rp.notEnough" });
  });
  it("notes when the DM hasn't approved the ability yet", () => {
    const draft = caster({ abilities: [makeAbility({ id: "bolt" })] });
    expect(ok(castAbility(draft, freshState(draft, rs), rs, { abilityId: "bolt" })).events.map((e) => e.kind)).toContain("cast.unapproved");
  });
  it("unknown abilities fail cleanly", () => {
    expect(castAbility(c, freshState(c, rs), rs, { abilityId: "nope" })).toMatchObject({ ok: false, code: "ability.unknown" });
  });
});
