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

  it("has the five mastery stages in order", () => {
    expect(rs.masteryStages.map((m) => m.name)).toEqual(["Novice", "Adept", "Specialist", "Expert", "Master"]);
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
    raw.affinities.push({ id: "aura-projection", name: "Aura Projection", group: "unclassified", description: "", builtIn: false, status: "approved" });
    expect(parseRuleset(raw).affinities.at(-1)?.name).toBe("Aura Projection");
  });

  it("accepts a player-proposed affinity as pending", () => {
    const raw = structuredClone(defaultRuleset());
    raw.affinities.push({ id: "insect-control", name: "Insect Control", group: "custom", description: "See through insects' eyes and command them.", builtIn: false, status: "pending", proposedBy: "player-2" });
    expect(parseRuleset(raw).affinities.at(-1)).toMatchObject({ status: "pending", proposedBy: "player-2" });
  });

  it("defaults affinities to approved", () => {
    expect(defaultRuleset().affinities.every((a) => a.status === "approved")).toBe(true);
  });

  it("rejects ability rules missing a mastery stage", () => {
    const raw = structuredClone(defaultRuleset());
    delete raw.abilityRules.stageCeilings.master;
    expect(() => parseRuleset(raw)).toThrow(/stageCeilings has no entry for stage "master"/);
  });

  it("rejects target tables above the group size", () => {
    const raw = structuredClone(defaultRuleset());
    raw.abilityRules.gear.targetTables.buff.master = { noGear: 6, gear: 8 };
    expect(() => parseRuleset(raw)).toThrow(/max group size of 6/);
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
