import { describe, expect, it } from "vitest";
import { defaultRuleset, type Ability } from "@mythos/rules-data";
import { applyEvolution, checkAbility, validateCharacter, type AbilityContext } from "../src/index.js";
import {
  flameSenseLike, makeAbility, makeCharacter, makePower, soulArmorLike, soulBladeLike, teamBuffLike, twoEvolutionTrack,
} from "./fixtures.js";

const rs = defaultRuleset();
const ctx = (o: { stage?: string; gear?: boolean; library?: Ability[] } = {}): AbilityContext => ({
  character: makeCharacter({ academyGear: o.gear ?? false }),
  power: makePower({ masteryStage: o.stage ?? "novice" }),
  rules: rs,
  ...(o.library ? { library: o.library } : {}),
});
const check = (a: Ability, o?: Parameters<typeof ctx>[0]) => checkAbility(a, ctx(o));
const paths = (r: ReturnType<typeof check>) => r.adjustments.map((a) => a.path);
const codes = (r: ReturnType<typeof check>) => r.issues.map((i) => i.code);

describe("the reference's Novice abilities pass unchanged", () => {
  const library = [soulBladeLike(), soulArmorLike(), teamBuffLike(), flameSenseLike()];
  it.each(library.map((a) => [a.name, a] as const))("%s", (_name, ability) => {
    const r = check(ability, { library });
    expect(r.adjustments).toEqual([]);
    expect(r.issues).toEqual([]);
    expect(r.ability).toEqual(ability);
  });
});

describe("persistent melee weapon (Soul Blade-like)", () => {
  it("keeps the die-step upgrade (d6 → d8 fits the Novice cap)", () => {
    expect(check(soulBladeLike()).ability.upgrades).toHaveLength(1);
  });
  it("rolls a single die and caps the die size", () => {
    const r = check(soulBladeLike({ components: [{ category: "melee-damage", summary: "", dice: { count: 2, die: "d10" }, range: { kind: "reach", feet: 15 } }] }));
    expect(r.ability.components[0]).toMatchObject({ dice: { count: 1, die: "d8" }, range: { feet: 10 } });
    expect(r.adjustments.find((a) => a.path.endsWith("dice.count"))?.reason).toMatch(/Persistent/);
    // At d8 the die-step upgrade has no room left, so it's removed.
    expect(r.ability.upgrades).toEqual([]);
  });
  it("minimum cost: base 1 + persistent 1 − melee 1 = 1, so 2 RP stands", () => {
    expect(check(soulBladeLike()).minimumCosts).toEqual([1]);
  });
  it("without gear, until-end-of-battle isn't shortened and 10-ft reach rounds back to 10", () => {
    expect(check(soulBladeLike()).cast).toMatchObject({ pushThroughRp: null, components: [{ range: { feet: 10 } }] });
  });
  it("shows uses per full RP pool", () => {
    expect(check(soulBladeLike()).usesPerFullPool).toBe(3); // 7 RP / 2
  });
});

describe("defense with two action options (Soul Armor-like)", () => {
  it("bonus action costs at least 2", () => {
    const r = check(soulArmorLike({ actions: [{ type: "action", rpCost: 1 }, { type: "bonus-action", rpCost: 1 }] }));
    expect(r.minimumCosts).toEqual([1, 2]);
    expect(r.ability.actions[1]!.rpCost).toBe(2);
    expect(paths(r)).toEqual(["actions[1].rpCost"]);
  });
  it("caps the bonus at the stage magnitude", () => {
    expect(check(soulArmorLike({ components: [{ category: "defense", summary: "", range: { kind: "self" }, magnitude: 5 }] })).ability.components[0]!.magnitude).toBe(2);
    expect(check(soulArmorLike({ components: [{ category: "defense", summary: "", range: { kind: "self" }, magnitude: 3 }] }), { stage: "expert" }).ability.components[0]!.magnitude).toBe(3);
  });
  it("caps duration at the stage limit", () => {
    const r = check(soulArmorLike({ duration: { kind: "rounds", rounds: 10 } }));
    expect(r.ability.duration).toEqual({ kind: "rounds", rounds: 3 });
  });
  it("is never shortened by going without gear (defense counts as a buff)", () => {
    expect(check(soulArmorLike()).cast).toMatchObject({ duration: { rounds: 3 }, pushThroughRp: null });
  });
  it("can't be refreshed without a set duration", () => {
    expect(codes(check(soulArmorLike({ duration: { kind: "concentration" } })))).toContain("refresh.noDuration");
  });
});

