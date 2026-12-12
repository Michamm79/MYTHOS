import { describe, expect, it } from "vitest";
import { checkRulesetIntegrity, defaultRuleset, parseRuleset } from "../src/index.js";

describe("default ruleset", () => {
  const rs = defaultRuleset();

  it("loads and passes integrity checks", () => {
    expect(checkRulesetIntegrity(rs)).toEqual([]);
  });

  it("seeds the 14 built-in affinities from the worldbuilding notes", () => {
    expect(rs.affinities.map((a) => a.name)).toEqual([
      "Fire", "Water", "Earth", "Air", "Lightning", "Ice", "Metal",
      "Light", "Shadow", "Spatial", "Biological", "Psychic", "Spiritual", "Sound",
    ]);
    expect(rs.affinities.every((a) => a.builtIn)).toBe(true);
  });

  it("has the four mastery stages in order", () => {
    expect(rs.masteryStages.map((m) => m.name)).toEqual(["Novice", "Adept", "Expert", "Master"]);
  });

  it("restores a third of max RP on a short rest", () => {
    expect(rs.resonance.shortRest).toEqual({ numerator: 1, denominator: 3 });
  });

  it("carries SRD 5.2 attribution", () => {
    expect(rs.attribution).toContain("SRD 5.2");
    expect(rs.attribution).toContain("Creative Commons Attribution 4.0");
  });
});

describe("custom data", () => {
  it("accepts a DM-added unclassified affinity", () => {
    const raw = structuredClone(defaultRuleset());
    raw.affinities.push({ id: "aura-projection", name: "Aura Projection", group: "unclassified", description: "", builtIn: false });
    expect(parseRuleset(raw).affinities.at(-1)?.name).toBe("Aura Projection");
  });

  it("rejects broken references", () => {
    const raw = structuredClone(defaultRuleset());
    raw.backgrounds[0]!.originFeat = "no-such-feat";
    raw.species[0]!.grants.skills = ["juggling"];
    expect(() => parseRuleset(raw)).toThrow(/unknown feat "no-such-feat"/);
    expect(() => parseRuleset(raw)).toThrow(/unknown skill "juggling"/);
  });

  it("rejects duplicate ids", () => {
    const raw = structuredClone(defaultRuleset());
    raw.affinities.push({ ...raw.affinities[0]! });
    expect(() => parseRuleset(raw)).toThrow(/duplicate affinity id "fire"/);
  });
});
