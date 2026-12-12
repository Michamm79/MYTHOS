import { describe, expect, it } from "vitest";
import { defaultRuleset } from "@mythos/rules-data";
import {
  abilityModifier, levelForXp, maxHitPoints, maxResonance, pointBuyCost, proficiencyBonus,
  resonanceNumbers, rpAfterShortRest, shortRestRpGain, xpForNextLevel,
} from "../src/index.js";
import { makeCharacter } from "./fixtures.js";

const rs = defaultRuleset();

describe("ability modifiers", () => {
  it.each([[1, -5], [8, -1], [9, -1], [10, 0], [11, 0], [12, 1], [15, 2], [20, 5], [30, 10]])(
    "score %i → %i", (score, mod) => expect(abilityModifier(score)).toBe(mod));
});

describe("SRD 5.2 progression", () => {
  it("proficiency bonus by level", () => {
    expect([1, 4, 5, 8, 9, 13, 17, 20].map((l) => proficiencyBonus(l, rs))).toEqual([2, 2, 3, 3, 4, 5, 6, 6]);
  });
  it("level from XP", () => {
    expect(levelForXp(0, rs)).toBe(1);
    expect(levelForXp(299, rs)).toBe(1);
    expect(levelForXp(300, rs)).toBe(2);
    expect(levelForXp(355000, rs)).toBe(20);
    expect(levelForXp(9_999_999, rs)).toBe(20);
  });
  it("XP for next level", () => {
    expect(xpForNextLevel(1, rs)).toBe(300);
    expect(xpForNextLevel(20, rs)).toBeNull();
  });
});

describe("point buy", () => {
  it("costs 27 for 15/15/15/8/8/8", () => {
    expect(pointBuyCost({ str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 }, rs)).toBe(27);
  });
  it("is null for scores outside 8–15", () => {
    expect(pointBuyCost({ str: 16, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }, rs)).toBeNull();
  });
});

describe("hit points", () => {
  it("level 1 = full hit die + Con modifier", () => {
    // Con 13 + 1 (background) = 14 → +2; d8 → 8 + 2
    expect(maxHitPoints(makeCharacter(), rs).max).toBe(10);
  });
  it("later levels take the fixed average (die/2 + 1) + Con", () => {
    const c = makeCharacter({ level: 3 });
    expect(maxHitPoints(c, rs).laterLevels).toEqual([7, 7]);
    expect(maxHitPoints(c, rs).max).toBe(24);
  });
  it("uses rolled values when given, average for null", () => {
    const c = makeCharacter({ level: 4, hpRolls: [1, null, 8], levelFeats: [{ level: 4, featId: "ability-score-improvement", abilityIncreases: { dex: 2 } }] });
    expect(maxHitPoints(c, rs).laterLevels).toEqual([3, 7, 10]);
  });
  it("never gives less than 1 HP per level", () => {
    const c = makeCharacter({ level: 2, hitDie: "d6", baseScores: { str: 15, dex: 14, con: 3, int: 8, wis: 12, cha: 10 },
      abilityScoreMethod: "manual", backgroundIncreases: { str: 2, dex: 1 }, hpRolls: [1] });
    expect(maxHitPoints(c, rs)).toMatchObject({ firstLevel: 2, laterLevels: [1] });
  });
  it("adds species HP per level (Dwarven Toughness)", () => {
    const c = makeCharacter({ speciesId: "dwarf", level: 3 });
    expect(maxHitPoints(c, rs).max).toBe(24 + 3);
  });
  it("raising Con raises HP for every level", () => {
    const before = makeCharacter({ level: 4, levelFeats: [{ level: 4, featId: "ability-score-improvement", abilityIncreases: { dex: 2 } }] });
    const after = makeCharacter({ level: 4, levelFeats: [{ level: 4, featId: "ability-score-improvement", abilityIncreases: { con: 2 } }] });
    expect(maxHitPoints(after, rs).max - maxHitPoints(before, rs).max).toBe(4);
  });
  it("applies the DM's max HP adjustment", () => {
    expect(maxHitPoints(makeCharacter({ maxHpAdjustment: -3 }), rs).max).toBe(7);
  });
});

describe("Resonance (RP)", () => {
  it.each([["d6", 8], ["d8", 7], ["d10", 6], ["d12", 6]] as const)(
    "level 1 with a %s body has %i RP (Novice 6–8)", (die, rp) => expect(maxResonance(makeCharacter({ hitDie: die }), rs).max).toBe(rp));
  it("grows by 2 per level, plus the growing hit-die perk", () => {
    // d8: 6 + 2×(L−1) + 1 + ⌊(L−1)/4⌋
    expect(maxResonance(makeCharacter({ level: 5 }), rs).max).toBe(6 + 8 + 1 + 1);
    expect(maxResonance(makeCharacter({ level: 20 }), rs).max).toBe(6 + 38 + 1 + 4);
  });
  it.each([
    ["d6", 1, 2], ["d6", 3, 3], ["d6", 20, 11],
    ["d8", 1, 1], ["d8", 5, 2], ["d8", 20, 5],
    ["d10", 20, 0], ["d12", 20, 0],
  ] as const)("%s perk at level %i is +%i RP", (die, level, perk) => {
    expect(maxResonance(makeCharacter({ hitDie: die, level }), rs).hitDiePerk).toBe(perk);
  });
  it("includes a DM bonus", () => {
    expect(maxResonance(makeCharacter({ rpBonus: 1 }), rs).max).toBe(8);
  });
  it.each([[6, 2], [7, 3], [8, 3], [9, 3], [15, 5], [45, 15]])(
    "short rest with max %i restores %i (⅓, rounded up)", (max, gain) => expect(shortRestRpGain(max, rs)).toBe(gain));
  it("short rest never exceeds max", () => {
    expect(rpAfterShortRest(6, 7, rs)).toBe(7);
    expect(rpAfterShortRest(0, 7, rs)).toBe(3);
  });
});

describe("resonance attack bonus and save DC", () => {
  it("uses 8 + PB + modifier", () => {
    expect(resonanceNumbers(16, 2)).toEqual({ attackBonus: 5, saveDc: 13 });
  });
});