describe("buffs and debuffs: gear changes reach, never strength", () => {
  it("Novice without gear: self + partner", () => {
    const r = check(teamBuffLike({ components: [{ category: "buff", summary: "", range: { kind: "ranged", feet: 30 }, targets: 4, potency: "moderate" }] }));
    expect(r.ability.components[0]!.targets).toBe(2);
    expect(r.adjustments[0]!.reason).toBe("Buffs at Novice reach 2 without Academy gear.");
  });
  it.each([
    ["novice", false, 2], ["novice", true, 4], ["adept", false, 4], ["adept", true, 6], ["specialist", false, 4], ["specialist", true, 6],
    ["expert", false, 6], ["master", true, 6],
  ] as const)("buff reach at %s (gear: %s) is %i", (stage, gear, n) => {
    const r = check(teamBuffLike({ components: [{ category: "buff", summary: "", range: { kind: "ranged", feet: 30 }, targets: 6 }] }), { stage, gear });
    expect(r.ability.components[0]!.targets).toBe(n);
  });
  it.each([
    ["novice", false, 1], ["novice", true, 2], ["adept", false, 2], ["adept", true, 4], ["specialist", false, 3], ["specialist", true, 4],
    ["expert", false, 4], ["master", false, 6],
  ] as const)("debuff reach at %s (gear: %s) is %i", (stage, gear, n) => {
    const debuff = makeAbility({ components: [{ category: "debuff", summary: "−2 to attacks.", range: { kind: "ranged", feet: 30 }, targets: 6, magnitude: 2, delivery: "save", saveAbility: "wis" }] });
    expect(check(debuff, { stage, gear }).ability.components[0]!.targets).toBe(n);
  });
  it("the buff's range and duration are untouched without gear", () => {
    expect(check(teamBuffLike()).cast).toMatchObject({ components: [{ range: { feet: 30 } }], duration: { rounds: 2 }, pushThroughRp: null });
  });
  it("gear adds +2 at Novice, +1 at Adept and Specialist, nothing from Expert on", () => {
    expect(check(teamBuffLike(), { gear: true }).cast.rollBonus).toBe(2);
    expect(check(teamBuffLike(), { gear: true, stage: "adept" }).cast.rollBonus).toBe(1);
    expect(check(teamBuffLike(), { gear: true, stage: "specialist" }).cast.rollBonus).toBe(1);
    expect(check(teamBuffLike(), { gear: true, stage: "expert" }).cast.rollBonus).toBe(0);
  });
  it("buffs allow a single bonus die (Bless-style +1d4)", () => {
    const r = check(teamBuffLike({ components: [{ category: "buff", summary: "", dice: { count: 2, die: "d4" }, range: { kind: "ranged", feet: 30 }, targets: 2 }] }));
    expect(r.ability.components[0]!.dice).toEqual({ count: 1, die: "d4" });
  });
});

describe("detection with range upgrades (Flame Sense-like)", () => {
  it("detection reaches twice as far: 120 ft at Novice", () => {
    expect(check(flameSenseLike()).limits[0]!.rangeFeet).toBe(120);
  });
  it("trims range upgrades to the ceiling", () => {
    const r = check(flameSenseLike({ upgrades: [{ summary: "+30 ft.", rpCost: 1, kind: "range", amount: 30, maxTimes: 5 }] }));
    expect(r.ability.upgrades[0]!.maxTimes).toBe(2);
  });
  it("without gear at Novice: 60 ft becomes 45 ft, +1 RP restores it", () => {
    expect(check(flameSenseLike()).cast).toMatchObject({ components: [{ range: { feet: 45 } }], pushThroughRp: 1, duration: { kind: "concentration" } });
  });
  it("with gear: full range", () => {
    expect(check(flameSenseLike(), { gear: true }).cast.components[0]!.range.feet).toBe(60);
  });
  it("removes dice, since detection doesn't roll", () => {
    const r = check(flameSenseLike({ components: [{ category: "detection", summary: "", dice: { count: 1, die: "d6" }, range: { kind: "ranged", feet: 60 } }] }));
    expect(r.ability.components[0]!.dice).toBeUndefined();
    expect(paths(r)).toContain("components[0].dice");
  });
});

