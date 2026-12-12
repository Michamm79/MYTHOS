import { describe, expect, it } from "vitest";
import { defaultRuleset } from "@mythos/rules-data";
import { deriveCharacterSheet, featSlots, hasErrors, previewLevelUp, skillPickCount, validateCharacter } from "../src/index.js";
import { makeCharacter } from "./fixtures.js";

const rs = defaultRuleset();
const codes = (c: Parameters<typeof validateCharacter>[0]) => validateCharacter(c, rs).map((i) => i.code);

describe("valid character", () => {
  it("has no issues", () => {
    expect(validateCharacter(makeCharacter(), rs)).toEqual([]);
  });

  it("derives the sheet", () => {
    const s = deriveCharacterSheet(makeCharacter(), rs);
    expect(s.abilityScores).toEqual({ str: 17, dex: 14, con: 14, int: 8, wis: 12, cha: 10 });
    expect(s.proficiencyBonus).toBe(2);
    expect(s.hitPoints.max).toBe(10);
    expect(s.resonance.max).toBe(7);
    expect(s.armorClass).toBe(12);
    expect(s.initiative).toBe(2);
    expect(s.passivePerception).toBe(13);
    expect(s.speed).toBe(30);
    expect(s.darkvision).toBe(120);
    expect(s.savingThrows.str).toEqual({ modifier: 5, proficient: true });
    expect(s.savingThrows.wis).toEqual({ modifier: 1, proficient: false });
    expect(s.skills.find((k) => k.id === "athletics")).toMatchObject({ modifier: 5, proficient: true, source: "background: Soldier" });
    expect(s.resonanceByAbility.str).toEqual({ attackBonus: 5, saveDc: 13 });
    expect(s.feats.map((f) => f.name)).toEqual(["Savage Attacker"]);
  });
});

describe("hit-die trade-offs", () => {
  it.each([["d6", 3], ["d8", 3], ["d10", 3], ["d12", 2]] as const)("%s body picks %i skills", (die, n) => {
    expect(skillPickCount(makeCharacter({ hitDie: die }), rs)).toBe(n);
  });
  it("flags the wrong number of skills for the chosen body", () => {
    expect(codes(makeCharacter({ hitDie: "d12" }))).toContain("skills.count");
  });
});

describe("ability score generation", () => {
  it("rejects a fake standard array", () => {
    expect(codes(makeCharacter({ baseScores: { str: 15, dex: 15, con: 13, int: 8, wis: 12, cha: 10 } }))).toContain("scores.standardArray");
  });
  it("accepts a full point buy and flags overspend", () => {
    const ok = makeCharacter({ abilityScoreMethod: "point-buy", baseScores: { str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 } });
    expect(validateCharacter(ok, rs)).toEqual([]);
    const over = makeCharacter({ abilityScoreMethod: "point-buy", baseScores: { str: 15, dex: 15, con: 15, int: 15, wis: 8, cha: 8 } });
    expect(codes(over)).toContain("scores.pointBuy.budget");
  });
  it("warns about unspent points", () => {
    const c = makeCharacter({ abilityScoreMethod: "point-buy", baseScores: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 } });
    expect(validateCharacter(c, rs)).toEqual([expect.objectContaining({ severity: "warning", code: "scores.pointBuy.unspent" })]);
  });
  it("checks rolled range and warns on manual entry", () => {
    expect(codes(makeCharacter({ abilityScoreMethod: "rolled", baseScores: { str: 19, dex: 14, con: 13, int: 8, wis: 12, cha: 10 } }))).toContain("scores.rolled.range");
    expect(codes(makeCharacter({ abilityScoreMethod: "manual" }))).toEqual(["scores.manual"]);
  });
});

describe("background increases", () => {
  it("accepts +1/+1/+1", () => {
    expect(validateCharacter(makeCharacter({ backgroundIncreases: { str: 1, dex: 1, con: 1 } }), rs)).toEqual([]);
  });
  it("rejects abilities outside the background's options", () => {
    expect(codes(makeCharacter({ backgroundIncreases: { str: 2, wis: 1 } }))).toContain("background.increases.options");
  });
  it("rejects other patterns", () => {
    expect(codes(makeCharacter({ backgroundIncreases: { str: 3 } }))).toContain("background.increases.pattern");
    expect(codes(makeCharacter({ backgroundIncreases: { str: 2, dex: 2 } }))).toContain("background.increases.pattern");
  });
});

