import { describe, expect, it } from "vitest";
import { defaultRuleset, type CharacterState, type CharacterStateInput, type PowerInput } from "@mythos/rules-data";
import { evolveCharacterPower, fixedRoller, freshState, normalMaxHp, rollHpRolls, type ActionResult } from "../src/index.js";
import { makeAbility, makeCharacter, makePower, twoEvolutionTrack } from "./fixtures.js";

const rs = defaultRuleset();
const ok = <T,>(r: ActionResult<T>) => {
  if (!r.ok) throw new Error(r.message);
  return r;
};
const surge = { multiplier: 1.5, allowReroll: true, lastStandExtraLevels: 1 };
const track: PowerInput["evolutionTrack"] = twoEvolutionTrack!.map((e) => ({ ...e, hpSurge: surge }));

// Level 10, d8, Con +2; normal max HP set to 120 for round numbers.
const hero = (stage = "adept", applied = 0, extra: Partial<PowerInput> = {}) =>
  makeCharacter({
    level: 10,
    maxHpAdjustment: 47, // 73 + 47 = 120
    levelFeats: [
      { level: 4, featId: "ability-score-improvement", abilityIncreases: { dex: 2 } },
      { level: 8, featId: "ability-score-improvement", abilityIncreases: { dex: 2 } },
    ],
    powers: [makePower({ masteryStage: stage, evolutionTrack: track, evolutionsApplied: applied, traits: [{ type: "life-force-drain" }], ...extra })],
    abilities: [makeAbility(), makeAbility({ id: "other", powerId: "something-else" })],
  });
const c = hero();
const at = (o: Partial<CharacterStateInput>): CharacterState => ({ ...freshState(c, rs), ...o } as CharacterState);
const evolve = (s: CharacterState, opts = {}) => ok(evolveCharacterPower(c, s, rs, "flame", opts));

describe("evolution HP surge: full max HP × 1.5, fully healed", () => {
  it("120 → 180; it becomes the new baseline and HP is full", () => {
    const r = evolve(freshState(c, rs));
    expect(r.surge).toMatchObject({ lastStand: false, rerolled: false, oldMaxHp: 120, fullMaxHp: 120, newMaxHp: 180 });
    expect(normalMaxHp(r.character, rs)).toBe(180);
    expect(r.state.currentHp).toBe(180);
  });
  it("negates any max HP lost so far and heals to the new max", () => {
    const r = evolve(at({ permanentMaxHpLoss: 40, maxHpLostSinceRest: 5, currentHp: 30 }));
    expect(r.surge).toMatchObject({ oldMaxHp: 75, newMaxHp: 180 });
    expect(r.state).toMatchObject({ permanentMaxHpLoss: 0, maxHpLostSinceRest: 0, currentHp: 180 });
  });
  it("the player may reroll their max HP first: rerolled 147 → 220", () => {
    const rolls = Array(9).fill(8);
    const r = evolve(at({ permanentMaxHpLoss: 40, currentHp: 80 }), { rerolledHpRolls: rolls });
    expect(r.surge).toMatchObject({ rerolled: true, fullMaxHp: 147, newMaxHp: 220 });
    expect(r.character.hpRolls).toEqual(rolls);
    expect(normalMaxHp(r.character, rs)).toBe(220);
    expect(r.state.currentHp).toBe(220);
  });
  it("a reroll can come out lower; that's the gamble", () => {
    expect(evolve(freshState(c, rs), { rerolledHpRolls: Array(9).fill(1) }).surge!.newMaxHp).toBe(126); // (10 + 9×3 + 47) × 1.5
  });
  it("rerolls are checked and can be rolled by the app", () => {
    expect(evolveCharacterPower(c, freshState(c, rs), rs, "flame", { rerolledHpRolls: [8, 8] })).toMatchObject({ ok: false, code: "surge.reroll" });
    expect(evolveCharacterPower(c, freshState(c, rs), rs, "flame", { rerolledHpRolls: Array(9).fill(9) })).toMatchObject({ ok: false, code: "surge.reroll" });
    expect(rollHpRolls(c, fixedRoller([1, 2, 3, 4, 5, 6, 7, 8, 1]))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 1]);
    const noReroll = hero("adept", 0, { evolutionTrack: track.map((e) => ({ ...e, hpSurge: { ...surge, allowReroll: false } })) });
    expect(evolveCharacterPower(noReroll, freshState(noReroll, rs), rs, "flame", { rerolledHpRolls: Array(9).fill(8) }))
      .toMatchObject({ ok: false, code: "surge.noReroll" });
  });
  it("last stand at the edge: (full max + one level) × 1.5, e.g. 120 + 8 = 128 → 192", () => {
    const edge = at({ currentRp: 0, currentHp: 5 });
    expect(evolve(edge, { lastStandLevelHp: 8 }).surge).toMatchObject({ lastStand: true, newMaxHp: 192 });
    // Without a roll, one level is the hit-die average + Con: 5 + 2 = 7 → (120 + 7) × 1.5 = 190
    expect(evolve(edge).surge!.newMaxHp).toBe(190);
  });
  it("leveling up between evolutions: the second uses his max HP at his new level, boost included", () => {
    const first = evolve(freshState(c, rs)); // level 10: 120 → 180
    const leveled = { ...first.character, level: 12 }; // two more levels at 5 + 2 each: 194
    expect(normalMaxHp(leveled, rs)).toBe(194);
    const second = ok(evolveCharacterPower(leveled, freshState(leveled, rs), rs, "flame"));
    expect(second.surge).toMatchObject({ fullMaxHp: 194, newMaxHp: 291 });
  });
  it("a second evolution at the same level builds on the first: 120 → 180 → 270", () => {
    const first = evolve(freshState(c, rs));
    const second = ok(evolveCharacterPower(first.character, first.state, rs, "flame"));
    expect(second.surge).toMatchObject({ oldMaxHp: 180, newMaxHp: 270 });
    expect(second.character.powers[0]).toMatchObject({ masteryStage: "expert", evolutionsApplied: 2 });
  });
});