describe("damage and healing ceilings", () => {
  it("clamps an overpowered Novice attack and raises its cost", () => {
    const r = check(makeAbility({ components: [{ category: "ranged-damage", summary: "", dice: { count: 5, die: "d12" }, delivery: "attack", range: { kind: "ranged", feet: 150 } }],
      actions: [{ type: "action", rpCost: 2 }] }));
    expect(r.ability.components[0]).toMatchObject({ dice: { count: 3, die: "d8" }, range: { feet: 60 } });
    expect(r.ability.actions[0]!.rpCost).toBe(4); // 1 + 2 extra dice + 1 step above d6
    expect(paths(r)).toEqual(["components[0].dice.die", "components[0].dice.count", "components[0].range.feet", "actions[0].rpCost"]);
  });
  it("area damage rolls one die fewer and stays inside the area cap", () => {
    const r = check(makeAbility({ components: [{ category: "area-damage", summary: "", dice: { count: 3, die: "d6" }, delivery: "save", saveAbility: "dex", range: { kind: "self" }, area: { shape: "cone", feet: 30 } }],
      actions: [{ type: "action", rpCost: 2 }] }));
    expect(r.ability.components[0]).toMatchObject({ dice: { count: 2 }, area: { feet: 10 } });
  });
  it("healing: 2d8 at touch, but only 2d4 at range (Cure Wounds vs. Healing Word)", () => {
    const heal = (kind: "touch" | "ranged") => makeAbility({ components: [{ category: "healing", summary: "", dice: { count: 2, die: "d8" }, range: { kind, feet: kind === "ranged" ? 60 : 0 } }],
      actions: [{ type: "action", rpCost: 3 }] });
    expect(check(heal("touch")).ability.components[0]!.dice).toEqual({ count: 2, die: "d8" });
    expect(check(heal("ranged")).ability.components[0]!.dice).toEqual({ count: 2, die: "d4" });
  });
  it("without gear, timed damage effects lose range and duration; the die never shrinks", () => {
    const burn = makeAbility({ components: [{ category: "ranged-damage", summary: "", dice: { count: 1, die: "d8" }, range: { kind: "ranged", feet: 30 } }],
      duration: { kind: "rounds", rounds: 3 }, actions: [{ type: "action", rpCost: 2 }] });
    const r = check(burn);
    expect(r.cast).toMatchObject({ components: [{ range: { feet: 25 } }], duration: { rounds: 2 }, pushThroughRp: 1 });
    expect(r.ability.components[0]!.dice).toEqual({ count: 1, die: "d8" });
    expect(check(burn, { stage: "adept" }).cast.components[0]!.range.feet).toBe(25); // 30 × 0.9 = 27 → 25
    expect(check(burn, { stage: "expert" }).cast.pushThroughRp).toBeNull();
  });
});

describe("potency and categories", () => {
  const ofPotency = (potency: "major" | "abstract", category = "control") =>
    makeAbility({ components: [{ category, summary: "", range: { kind: "ranged", feet: 30 }, potency, delivery: "save", saveAbility: "wis" }], actions: [{ type: "action", rpCost: 5 }] });
  it("major effects are locked through Adept and open from Specialist", () => {
    expect(codes(check(ofPotency("major")))).toContain("potency.locked");
    expect(codes(check(ofPotency("major"), { stage: "adept" }))).toContain("potency.locked");
    expect(codes(check(ofPotency("major"), { stage: "specialist" }))).toEqual([]);
    expect(codes(check(ofPotency("major"), { stage: "expert" }))).toEqual([]);
  });
  it("major potency costs 1 more RP", () => {
    expect(check(ofPotency("major"), { stage: "expert" }).minimumCosts).toEqual([2]);
  });
  it("abstract effects open at Specialist and are always reviewed", () => {
    expect(codes(check(ofPotency("abstract", "abstract"), { stage: "adept" }))).toEqual(expect.arrayContaining(["category.locked", "dm.review", "potency.locked"]));
    expect(codes(check(ofPotency("abstract", "abstract"), { stage: "specialist" }))).toEqual(["dm.review"]);
    expect(codes(check(ofPotency("abstract", "abstract"), { stage: "expert" }))).toEqual(["dm.review"]);
  });
  it("an effect type with no profile yet uses the general limits", () => {
    const swarm = makeAbility({ components: [{ category: "insect-swarm", summary: "", dice: { count: 4, die: "d4" }, range: { kind: "ranged", feet: 90 } }], actions: [{ type: "action", rpCost: 4 }] });
    const r = check(swarm);
    expect(codes(r)).toEqual(["category.unprofiled"]);
    expect(r.ability.components[0]).toMatchObject({ dice: { count: 3 }, range: { feet: 60 } });
  });
  it("the DM can override the ceilings for a component", () => {
    const r = check(makeAbility({ components: [{ category: "ranged-damage", summary: "", dice: { count: 4, die: "d12" }, range: { kind: "ranged", feet: 200 }, overrideCeilings: true }],
      actions: [{ type: "action", rpCost: 9 }] }));
    expect(r.ability.components[0]).toMatchObject({ dice: { count: 4, die: "d12" }, range: { feet: 200 } });
    expect(codes(r)).toEqual(["dm.override"]);
  });
});

