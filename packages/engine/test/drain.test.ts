import { describe, expect, it } from "vitest";
import { defaultRuleset, type CharacterState, type CharacterStateInput } from "@mythos/rules-data";
import {
  castAbility, freshState, longRest, shortRest, traitStatuses, validateCharacter, type ActionResult,
} from "../src/index.js";
import { makeAbility, makeCharacter, makePower } from "./fixtures.js";

const rs = defaultRuleset();
const ok = <T,>(r: ActionResult<T>) => {
  if (!r.ok) throw new Error(r.message);
  return r;
};

// Level 10, d8 (drain costs 5 HP per RP), normal max HP set to 100 to match the reference's examples.
const drainer = (config: Record<string, unknown> = {}) =>
  makeCharacter({
    level: 10,
    maxHpAdjustment: 27, // 73 from level/Con + 27 = 100
    levelFeats: [
      { level: 4, featId: "ability-score-improvement", abilityIncreases: { dex: 2 } },
      { level: 8, featId: "ability-score-improvement", abilityIncreases: { dex: 2 } },
    ],
    powers: [makePower({ traits: [{ type: "life-force-drain", config }] })],
    abilities: [makeAbility({ status: "approved", actions: [{ type: "action", rpCost: 2 }] })],
  });
const c = drainer();
const at = (o: Partial<CharacterStateInput>): CharacterState => ({ ...freshState(c, rs), ...o } as CharacterState);
const cast = (s: CharacterState, o: { rollNormally?: boolean } = {}) => ok(castAbility(c, s, rs, { abilityId: "bolt", ...o }));
const status = (s: CharacterState) => traitStatuses(c, s, rs)[0]!;

describe("life-force drain", () => {
  it("is a valid trait on the character", () => {
    expect(validateCharacter(c, rs)).toEqual([]);
    expect(freshState(c, rs)).toMatchObject({ currentHp: 100 });
  });

  it("Stage 1: abilities spend RP normally", () => {
    const r = cast(freshState(c, rs));
    expect(r.paid).toEqual({ rp: 2, hp: 0, maxHp: 0 });
    expect(status(r.state)).toMatchObject({ stage: "Stage 1: Resonance", rollMode: "normal", dmCall: false });
  });

  it("Stage 2: with RP empty, each missing RP costs HP (hit-die average: 5)", () => {
    const r = cast(at({ currentRp: 0 }));
    expect(r.paid).toEqual({ rp: 0, hp: 10, maxHp: 0 });
    expect(r.state.currentHp).toBe(90);
    expect(status(r.state)).toMatchObject({ stage: "Stage 2: life force (HP)", rollMode: "disadvantage" });
  });

  it("uses what RP is left before drawing on life force", () => {
    const r = cast(at({ currentRp: 1 }));
    expect(r.paid).toEqual({ rp: 1, hp: 5, maxHp: 0 });
  });

  it("rolling normally while draining costs one more RP-equivalent", () => {
    const draining = cast(at({ currentRp: 0 })).state;
    const r = cast(draining, { rollNormally: true });
    expect(r.cost.total).toBe(3);
    expect(r.rollMode).toBe("normal");
    expect(r.paid.hp).toBe(15);
  });

  it("Stage 3: at 10% HP or below, missing RP lowers max HP instead", () => {
    const r = cast(at({ currentRp: 0, currentHp: 12 }));
    // first RP: HP 12 → 7 (still above 10); second: at 7 HP, max HP drops 100 → 95
    expect(r.paid).toEqual({ rp: 0, hp: 5, maxHp: 5 });
    expect(r.state).toMatchObject({ currentHp: 7, maxHpLostSinceRest: 5 });
    expect(r.events.map((e) => e.kind)).toContain("drain.stage3");
  });

  it("the edge (5% HP or below) is the DM's call; the software doesn't decide", () => {
    const edge = at({ currentRp: 0, currentHp: 4 });
    expect(status(edge)).toMatchObject({ stage: "The edge", dmCall: true });
    const r = cast(edge);
    expect(r.events.map((e) => e.kind)).toContain("drain.edge");
  });

  it("regaining RP ends the disadvantage", () => {
    const draining = cast(at({ currentRp: 0 })).state;
    const rested = ok(shortRest(c, draining, rs)).state;
    expect(status(rested).rollMode).toBe("normal");
  });

  describe("max HP recovery on a long rest (diminishing)", () => {
    it("lose 25 of 100 → 12 returns", () => {
      const r = ok(longRest(c, at({ maxHpLostSinceRest: 25, currentHp: 50 }), rs));
      expect(r.state).toMatchObject({ maxHpLostSinceRest: 0, permanentMaxHpLoss: 13, currentHp: 87 });
    });
    it("lose 75 of 100 → 25 returns", () => {
      const r = ok(longRest(c, at({ maxHpLostSinceRest: 75, currentHp: 5 }), rs));
      expect(r.state).toMatchObject({ permanentMaxHpLoss: 50, currentHp: 50 });
    });
    it("lose 40 of 100 → 16 returns (middle tier, 2/5)", () => {
      expect(ok(longRest(c, at({ maxHpLostSinceRest: 40 }), rs)).state.permanentMaxHpLoss).toBe(24);
    });
    it("attrition stacks across rests until an evolution", () => {
      const r = ok(longRest(c, at({ permanentMaxHpLoss: 13, maxHpLostSinceRest: 10 }), rs));
      // 10 of 87 (≈11%) → half returns
      expect(r.state).toMatchObject({ permanentMaxHpLoss: 18, currentHp: 82 });
    });
  });

  describe("configuration", () => {
    it("can use a fixed HP cost per RP", () => {
      const fixed = drainer({ hpPerRp: 3 });
      expect(ok(castAbility(fixed, { ...freshState(fixed, rs), currentRp: 0 }, rs, { abilityId: "bolt" })).paid.hp).toBe(6);
    });
    it("bad settings are reported on the character", () => {
      expect(validateCharacter(drainer({ edgeAt: 3 }), rs).map((i) => i.code)).toContain("trait.config");
    });
    it("unknown traits are reported", () => {
      const odd = makeCharacter({ powers: [makePower({ traits: [{ type: "moon-tide" }] })] });
      expect(validateCharacter(odd, rs).map((i) => i.code)).toContain("trait.unknown");
    });
  });
});
