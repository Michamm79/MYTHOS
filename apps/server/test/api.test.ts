import { beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, openDb } from "../src/index.js";
import { makeCharacter, makePower, twoEvolutionTrack } from "../../../packages/engine/test/fixtures.js";

// Dice always roll their maximum, so results are predictable.
const maxRoller = (faces: number) => faces;

/** A tiny client that keeps its own session cookie, like a browser would. */
class Client {
  cookie = "";
  constructor(private app: FastifyInstance) {}
  async call(method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown) {
    const res = await this.app.inject({ method, url, payload: payload as object, headers: this.cookie ? { cookie: this.cookie } : {} });
    const set = res.headers["set-cookie"];
    const first = Array.isArray(set) ? set[0] : set;
    if (first) this.cookie = first.split(";")[0]!;
    return { status: res.statusCode, body: res.json() as any };
  }
  get = (url: string) => this.call("GET", url);
  post = (url: string, body: unknown = {}) => this.call("POST", url, body);
  put = (url: string, body: unknown) => this.call("PUT", url, body);
  del = (url: string) => this.call("DELETE", url);
}

const { id: _id, ...characterBody } = makeCharacter({ name: "Ash", powers: [makePower()] });

let app: FastifyInstance;
let dm: Client, player: Client, outsider: Client;
let campaignId: string, joinCode: string;

async function signUp(c: Client, username: string) {
  const r = await c.post("/api/auth/register", { username, password: "correct horse" });
  expect(r.status).toBe(200);
  return r.body.user.id as string;
}

beforeEach(async () => {
  app = buildApp({ db: openDb(":memory:"), roller: maxRoller });
  dm = new Client(app);
  player = new Client(app);
  outsider = new Client(app);
  await signUp(dm, "dungeon-master");
  await signUp(player, "player-one");
  await signUp(outsider, "stranger");
  const c = await dm.post("/api/campaigns", { name: "Enchala" });
  campaignId = c.body.campaign.id;
  joinCode = c.body.campaign.joinCode;
  expect((await player.post("/api/campaigns/join", { code: joinCode.toLowerCase() })).body.campaign.role).toBe("player");
});

async function createCharacter(c: Client = player, character: object = characterBody) {
  const r = await c.post(`/api/campaigns/${campaignId}/characters`, { character });
  expect(r.status).toBe(200);
  return r.body;
}

describe("accounts", () => {
  it("rejects taken usernames, weak passwords and wrong logins", async () => {
    const c = new Client(app);
    expect((await c.post("/api/auth/register", { username: "Player-One", password: "correct horse" })).status).toBe(409);
    expect((await c.post("/api/auth/register", { username: "new-person", password: "short" })).status).toBe(400);
    expect((await c.post("/api/auth/login", { username: "player-one", password: "wrong password" })).status).toBe(401);
    expect((await c.post("/api/auth/login", { username: "player-one", password: "correct horse" })).body.user.username).toBe("player-one");
  });
  it("signing out ends the session", async () => {
    expect((await player.get("/api/auth/me")).body.user.username).toBe("player-one");
    await player.post("/api/auth/logout");
    expect((await player.get("/api/campaigns")).status).toBe(401);
  });
});

describe("campaigns", () => {
  it("only the DM sees the join code; outsiders can't see the campaign", async () => {
    expect((await dm.get(`/api/campaigns/${campaignId}`)).body.campaign.joinCode).toBe(joinCode);
    const asPlayer = await player.get(`/api/campaigns/${campaignId}`);
    expect(asPlayer.body.campaign.joinCode).toBeUndefined();
    expect(asPlayer.body.members.map((m: any) => m.role)).toEqual(["dm", "player"]);
    expect((await outsider.get(`/api/campaigns/${campaignId}`)).status).toBe(404);
    expect((await outsider.post("/api/campaigns/join", { code: "NOPE1234" })).status).toBe(404);
  });
  it("the DM can replace the join code", async () => {
    const r = await dm.post(`/api/campaigns/${campaignId}/join-code`);
    expect(r.body.joinCode).not.toBe(joinCode);
    expect((await player.post(`/api/campaigns/${campaignId}/join-code`)).status).toBe(403);
  });
});