describe("evolutions raise the ceilings", () => {
  it("after Evolution 1 (Adept → Specialist), a power can roll d10s out to 115 ft", () => {
    const power = makePower({ masteryStage: "adept", evolutionTrack: twoEvolutionTrack });
    const evolved = applyEvolution(power, rs);
    if (!evolved.ok) throw new Error(evolved.message);
    const bolt = makeAbility({ components: [{ category: "ranged-damage", summary: "", dice: { count: 1, die: "d10" }, range: { kind: "ranged", feet: 115 } }], actions: [{ type: "action", rpCost: 3 }] });
    const before = checkAbility(bolt, { character: makeCharacter(), power, rules: rs });
    const after = checkAbility(bolt, { character: makeCharacter(), power: evolved.power, rules: rs });
    expect(before.ability.components[0]).toMatchObject({ dice: { die: "d8" }, range: { feet: 75 } });
    expect(after.adjustments).toEqual([]);
    expect(after.ceilingSource).toBe("Evolution 1 (from Adept ceilings)");
  });
});

describe("movement (e.g. Fly) is limited, never forbidden", () => {
  const fly = (feet: number, extra: Record<string, unknown> = {}) =>
    makeAbility({ components: [{ category: "movement", summary: "Flies on flame", range: { kind: "self", feet: 0 }, speed: { mode: "fly", feet } }],
      actions: [{ type: "action", rpCost: 1 }], duration: { kind: "rounds", rounds: 10 }, ...extra });
  it("is allowed even at Novice, with speed and duration capped", () => {
    const r = check(fly(60));
    expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(r.ability.components[0]!.speed).toEqual({ mode: "fly", feet: 10 });
    expect(r.ability.duration).toEqual({ kind: "rounds", rounds: 3 });
  });
  it("speed ceilings rise with mastery: Specialist 30 ft, Master 60 ft", () => {
    expect(check(fly(60), { stage: "specialist" }).ability.components[0]!.speed!.feet).toBe(30);
    expect(check(fly(60), { stage: "master" }).adjustments.filter((a) => a.path.includes("speed"))).toEqual([]);
  });
  it("speed upgrades stop at the ceiling, and no gear trims speed", () => {
    const r = check(fly(20, { upgrades: [{ summary: "+5 ft", rpCost: 1, kind: "speed", amount: 5, maxTimes: 5 }] }), { stage: "specialist" });
    expect(r.ability.upgrades[0]!.maxTimes).toBe(2);
    expect(r.cast.components[0]!.speedFeet).toBe(20); // Specialist without gear: ×0.9 rounds back to 20
    expect(check(fly(30), { stage: "specialist" }).cast.notes.join(" ")).toMatch(/fly 30 → 25 ft/);
  });
});

describe("other checks", () => {
  it("upgrade costs at least 1 RP", () => {
    const r = check(soulBladeLike({ upgrades: [{ summary: "", rpCost: 0, kind: "die-step" }] }));
    expect(r.ability.upgrades[0]!.rpCost).toBe(1);
  });
  it("an upgrade on something the component lacks is an error", () => {
    expect(codes(check(soulArmorLike({ upgrades: [{ summary: "", rpCost: 1, kind: "die-step" }] })))).toContain("upgrade.inapplicable");
  });
  it("concurrency: can't exclude itself; unknown ids are flagged", () => {
    expect(codes(check(teamBuffLike({ exclusiveWith: ["team-buff"] })))).toContain("exclusive.self");
    expect(codes(check(teamBuffLike(), { library: [] }))).toEqual(["exclusive.unknown"]);
  });
  it("gear users are warned past the gear's extra-RP allowance", () => {
    const r = check(flameSenseLike({ upgrades: [{ summary: "", rpCost: 2, kind: "range", amount: 30, maxTimes: 2 }] }), { gear: true });
    expect(codes(r)).toEqual(["gear.extraRp"]);
  });
  it("each action type is listed once", () => {
    expect(codes(check(soulArmorLike({ actions: [{ type: "action", rpCost: 1 }, { type: "action", rpCost: 2 }] })))).toContain("actions.duplicate");
  });
  it("a free ability has unlimited uses", () => {
    // Minimum cost rules can be set to zero by the DM; then the ability is free.
    const free = structuredClone(rs);
    free.abilityRules.costs = { ...free.abilityRules.costs, base: 0, minimum: 0 };
    const r = checkAbility(makeAbility({ actions: [{ type: "action", rpCost: 0 }] }), { character: makeCharacter(), power: makePower(), rules: free });
    expect(r.usesPerFullPool).toBeNull();
  });
});

