import { describe, expect, it } from "vitest";
import { defaultRuleset } from "@mythos/rules-data";
import {
  draftIssues,
  evenSpread,
  fixedSkills,
  increasePattern,
  newDraft,
  setPlusTwoPlusOne,
  slugify,
  standardArrayAssignment,
  stepForIssue,
  type Draft,
} from "../src/lib/builder.js";

const rules = defaultRuleset();

/** The same character the engine tests use, built the way the wizard would. */
function finishedDraft(): Draft {
  return {
    ...newDraft(rules),
    name: "Test Character",
    speciesId: "orc",
    size: "Medium",
    backgroundId: "soldier",
    backgroundIncreases: { str: 2, con: 1 },
    baseScores: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 },
    savingThrowProficiencies: ["str", "con"],
    skillProficiencies: ["perception", "survival", "acrobatics"],
    affinityIds: ["fire"],
  };
}

describe("wizard draft", () => {
  it("starts with nothing placed in the standard array", () => {
    const d = newDraft(rules);
    expect(Object.values(standardArrayAssignment(d, rules)).every((v) => v === null)).toBe(true);
  });

  it("points a fresh draft's problems at the steps that fix them", () => {
    const steps = new Set(draftIssues(newDraft(rules), rules).filter((i) => i.severity === "error").map(stepForIssue));
    expect(steps.has("scores")).toBe(true);
    expect(steps.has("review")).toBe(false);
  });

  it("finds no errors in a finished draft", () => {
    expect(draftIssues(finishedDraft(), rules).filter((i) => i.severity === "error")).toEqual([]);
  });

  it("tracks which standard-array values are placed, once each", () => {
    const d = { ...newDraft(rules), baseScores: { str: 15, dex: 15, con: 0, int: 8, wis: 0, cha: 0 } };
    const a = standardArrayAssignment(d, rules);
    expect(a.str).toBe(15);
    expect(a.dex).toBeNull(); // the 15 is already used
    expect(a.int).toBe(8);
  });
});

describe("background increases", () => {
  it("reads the pattern back", () => {
    expect(increasePattern({ str: 2, con: 1 })).toBe("2-1");
    expect(increasePattern({ str: 1, dex: 1, con: 1 })).toBe("1-1-1");
    expect(increasePattern({})).toBe("2-1");
  });

  it("only allows +2/+1 on two different listed scores", () => {
    expect(setPlusTwoPlusOne(["str", "dex", "con"], "str", "con")).toEqual({ str: 2, con: 1 });
    expect(setPlusTwoPlusOne(["str", "dex", "con"], "str", "str")).toEqual({});
    expect(setPlusTwoPlusOne(["str", "dex", "con"], "cha", "str")).toEqual({});
    expect(evenSpread(["int", "wis", "cha"])).toEqual({ int: 1, wis: 1, cha: 1 });
  });
});

describe("helpers", () => {
  it("lists skills that species and background already give", () => {
    const soldier = rules.backgrounds.find((b) => b.id === "soldier")!;
    const fixed = fixedSkills(finishedDraft(), rules);
    for (const s of soldier.grants.skills) expect(fixed).toContain(s);
  });

  it("makes safe ids from names", () => {
    expect(slugify("Ember Heart!", "x")).toBe("ember-heart");
    expect(slugify("Ébène", "x")).toBe("ebene");
    expect(slugify("???", "power")).toBe("power");
  });
});