describe("species", () => {
  it("Human needs a skill and an origin feat", () => {
    expect(codes(makeCharacter({ speciesId: "human" }))).toEqual(expect.arrayContaining(["species.skills.count", "species.originFeat.missing"]));
    const ok = makeCharacter({ speciesId: "human", speciesSkillChoices: ["stealth"], speciesOriginFeat: { featId: "alert" } });
    expect(validateCharacter(ok, rs)).toEqual([]);
    expect(deriveCharacterSheet(ok, rs).initiative).toBe(2 + 2); // Alert adds PB
  });
  it("Human can't take a general feat as its origin feat", () => {
    const c = makeCharacter({ speciesId: "human", speciesSkillChoices: ["stealth"], speciesOriginFeat: { featId: "grappler" } });
    expect(codes(c)).toContain("species.originFeat.category");
  });
  it("Skilled origin feat needs three skill picks, none duplicated", () => {
    const base = { speciesId: "human", speciesSkillChoices: ["stealth"] };
    expect(codes(makeCharacter({ ...base, speciesOriginFeat: { featId: "skilled", skillChoices: ["arcana"] } }))).toContain("feat.skills.count");
    expect(codes(makeCharacter({ ...base, speciesOriginFeat: { featId: "skilled", skillChoices: ["arcana", "history", "athletics"] } }))).toContain("skills.duplicate");
    expect(validateCharacter(makeCharacter({ ...base, speciesOriginFeat: { featId: "skilled", skillChoices: ["arcana", "history", "nature"] } }), rs)).toEqual([]);
  });
  it("Elf Keen Senses is limited to its list", () => {
    expect(codes(makeCharacter({ speciesId: "elf", speciesSkillChoices: ["arcana"] }))).toContain("species.skills.option");
    expect(validateCharacter(makeCharacter({ speciesId: "elf", speciesSkillChoices: ["insight"] }), rs)).toEqual([]);
  });
  it("rejects a size the species can't be", () => {
    expect(codes(makeCharacter({ size: "Small" }))).toContain("species.size");
  });
  it("only species that grant one may take an origin feat", () => {
    expect(codes(makeCharacter({ speciesOriginFeat: { featId: "alert" } }))).toContain("species.originFeat.notAllowed");
  });
});

describe("proficiency picks", () => {
  it("requires exactly two distinct saving throws", () => {
    expect(codes(makeCharacter({ savingThrowProficiencies: ["str"] }))).toContain("saves.count");
    expect(codes(makeCharacter({ savingThrowProficiencies: ["str", "str"] }))).toContain("saves.duplicate");
  });
  it("rejects picking a skill the background already grants", () => {
    expect(codes(makeCharacter({ skillProficiencies: ["athletics", "survival", "acrobatics"] }))).toContain("skills.duplicate");
  });
  it("rejects unknown skills", () => {
    expect(codes(makeCharacter({ skillProficiencies: ["juggling", "survival", "acrobatics"] }))).toContain("skills.unknown");
  });
});

