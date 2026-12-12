import { describe, expect, it } from "vitest";
import { defaultRuleset } from "@mythos/rules-data";
import { applyEvolution, currentCues, powerCeiling, promotePower, validatePower } from "../src/index.js";
import { makeCharacter, makePower, twoEvolutionTrack } from "./fixtures.js";

const rs = defaultRuleset();
const codes = (p: ReturnType<typeof makePower>) => validatePower(p, makeCharacter(), rs).map((i) => i.code);

describe("ordinary powers", () => {
  it("the DM promotes them through all four stages", () => {
    let p = makePower();
    const seen = [p.masteryStage];
    for (;;) {
      const r = promotePower(p, rs);
      if (!r.ok) {
        expect(r.reason).toBe("max-stage");
        break;
      }
      p = r.power;
      seen.push(p.masteryStage);
    }
    expect(seen).toEqual(["novice", "adept", "expert", "master"]);
  });
  it("use the general stage table", () => {
    expect(powerCeiling(makePower({ masteryStage: "expert" }), rs)).toMatchObject({ ceiling: { dieCap: "d10", rangeFeet: 135 }, source: "Expert stage table" });
  });
  it("have no evolutions to apply", () => {
    expect(applyEvolution(makePower({ masteryStage: "adept" }), rs)).toMatchObject({ ok: false, reason: "no-evolution-left" });
  });
});

describe("powers with an evolution track", () => {
  const gated = (stage = "novice", applied = 0) => makePower({ masteryStage: stage, evolutionTrack: twoEvolutionTrack, evolutionsApplied: applied });

  it("promote normally until a gated stage", () => {
    const r = promotePower(gated(), rs);
    expect(r.ok && r.power.masteryStage).toBe("adept");
    expect(promotePower(gated("adept"), rs)).toMatchObject({ ok: false, reason: "needs-evolution", evolution: { name: "Evolution 1" } });
  });
  it("can only evolve from the stage just before the gate", () => {
    expect(applyEvolution(gated("novice"), rs)).toMatchObject({ ok: false, reason: "not-ready" });
  });
  it("evolutions unlock Expert, then Master, then run out", () => {
    const e1 = applyEvolution(gated("adept"), rs);
    expect(e1).toMatchObject({ ok: true, power: { masteryStage: "expert", evolutionsApplied: 1 } });
    if (!e1.ok) throw new Error();
    expect(promotePower(e1.power, rs)).toMatchObject({ ok: false, reason: "needs-evolution", evolution: { name: "Evolution 2" } });
    const e2 = applyEvolution(e1.power, rs);
    expect(e2).toMatchObject({ ok: true, power: { masteryStage: "master", evolutionsApplied: 2 } });
    if (!e2.ok) throw new Error();
    expect(applyEvolution(e2.power, rs)).toMatchObject({ ok: false, reason: "no-evolution-left" });
  });
  it("evolution ceilings match the reference: die +1/+2, range ×1.5/×2, duration +1 or ×1.5 / ×2", () => {
    expect(powerCeiling(gated("expert", 1), rs)).toMatchObject({
      ceiling: { dieCap: "d10", rangeFeet: 135, durationRounds: 6 }, source: "Evolution 1 (from Adept ceilings)" });
    expect(powerCeiling(gated("master", 2), rs).ceiling).toMatchObject({ dieCap: "d12", rangeFeet: 180, durationRounds: 8 });
  });
  it("evolution ceilings are configurable per power", () => {
    const custom = makePower({ masteryStage: "expert", evolutionsApplied: 1, evolutionTrack: [
      { name: "Awakening", gatesStage: "expert", ceilings: { from: "adept", dieSteps: 2, rangeMultiplier: 3, duration: { addRounds: 1 } } }] });
    expect(powerCeiling(custom, rs).ceiling).toMatchObject({ dieCap: "d12", rangeFeet: 270, durationRounds: 5 });
  });
  it("validation catches a gated stage without its evolution", () => {
    expect(codes(gated("expert", 0))).toContain("evolution.required");
    expect(codes(gated("expert", 1))).toEqual([]);
    expect(codes(gated("novice", 3))).toContain("evolution.tooMany");
  });
  it("validation catches a badly ordered track", () => {
    const bad = makePower({ evolutionTrack: [{ name: "B", gatesStage: "master" }, { name: "A", gatesStage: "expert" }] });
    expect(codes(bad)).toContain("evolution.order");
    expect(codes(makePower({ evolutionTrack: [{ name: "X", gatesStage: "novice" }] }))).toContain("evolution.firstStage");
  });
});

describe("power validation", () => {
  it("flags unknown stages and affinities", () => {
    expect(codes(makePower({ masteryStage: "apprentice" }))).toContain("power.stage.unknown");
    expect(codes(makePower({ affinityId: "insects" }))).toContain("power.affinity.unknown");
  });
  it("warns when the character doesn't list the affinity", () => {
    expect(codes(makePower({ affinityId: "water" }))).toEqual(["power.affinity.notOnCharacter"]);
  });
  it("narrative cues are returned for the current stage", () => {
    const p = makePower({ narrativeCues: [
      { stage: "novice", label: "Tattoos", text: "Black" }, { stage: "expert", label: "Tattoos", text: "Yellow" },
      { stage: "any", label: "Warning", text: "Tattoos fade when the power is burned without cause." }] });
    expect(currentCues(p).map((c) => c.text)).toEqual(["Black", "Tattoos fade when the power is burned without cause."]);
  });
});