describe("characters", () => {
  it("a player creates a character: the sheet, live state and rule checks come back", async () => {
    const v = await createCharacter();
    expect(v.character.name).toBe("Ash");
    expect(v.sheet.hitPoints.max).toBe(10);
    expect(v.state).toMatchObject({ currentHp: 10, currentRp: 7 });
    expect(v.issues.filter((i: any) => i.severity === "error")).toEqual([]);
    expect(v).toMatchObject({ canEdit: true, isDm: false, version: 1 });
  });
  it("DM-only fields a player sends are kept as they were, and reported", async () => {
    const v = await createCharacter(player, {
      ...characterBody, maxHpAdjustment: 99,
      powers: [makePower({ masteryStage: "master", traits: [{ type: "life-force-drain" }], evolutionTrack: twoEvolutionTrack })],
    });
    expect(v.character.maxHpAdjustment).toBe(0);
    expect(v.character.powers[0]).toMatchObject({ masteryStage: "novice", traits: [], evolutionTrack: [] });
    expect(v.kept.map((k: any) => k.path)).toEqual(expect.arrayContaining(["maxHpAdjustment", "powers[flame].masteryStage", "powers[flame].traits"]));
  });
  it("other members can read but not change it; outsiders can't see it", async () => {
    const v = await createCharacter();
    await signUp(new Client(app), "player-two");
    const two = new Client(app);
    await two.post("/api/auth/login", { username: "player-two", password: "correct horse" });
    await two.post("/api/campaigns/join", { code: joinCode });
    expect((await two.get(`/api/characters/${v.id}`)).body.canEdit).toBe(false);
    expect((await two.put(`/api/characters/${v.id}`, { character: v.character, version: v.version })).status).toBe(403);
    expect((await outsider.get(`/api/characters/${v.id}`)).status).toBe(404);
  });
  it("saving over someone else's newer save is refused", async () => {
    const v = await createCharacter();
    expect((await player.put(`/api/characters/${v.id}`, { character: { ...v.character, notes: "first" }, version: 1 })).body.version).toBe(2);
    const stale = await dm.put(`/api/characters/${v.id}`, { character: { ...v.character, notes: "second" }, version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({ code: "conflict", details: { currentVersion: 2 } });
    expect(stale.body.error.message).toMatch(/kept as a draft/);
  });
  it("the refused changes are kept as a draft for the person who made them", async () => {
    const v = await createCharacter();
    await dm.put(`/api/characters/${v.id}`, { character: { ...v.character, notes: "DM's quick fix" }, version: 1 });
    const long = { ...v.character, notes: "Three pages of backstory…" };
    const refused = await player.put(`/api/characters/${v.id}`, { character: long, version: 1 });
    const draftId = refused.body.error.details.draftId;

    const drafts = (await player.get(`/api/characters/${v.id}/drafts`)).body.drafts;
    expect(drafts).toMatchObject([{ id: draftId, kind: "character", baseVersion: 1, payload: { notes: "Three pages of backstory…" } }]);
    expect((await dm.get(`/api/characters/${v.id}/drafts`)).body.drafts).toEqual([]);

    // Re-applying it on top of the latest version works; then the draft can be cleared.
    const current = (await player.get(`/api/characters/${v.id}`)).body;
    expect((await player.put(`/api/characters/${v.id}`, { character: drafts[0].payload, version: current.version })).status).toBe(200);
    expect((await player.del(`/api/characters/${v.id}/drafts/${draftId}`)).status).toBe(200);
    expect((await player.get(`/api/characters/${v.id}/drafts`)).body.drafts).toEqual([]);
  });
  it("a refused ability save is kept as a draft too", async () => {
    const v = await createCharacter();
    const proposed = await player.post(`/api/characters/${v.id}/abilities/propose`, { powerId: "flame", description: "A bolt of fire." });
    await dm.put(`/api/characters/${v.id}`, { character: { ...v.character, notes: "x" }, version: 1 });
    const refused = await player.put(`/api/characters/${v.id}/abilities/${proposed.body.ability.id}`, { ability: proposed.body.ability, version: 1 });
    expect(refused.status).toBe(409);
    expect((await player.get(`/api/characters/${v.id}/drafts`)).body.drafts).toMatchObject([{ kind: "ability", payload: { id: proposed.body.ability.id } }]);
  });
  it("invalid characters are rejected with a readable message", async () => {
    const r = await player.post(`/api/campaigns/${campaignId}/characters`, { character: { ...characterBody, level: 40 } });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/^level:/);
  });
});

describe("the ability workflow: describe → propose → submit → DM review → cast", () => {
  it("runs end to end", async () => {
    const v = await createCharacter();
    const id = v.id;

    // 1. The player describes an ability; the interpreter proposes and the engine checks.
    const proposed = await player.post(`/api/characters/${id}/abilities/propose`, { powerId: "flame", description: "Wings of fire let me fly over the battlefield." });
    expect(proposed.status).toBe(200);
    expect(proposed.body.ability.components[0]).toMatchObject({ category: "movement", speed: { mode: "fly", feet: 10 } });
    expect(proposed.body.adjustments[0].reason).toMatch(/Novice fly speeds are at most 10 ft/);
    expect(proposed.body.source).toBe("Offline helper (no AI)");

    // 2. Submitting sends it to the DM; it can't be used yet.
    const aid = proposed.body.ability.id;
    const saved = await player.put(`/api/characters/${id}/abilities/${aid}`, { ability: proposed.body.ability, version: v.version });
    expect(saved.body.character.abilities[0].status).toBe("pending");
    expect((await player.post(`/api/characters/${id}/actions`, { type: "cast", abilityId: aid })).body.error.code).toBe("not-approved");

    // 3. The DM sees it in the review queue, and only the DM can approve.
    const queue = await dm.get(`/api/campaigns/${campaignId}/review`);
    expect(queue.body.abilities).toMatchObject([{ characterName: "Ash", reason: "submitted", ability: { id: aid } }]);
    expect((await player.get(`/api/campaigns/${campaignId}/review`)).status).toBe(403);
    expect((await player.post(`/api/characters/${id}/abilities/${aid}/review`, { decision: "approve" })).status).toBe(403);
    const approved = await dm.post(`/api/characters/${id}/abilities/${aid}/review`, { decision: "approve", note: "Looks great." });
    expect(approved.body.character.abilities[0].status).toBe("approved");

    // 4. Now it can be cast: RP is paid and the event is logged.
    const cast = await player.post(`/api/characters/${id}/actions`, { type: "cast", abilityId: aid });
    expect(cast.status).toBe(200);
    expect(cast.body.state.currentRp).toBe(6);
    const history = await player.get(`/api/characters/${id}/history`);
    expect(history.body.history.map((h: any) => h.message).join(" | ")).toMatch(/approved .*Looks great/);
  });
  it("the DM's approval is blocked by rule errors unless forced", async () => {
    const v = await createCharacter();
    const proposed = await player.post(`/api/characters/${v.id}/abilities/propose`, { powerId: "flame", description: "I make someone tell the truth." });
    const aid = proposed.body.ability.id;
    expect(proposed.body.issues.map((i: any) => i.code)).toContain("category.locked");
    await player.put(`/api/characters/${v.id}/abilities/${aid}`, { ability: proposed.body.ability, version: v.version });
    expect((await dm.post(`/api/characters/${v.id}/abilities/${aid}/review`, { decision: "approve" })).body.error.code).toBe("has-errors");
    expect((await dm.post(`/api/characters/${v.id}/abilities/${aid}/review`, { decision: "approve", force: true })).status).toBe(200);
  });
  it("a draft stays private and an unknown power is refused", async () => {
    const v = await createCharacter();
    const proposed = await player.post(`/api/characters/${v.id}/abilities/propose`, { powerId: "flame", description: "A bolt of fire." });
    const saved = await player.put(`/api/characters/${v.id}/abilities/${proposed.body.ability.id}`, { ability: proposed.body.ability, version: v.version, submit: false });
    expect(saved.body.character.abilities[0].status).toBe("draft");
    expect((await dm.get(`/api/campaigns/${campaignId}/review`)).body.abilities).toEqual([]);
    expect((await player.post(`/api/characters/${v.id}/abilities/propose`, { powerId: "nope", description: "A bolt of fire." })).status).toBe(400);
  });
});

describe("DM power tools", () => {
  it("promotion and evolutions are DM-only, and evolving flags abilities to grow", async () => {
    const v = await createCharacter();
    const id = v.id;
    expect((await player.post(`/api/characters/${id}/powers/flame/promote`)).status).toBe(403);
    expect((await dm.post(`/api/characters/${id}/powers/flame/promote`)).body.character.powers[0].masteryStage).toBe("adept");

    // The DM gives the power an evolution track (a DM-only field) and an ability, then records Evolution 1.
    const current = (await dm.get(`/api/characters/${id}`)).body;
    const withTrack = {
      ...current.character,
      powers: [{ ...current.character.powers[0], evolutionTrack: twoEvolutionTrack!.map((e) => ({ ...e, hpSurge: {} })) }],
      abilities: [{ id: "bolt", name: "Bolt", powerId: "flame", governingAbility: "con", status: "approved",
        components: [{ category: "ranged-damage", summary: "Fire.", dice: { count: 1, die: "d6" }, range: { kind: "ranged", feet: 30 } }],
        actions: [{ type: "action", rpCost: 1 }], duration: { kind: "instant" } }],
    };
    const saved = await dm.put(`/api/characters/${id}`, { character: withTrack, version: current.version });
    expect(saved.status).toBe(200);
    expect((await dm.post(`/api/characters/${id}/powers/flame/promote`)).body.error.code).toBe("needs-evolution");

    const evolved = await dm.post(`/api/characters/${id}/powers/flame/evolve`, { note: "Saved the village.", when: "Session 3" });
    expect(evolved.status).toBe(200);
    expect(evolved.body.character.powers[0]).toMatchObject({ masteryStage: "specialist", evolutionLog: [{ note: "Saved the village.", when: "Session 3" }] });
    expect(evolved.body.surge).toMatchObject({ oldMaxHp: 10, newMaxHp: 15 });
    expect(evolved.body.state.currentHp).toBe(15);
    expect(evolved.body.abilitiesToGrow).toEqual(["bolt"]);
    expect((await dm.get(`/api/campaigns/${campaignId}/review`)).body.abilities).toMatchObject([{ reason: "ready-to-grow" }]);

    // Growing: the player re-describes it; approval clears the flag.
    const grown = await player.post(`/api/characters/${id}/abilities/propose`, { powerId: "flame", description: "The bolt burns hotter now.", growAbilityId: "bolt" });
    expect(grown.body.ability.id).toBe("bolt");
    const sheet = (await player.get(`/api/characters/${id}`)).body;
    await player.put(`/api/characters/${id}/abilities/bolt`, { ability: grown.body.ability, version: sheet.version });
    const done = await dm.post(`/api/characters/${id}/abilities/bolt/review`, { decision: "approve" });
    expect(done.body.character.abilities[0]).toMatchObject({ status: "approved", pendingGrowth: false });
  });
});

describe("live sheet", () => {
  it("damage, healing, rests and items", async () => {
    const v = await createCharacter();
    const act = (c: Client, body: object) => c.post(`/api/characters/${v.id}/actions`, body);
    expect((await act(player, { type: "damage", amount: 7 })).body.state.currentHp).toBe(3);
    // Hit dice roll their maximum here: 8 + Con 2 = 10, capped at max HP 10.
    expect((await act(player, { type: "short-rest", hitDice: 1 })).body.state.currentHp).toBe(10);
    expect((await act(player, { type: "add-item", itemId: "potion-of-healing" })).status).toBe(403);
    expect((await act(dm, { type: "add-item", itemId: "potion-of-healing", count: 2 })).body.state.inventory).toEqual({ "potion-of-healing": 2 });
    await act(player, { type: "damage", amount: 9 });
    const used = await act(player, { type: "use-item", itemId: "potion-of-healing" });
    expect(used.body.state).toMatchObject({ currentHp: 10, inventory: { "potion-of-healing": 1 } });
    expect((await act(player, { type: "use-item", itemId: "elixir-of-nothing" })).status).toBe(409);
    expect((await act(player, { type: "reset" })).status).toBe(403);
    expect((await act(player, { type: "teleport" })).status).toBe(400);
  });
});

describe("affinities and rules", () => {
  it("players propose affinities; the DM approves them", async () => {
    const proposed = await player.post(`/api/campaigns/${campaignId}/affinities`, { name: "Insects", description: "Command of swarms." });
    expect(proposed.body.affinity).toMatchObject({ id: "insects", status: "pending", proposedBy: "player-one" });
    expect((await player.post(`/api/campaigns/${campaignId}/affinities`, { name: "insects" })).status).toBe(409);
    expect((await dm.get(`/api/campaigns/${campaignId}/review`)).body.affinities).toMatchObject([{ id: "insects" }]);

    const v = await createCharacter(player, { ...characterBody, affinityIds: ["fire", "insects"] });
    expect(v.issues.map((i: any) => i.code)).toContain("affinity.pending");
    expect((await player.post(`/api/campaigns/${campaignId}/affinities/insects/approve`)).status).toBe(403);
    await dm.post(`/api/campaigns/${campaignId}/affinities/insects/approve`);
    expect((await player.get(`/api/characters/${v.id}`)).body.issues.map((i: any) => i.code)).not.toContain("affinity.pending");
  });
  it("the DM can replace the rules, but only with valid ones, and reset them", async () => {
    const { ruleset } = (await dm.get(`/api/campaigns/${campaignId}/rules`)).body;
    const changed = { ...ruleset, resonance: { ...ruleset.resonance, base: 8 } };
    expect((await player.put(`/api/campaigns/${campaignId}/rules`, { ruleset: changed })).status).toBe(403);
    expect((await dm.put(`/api/campaigns/${campaignId}/rules`, { ruleset: changed })).body.custom).toBe(true);
    expect((await createCharacter()).state.currentRp).toBe(9);
    const broken = { ...ruleset, species: [...ruleset.species, { ...ruleset.species[0], id: ruleset.species[0].id }] };
    expect((await dm.put(`/api/campaigns/${campaignId}/rules`, { ruleset: broken })).status).toBe(400);
    expect((await dm.del(`/api/campaigns/${campaignId}/rules`)).body.ruleset.resonance.base).toBe(6);
  });
  it("saving the rules doesn't freeze a pending affinity", async () => {
    await player.post(`/api/campaigns/${campaignId}/affinities`, { name: "Insects" });
    const { ruleset } = (await dm.get(`/api/campaigns/${campaignId}/rules`)).body;
    expect(ruleset.affinities.find((a: any) => a.id === "insects").status).toBe("pending");
    await dm.put(`/api/campaigns/${campaignId}/rules`, { ruleset });
    await dm.post(`/api/campaigns/${campaignId}/affinities/insects/approve`);
    const after = (await dm.get(`/api/campaigns/${campaignId}/rules`)).body.ruleset;
    expect(after.affinities.filter((a: any) => a.id === "insects")).toMatchObject([{ status: "approved" }]);
  });
});