describe("characters with powers, abilities and mutations", () => {
  it("validates", () => {
    const c = makeCharacter({
      powers: [makePower()],
      abilities: [soulBladeLike(), teamBuffLike({ exclusiveWith: [] })],
      mutations: [{ id: "gills", name: "Gills", description: "Breathes underwater.", acquired: "Ate a Geld-touched eel." }],
    });
    expect(validateCharacter(c, rs)).toEqual([]);
  });
  it("flags abilities of unknown powers and duplicate ids", () => {
    const c = makeCharacter({ powers: [makePower()], abilities: [soulBladeLike({ powerId: "nope" }), soulBladeLike({ powerId: "nope" })] });
    expect(validateCharacter(c, rs).map((i) => i.code)).toEqual(expect.arrayContaining(["ability.power.unknown", "ability.duplicate"]));
  });
});

describe("without gear: rounding to playable units", () => {
  const ranged = (feet: number, rounds?: number, areaFeet?: number) =>
    makeAbility({
      components: [{ category: "ranged-damage", summary: "", dice: { count: 1, die: "d6" }, range: { kind: "ranged", feet },
        ...(areaFeet ? { area: { shape: "radius" as const, feet: areaFeet } } : {}) }],
      duration: rounds ? { kind: "rounds", rounds } : { kind: "instant" },
    });
  it.each([[5, 5], [10, 10], [15, 10], [20, 15], [25, 20], [30, 25], [60, 45]])(
    "Novice range %i ft → %i ft (×0.75, small sizes untouched)", (full, cut) => {
      expect(check(ranged(full)).cast.components[0]!.range.feet).toBe(cut);
    });
  it.each([[1, 1], [2, 2], [3, 2]])("Novice duration %i → %i rounds", (full, cut) => {
    expect(check(ranged(30, full)).cast.duration).toEqual({ kind: "rounds", rounds: full === 3 ? cut : full });
  });
  it("Novice areas shrink too, but a 10-ft area stays 10 ft", () => {
    expect(check(ranged(30, undefined, 10)).cast.components[0]!.areaFeet).toBe(10);
  });
  it("melee reach never shrinks", () => {
    const sweep = makeAbility({ components: [{ category: "melee-damage", summary: "", dice: { count: 1, die: "d8" }, range: { kind: "reach", feet: 15 } }], actions: [{ type: "action", rpCost: 2 }] });
    expect(checkAbility(sweep, { character: makeCharacter(), power: makePower({ masteryStage: "expert" }), rules: rs }).cast.components[0]!.range.feet).toBe(15);
  });
  it("the guaranteed cut applies where rounding would erase it (gentler multiplier set by the DM)", () => {
    const gentle = structuredClone(rs);
    gentle.abilityRules.gear.noGear.scopeMultiplierByStage.novice = 0.9;
    const r = checkAbility(ranged(30, 3), { character: makeCharacter(), power: makePower(), rules: gentle });
    // 30 × 0.9 = 27 → 25 already; 3 × 0.9 = 2.7 → 3 would be no cut, so the guaranteed cut makes it 2.
    expect(r.cast).toMatchObject({ components: [{ range: { feet: 25 } }], duration: { rounds: 2 } });
    const r2 = checkAbility(ranged(15), { character: makeCharacter(), power: makePower(), rules: gentle });
    expect(r2.cast.components[0]!.range.feet).toBe(10); // 13.5 → 15 would be no cut; guaranteed −5
  });
  it("Adept has no guaranteed cut: 15 ft stays 15 ft", () => {
    expect(check(ranged(15), { stage: "adept" }).cast.components[0]!.range.feet).toBe(15);
  });
});
