import { describe, expect, it } from "vitest";
import { defaultRuleset } from "@mythos/rules-data";
import {
  addItem, endAbility, endBattle, fixedRoller, freshState, grantTempHp, heal, longRest, shortRest, takeDamage, useItem,
  type ActionResult,
} from "../src/index.js";
import { makeCharacter } from "./fixtures.js";

const rs = defaultRuleset();
const c = makeCharacter(); // level 1, d8, Con +2: 10 HP, 7 RP
const ok = <T,>(r: ActionResult<T>) => {
  if (!r.ok) throw new Error(r.message);
  return r;
};

describe("fresh state", () => {
  it("starts at full HP and RP", () => {
    expect(freshState(c, rs)).toMatchObject({ currentHp: 10, currentRp: 7, tempHp: 0, hitDiceSpent: 0 });
  });
});

describe("damage, healing, temporary HP", () => {
  it("temporary HP absorb damage first", () => {
    const s = ok(grantTempHp(freshState(c, rs), 4)).state;
    const r = ok(takeDamage(c, s, rs, 6));
    expect(r.state).toMatchObject({ tempHp: 0, currentHp: 8 });
    expect(r.events[0]!.message).toContain("4 absorbed");
  });
  it("HP stops at 0 and says so", () => {
    const r = ok(takeDamage(c, freshState(c, rs), rs, 50));
    expect(r.state.currentHp).toBe(0);
    expect(r.events.map((e) => e.kind)).toContain("hp.zero");
  });
  it("healing stops at max HP", () => {
    const hurt = ok(takeDamage(c, freshState(c, rs), rs, 3)).state;
    expect(ok(heal(c, hurt, rs, 10)).state.currentHp).toBe(10);
  });
  it("temporary HP don't stack", () => {
    const s = ok(grantTempHp(freshState(c, rs), 5)).state;
    expect(ok(grantTempHp(s, 3)).state.tempHp).toBe(5);
  });
  it("rejects negative amounts", () => {
    expect(takeDamage(c, freshState(c, rs), rs, -1)).toMatchObject({ ok: false, code: "amount.invalid" });
  });
});

describe("short rest", () => {
  it("restores ⅓ of max RP, rounded up, never above max", () => {
    expect(ok(shortRest(c, { ...freshState(c, rs), currentRp: 0 }, rs)).state.currentRp).toBe(3);
    expect(ok(shortRest(c, { ...freshState(c, rs), currentRp: 6 }, rs)).state.currentRp).toBe(7);
  });
  it("spends hit dice: roll + Con each", () => {
    const lvl3 = makeCharacter({ level: 3 }); // 24 HP
    const hurt = { ...freshState(lvl3, rs), currentHp: 4 };
    const r = ok(shortRest(lvl3, hurt, rs, { hitDiceRolls: [3, 8] }));
    expect(r.state).toMatchObject({ currentHp: 4 + 5 + 10, hitDiceSpent: 2 });
  });
  it("can roll the hit dice itself", () => {
    const lvl3 = makeCharacter({ level: 3 });
    const r = ok(shortRest(lvl3, { ...freshState(lvl3, rs), currentHp: 1 }, rs, { hitDice: 1, roller: fixedRoller([6]) }));
    expect(r.state.currentHp).toBe(9);
  });
  it("can't spend more hit dice than remain, or impossible rolls", () => {
    expect(shortRest(c, freshState(c, rs), rs, { hitDiceRolls: [4, 4] })).toMatchObject({ ok: false, code: "hitDice.notEnough" });
    expect(shortRest(c, freshState(c, rs), rs, { hitDiceRolls: [9] })).toMatchObject({ ok: false, code: "hitDice.roll" });
  });
});

describe("long rest", () => {
  it("refills HP, RP and hit dice, and ends active abilities and temp HP", () => {
    const tired = { ...freshState(c, rs), currentHp: 2, currentRp: 0, hitDiceSpent: 1, tempHp: 3, activeAbilities: ["soul-blade"] };
    expect(ok(longRest(c, tired, rs)).state).toMatchObject({ currentHp: 10, currentRp: 7, hitDiceSpent: 0, tempHp: 0, activeAbilities: [] });
  });
  it("without a trait, lost max HP comes back in full", () => {
    const r = ok(longRest(c, { ...freshState(c, rs), maxHpLostSinceRest: 4, currentHp: 6 }, rs));
    expect(r.state).toMatchObject({ maxHpLostSinceRest: 0, permanentMaxHpLoss: 0, currentHp: 10 });
  });
});

describe("elixirs and potions", () => {
  const stocked = (item: string, n = 1) => addItem({ ...freshState(c, rs), currentHp: 1, currentRp: 0 }, item, n);
  it("Potion of Healing: 2d4 + 2 HP", () => {
    const r = ok(useItem(c, stocked("potion-of-healing"), rs, "potion-of-healing", fixedRoller([1, 2])));
    expect(r.state.currentHp).toBe(6);
    expect(r.state.inventory["potion-of-healing"]).toBe(0);
  });
  it("Resonance Elixir: 1d4 + 2 RP", () => {
    expect(ok(useItem(c, stocked("resonance-elixir"), rs, "resonance-elixir", fixedRoller([3]))).state.currentRp).toBe(5);
  });
  it("Greater Resonance Elixir: half of max RP, rounded up", () => {
    expect(ok(useItem(c, stocked("greater-resonance-elixir"), rs, "greater-resonance-elixir")).state.currentRp).toBe(4);
  });
  it("never above max", () => {
    const s = addItem(freshState(c, rs), "resonance-elixir");
    expect(ok(useItem(c, { ...s, currentRp: 6 }, rs, "resonance-elixir", fixedRoller([4]))).state.currentRp).toBe(7);
  });
  it("fails without stock or for unknown items", () => {
    expect(useItem(c, freshState(c, rs), rs, "resonance-elixir")).toMatchObject({ ok: false, code: "item.none" });
    expect(useItem(c, freshState(c, rs), rs, "ambrosia")).toMatchObject({ ok: false, code: "item.unknown" });
  });
});

describe("active abilities", () => {
  it("can be ended one at a time or all at the end of a battle", () => {
    const s = { ...freshState(c, rs), activeAbilities: ["a", "b"] };
    expect(endAbility(s, "a").activeAbilities).toEqual(["b"]);
    expect(endBattle(s).activeAbilities).toEqual([]);
  });
});