describe("recording an evolution", () => {
  it("can happen at any earlier stage and jumps to the gated stage", () => {
    const novice = hero("novice");
    const r = ok(evolveCharacterPower(novice, freshState(novice, rs), rs, "flame"));
    expect(r.character.powers[0]).toMatchObject({ masteryStage: "specialist", evolutionsApplied: 1 });
  });
  it("keeps an optional story note in the power's history", () => {
    const r = evolve(freshState(c, rs), { note: "  Shielded the twins from the tidal wyrm. ", when: "Session 14" });
    expect(r.character.powers[0]!.evolutionLog).toEqual([
      { evolution: "Evolution 1", fromStage: "adept", toStage: "specialist", note: "Shielded the twins from the tidal wyrm.", when: "Session 14" },
    ]);
    expect(evolve(freshState(c, rs)).character.powers[0]!.evolutionLog[0]!.note).toBe("");
  });
  it("flags the power's abilities to grow, and only those", () => {
    const r = evolve(freshState(c, rs));
    expect(r.abilitiesToGrow).toEqual(["bolt"]);
    expect(r.character.abilities.map((a) => [a.id, a.pendingGrowth])).toEqual([["bolt", true], ["other", false]]);
  });
  it("refuses when the track is used up or the stage is already past", () => {
    const done = hero("expert", 2);
    expect(evolveCharacterPower(done, freshState(done, rs), rs, "flame")).toMatchObject({ ok: false, code: "evolution.no-evolution-left" });
    const past = hero("expert", 1);
    expect(evolveCharacterPower(past, freshState(past, rs), rs, "flame")).toMatchObject({ ok: false, code: "evolution.already-past" });
  });
  it("evolutions without a surge only change the stage, and can't take a reroll", () => {
    const plain = makeCharacter({ powers: [makePower({ masteryStage: "adept", evolutionTrack: twoEvolutionTrack })] });
    const r = ok(evolveCharacterPower(plain, freshState(plain, rs), rs, "flame"));
    expect(r.surge).toBeNull();
    expect(r.character.maxHpAdjustment).toBe(0);
    expect(evolveCharacterPower(plain, freshState(plain, rs), rs, "flame", { rerolledHpRolls: [] })).toMatchObject({ ok: false, code: "surge.none" });
  });
});
