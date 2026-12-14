import { describe, expect, it } from "vitest";
import { defaultRuleset } from "@mythos/rules-data";
import { applyPlayerEdit } from "../src/permissions.js";
import { makeAbility, makeCharacter, makePower, twoEvolutionTrack } from "../../../packages/engine/test/fixtures.js";

const rs = defaultRuleset();
const paths = (r: ReturnType<typeof applyPlayerEdit>) => r.kept.map((k) => k.path);

describe("what players may change", () => {
  it("DM-only numbers and mutations stay as they were", () => {
    const old = makeCharacter({ maxHpAdjustment: 5 });
    const r = applyPlayerEdit(makeCharacter({ maxHpAdjustment: 50, rpBonus: 3, mutations: [{ id: "gills", name: "Gills", origin: "geld" }] }), old, rs);
    expect(r.character).toMatchObject({ maxHpAdjustment: 5, rpBonus: 0, mutations: [] });
    expect(paths(r)).toEqual(["rpBonus", "maxHpAdjustment", "mutations"]);
  });
  it("new powers start at Novice with no special modules", () => {
    const sneaky = makePower({ masteryStage: "master", evolutionTrack: twoEvolutionTrack, evolutionsApplied: 1, traits: [{ type: "life-force-drain" }] });
    const r = applyPlayerEdit(makeCharacter({ powers: [sneaky] }), null, rs);
    expect(r.character.powers[0]).toMatchObject({ masteryStage: "novice", evolutionTrack: [], evolutionsApplied: 0, traits: [] });
    expect(paths(r)).toEqual(expect.arrayContaining(["powers[flame].masteryStage", "powers[flame].traits", "powers[flame].evolutionTrack", "powers[flame].evolutionsApplied"]));
  });
  it("existing powers: players may rename and re-describe only, and can't remove them", () => {
    const old = makeCharacter({ powers: [makePower({ masteryStage: "adept", traits: [{ type: "life-force-drain" }] })] });
    const edited = makeCharacter({ powers: [makePower({ name: "Sunfire", description: "Brighter", masteryStage: "expert", traits: [] })] });
    const r = applyPlayerEdit(edited, old, rs);
    expect(r.character.powers[0]).toMatchObject({ name: "Sunfire", description: "Brighter", masteryStage: "adept", traits: [{ type: "life-force-drain" }] });
    const removed = applyPlayerEdit(makeCharacter({ powers: [] }), old, rs);
    expect(removed.character.powers).toHaveLength(1);
    expect(paths(removed)).toEqual(["powers[flame]"]);
  });
  it("new or changed abilities go to the DM; players can't approve them", () => {
    const r = applyPlayerEdit(makeCharacter({ abilities: [makeAbility({ status: "approved" })] }), null, rs);
    expect(r.character.abilities[0]!.status).toBe("pending");
    expect(paths(r)).toEqual(["abilities[bolt].status"]);
    expect(applyPlayerEdit(makeCharacter({ abilities: [makeAbility({ status: "draft" })] }), null, rs).character.abilities[0]!.status).toBe("draft");
  });
  it("an unchanged approved ability stays approved; editing it sends it back for review", () => {
    const old = makeCharacter({ abilities: [makeAbility({ status: "approved", pendingGrowth: true })] });
    expect(applyPlayerEdit(old, old, rs).character.abilities[0]).toMatchObject({ status: "approved", pendingGrowth: true });
    const edited = makeCharacter({ abilities: [makeAbility({ status: "approved", name: "Bigger Bolt", pendingGrowth: false })] });
    expect(applyPlayerEdit(edited, old, rs).character.abilities[0]).toMatchObject({ status: "pending", name: "Bigger Bolt", pendingGrowth: true });
  });
  it("players can't let an ability go past the ceilings", () => {
    const base = makeAbility();
    const over = makeAbility({ components: [{ ...base.components[0]!, overrideCeilings: true }] });
    const r = applyPlayerEdit(makeCharacter({ abilities: [over] }), null, rs);
    expect(r.character.abilities[0]!.components[0]!.overrideCeilings).toBe(false);
    expect(paths(r)).toContain("abilities[bolt].components[0].overrideCeilings");
  });
});