describe("level feats (classless)", () => {
  const asi = (level: number, inc: Record<string, number>) => ({ level, featId: "ability-score-improvement", abilityIncreases: inc });

  it("slots at 4, 8, 12, 16 and an epic boon at 19", () => {
    expect(featSlots(19, rs).map((s) => `${s.level}:${s.kind}`)).toEqual(["4:general", "8:general", "12:general", "16:general", "19:epic-boon"]);
  });
  it("requires a feat at level 4", () => {
    expect(codes(makeCharacter({ level: 4 }))).toContain("feats.slot.empty");
  });
  it("accepts ASI +2 or +1/+1 and rejects other splits", () => {
    expect(validateCharacter(makeCharacter({ level: 4, levelFeats: [asi(4, { dex: 2 })] }), rs)).toEqual([]);
    expect(validateCharacter(makeCharacter({ level: 4, levelFeats: [asi(4, { dex: 1, wis: 1 })] }), rs)).toEqual([]);
    expect(codes(makeCharacter({ level: 4, levelFeats: [asi(4, { dex: 3 })] }))).toEqual(expect.arrayContaining(["feat.increases.total", "feat.increases.perAbility"]));
  });
  it("caps scores at 20", () => {
    const c = makeCharacter({ level: 8, levelFeats: [asi(4, { str: 2 }), asi(8, { str: 2 })] }); // 17 → 19 → 21
    expect(codes(c)).toContain("feat.increases.cap");
    expect(deriveCharacterSheet(c, rs).abilityScores.str).toBe(20);
  });
  it("checks feat prerequisites against scores at that point", () => {
    const weak = makeCharacter({ level: 4, baseScores: { str: 8, dex: 10, con: 15, int: 14, wis: 13, cha: 12 }, backgroundIncreases: { con: 2, str: 1 },
      levelFeats: [{ level: 4, featId: "grappler", abilityIncreases: { str: 1 } }] });
    expect(codes(weak)).toContain("feats.prereq.ability");
  });
  it("allows fighting-style feats in general slots, not epic boons before 19", () => {
    expect(validateCharacter(makeCharacter({ level: 4, levelFeats: [{ level: 4, featId: "archery" }] }), rs)).toEqual([]);
    expect(codes(makeCharacter({ level: 4, levelFeats: [{ level: 4, featId: "boon-of-fate", abilityIncreases: { dex: 1 } }] }))).toContain("feats.slot.category");
  });
  it("lets epic boons raise scores to 30", () => {
    const feats = [asi(4, { str: 2 }), asi(8, { dex: 2 }), asi(12, { dex: 2 }), asi(16, { con: 2 }),
      { level: 19, featId: "boon-of-combat-prowess", abilityIncreases: { str: 1 } }];
    const c = makeCharacter({ level: 19, levelFeats: feats }); // str 17 → 19 → 20 (boon)
    expect(validateCharacter(c, rs)).toEqual([]);
    expect(deriveCharacterSheet(c, rs).abilityScores.str).toBe(20);
  });
  it("rejects feats at levels without a slot, and non-repeatable repeats", () => {
    expect(codes(makeCharacter({ level: 5, levelFeats: [asi(4, { dex: 2 }), asi(5, { dex: 2 })] }))).toContain("feats.slot.none");
    expect(codes(makeCharacter({ level: 8, levelFeats: [{ level: 4, featId: "archery" }, { level: 8, featId: "archery" }] }))).toContain("feats.repeat");
  });
});

describe("HP rolls, affinities, XP", () => {
  it("rejects impossible rolls and extra entries", () => {
    expect(codes(makeCharacter({ level: 2, hpRolls: [9] }))).toContain("hp.rolls.range");
    expect(codes(makeCharacter({ level: 2, hpRolls: [4, 4] }))).toContain("hp.rolls.extra");
  });
  it("flags unknown affinities and warns when none chosen", () => {
    expect(codes(makeCharacter({ affinityIds: ["insects"] }))).toContain("affinity.unknown");
    expect(codes(makeCharacter({ affinityIds: [] }))).toEqual(["affinity.none"]);
  });
  it("warns when XP is ready for a level up", () => {
    expect(codes(makeCharacter({ xp: 350 }))).toEqual(["xp.levelUp"]);
  });
  it("warnings alone don't count as errors", () => {
    expect(hasErrors(validateCharacter(makeCharacter({ xp: 350 }), rs))).toBe(false);
  });
});

describe("level-up preview", () => {
  it("shows HP, RP and proficiency gains, and new feat slots", () => {
    expect(previewLevelUp(makeCharacter({ level: 3 }), rs)).toMatchObject({
      toLevel: 4, hpGainAverage: 7, hpRollRange: [3, 10], rpGain: 2,
      proficiencyBonus: { from: 2, to: 2 }, newFeatSlot: { level: 4, kind: "general" }, xpRequired: 2700,
    });
    expect(previewLevelUp(makeCharacter({ level: 4, levelFeats: [{ level: 4, featId: "archery" }] }), rs)).toMatchObject({
      proficiencyBonus: { from: 2, to: 3 }, newFeatSlot: null,
    });
  });
  it("returns null at level 20", () => {
    expect(previewLevelUp(makeCharacter({ level: 20 }), rs)).toBeNull();
  });
});
