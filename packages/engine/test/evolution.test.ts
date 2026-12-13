import { describe, expect, it } from "vitest";
import { defaultRuleset, type CharacterState, type CharacterStateInput, type PowerInput } from "@mythos/rules-data";
import { evolveCharacterPower, freshState, normalMaxHp, type ActionResult } from "../src/index.js";
import { makeCharacter, makePower, twoEvolutionTrack } from "./fixtures.js";

const rs = defaultRuleset();
const ok = <T,>(r: ActionResult<T>) => {
  if (!r.ok) throw new Error(r.message);
  return r;
};
const surge = { multiplier: 1.5, significantLossFraction: 0.25, lastStandExtraLevels: 1 };
const track: PowerInput["evolutionTrack"] = twoEvolutionTrack!.map((e) => ({ ...e, hpSurge: surge }));

// Level 10, d8, Con +2; normal max HP set to 120 to match the reference's examples.
const hero = (stage = "specialist", applied = 0) =>
  makeCharacter({
    level: 10,
    maxHpAdjustment: 47, // 73 + 47 = 120
    levelFeats: [
      { level: 4, featId: "ability-score-improvement", abilityIncreases: { dex: 2 } },
      { level: 8, featId: "ability-score-improvement", abilityIncreases: { dex: 2 } },
    ],
    powers: [makePower({ masteryStage: stage, evolutionTrack: track, evolutionsApplied: applied, traits: [{ type: "life-force-drain" }] })],
  });
const c = hero();
const at = (o: Partial<CharacterStateInput>): CharacterState => ({ ...freshState(c, rs), ...o } as CharacterState);
const evolve = (s: CharacterState, opts = {}) => ok(evolveCharacterPower(c, s, rs, "flame", opts));

describe("evolution HP surge (reference examples)", () => {
  it("no max HP lost: 120 → 180, and it becomes the new baseline", () => {
    const r = evolve(freshState(c, rs));
    expect(r.surge).toMatchObject({ situation: "no-loss", oldMaxHp: 120, newMaxHp: 180 });
    expect(normalMaxHp(r.character, rs)).toBe(180);
    expect(r.character.powers[0]).toMatchObject({ masteryStage: "expert", evolutionsApplied: 1 });
    expect(r.state.currentHp).toBe(180);
  });
  it("significant loss: normal max × 1.5 (120 → 180), or a reroll (134 → 201)", () => {
    expect(evolve(at({ permanentMaxHpLoss: 40, currentHp: 80 })).surge).toMatchObject({ situation: "significant-loss", newMaxHp: 180 });
    expect(evolve(at({ permanentMaxHpLoss: 40, currentHp: 80 }), { rerolledMaxHp: 134 }).surge!.newMaxHp).toBe(201);
  });
  it("smaller loss: current max × 1.5", () => {
    expect(evolve(at({ permanentMaxHpLoss: 10, currentHp: 110 })).surge).toMatchObject({ situation: "minor-loss", newMaxHp: 165 });
  });
  it("last stand at the edge: (normal max + one level) × 1.5, e.g. 120 + 8 = 128 → 192", () => {
    const edge = at({ currentRp: 0, currentHp: 5 });
    expect(evolve(edge, { lastStandLevelHp: 8 }).surge).toMatchObject({ situation: "last-stand", newMaxHp: 192 });
    // Without a roll, one level is the hit-die average + Con: 5 + 2 = 7 → (120 + 7) × 1.5 = 190
    expect(evolve(edge).surge!.newMaxHp).toBe(190);
  });
  it("clears earlier attrition and adds the gained HP to current HP", () => {
    const r = evolve(at({ permanentMaxHpLoss: 40, maxHpLostSinceRest: 5, currentHp: 30 }));
    expect(r.state).toMatchObject({ permanentMaxHpLoss: 0, maxHpLostSinceRest: 0 });
    expect(r.state.currentHp).toBe(30 + (180 - 75));
  });
  it("needs the power to be at the stage before the gate, and runs out after two", () => {
    expect(evolveCharacterPower(hero("adept"), freshState(c, rs), rs, "flame")).toMatchObject({ ok: false, code: "evolution.not-ready" });
    const done = hero("master", 2);
    expect(evolveCharacterPower(done, freshState(done, rs), rs, "flame")).toMatchObject({ ok: false, code: "evolution.no-evolution-left" });
  });
  it("evolutions without a surge only change the stage", () => {
    const plain = makeCharacter({ powers: [makePower({ masteryStage: "specialist", evolutionTrack: twoEvolutionTrack })] });
    const r = ok(evolveCharacterPower(plain, freshState(plain, rs), rs, "flame"));
    expect(r.surge).toBeNull();
    expect(r.character.maxHpAdjustment).toBe(0);
  });
});
