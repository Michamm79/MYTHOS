import { describe, expect, it } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { defaultRuleset } from "@mythos/rules-data";
import { makeAbility, makeCharacter, makePower } from "../../engine/test/fixtures.js";
import {
  AbilityProposal,
  ClaudeInterpreter,
  MockInterpreter,
  SYSTEM_PROMPT,
  buildUserPrompt,
  mockProposal,
  proposeAbility,
  type AbilityProposal as Proposal,
  type Interpreter,
  type ParseClient,
} from "../src/index.js";

const rs = defaultRuleset();
const power = makePower();
const character = makeCharacter({ powers: [power] });
const req = (description: string, extra = {}) => ({ character, power, rules: rs, description, abilityId: "new", ...extra });

const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  name: "Ember Lance",
  look: "A spear of white flame.",
  expectedResult: "Hits one enemy at range.",
  governingAbility: "con",
  components: [{
    category: "ranged-damage", summary: "A lance of fire.", dice: { count: 2, die: "d6" }, damageType: "fire",
    delivery: "attack", saveAbility: null, range: { kind: "ranged", feet: 60 }, area: null, speed: null,
    targets: 1, magnitude: null, potency: "minor",
  }],
  actions: [{ type: "action", rpCost: 2 }],
  duration: { kind: "instant", rounds: null },
  refreshRpCost: null,
  persistent: false,
  specialRules: "",
  upgrades: [],
  reasoning: "Two dice at Novice range.",
  questionsForPlayer: [],
  notesForDm: [],
  ...over,
});
const fixed = (p: Proposal): Interpreter => ({ name: "fixed", interpret: async () => ({ ok: true, proposal: p, source: "fixed" }) });

describe("the prompt", () => {
  it("gives the AI this power's limits, worked out by the engine", () => {
    const text = buildUserPrompt(req("A lance of fire."));
    expect(text).toContain("Mastery stage: Novice");
    expect(text).toMatch(/ranged-damage \(Ranged damage\).*up to 3d8; range 60 ft/i);
    expect(text).toMatch(/movement speed or teleport distance up to 10 ft/i);
    expect(text).toMatch(/abstract \(Abstract\): not available until Specialist/);
    expect(text).toMatch(/major: locked/);
    expect(text.trim().endsWith("A lance of fire.")).toBe(true);
  });
  it("shows the new limits after a power grows", () => {
    expect(buildUserPrompt({ ...req("x"), power: makePower({ masteryStage: "specialist" }) })).toMatch(/major: allowed, abstract: allowed/);
  });
  it("includes the existing ability when growing one", () => {
    const text = buildUserPrompt(req("It burns hotter now.", { existing: makeAbility({ name: "Old Bolt" }) }));
    expect(text).toContain("## Growing an existing ability");
    expect(text).toContain("Old Bolt");
  });
  it("keeps the fixed instructions separate from per-request details", () => {
    expect(SYSTEM_PROMPT).toMatch(/limits how strong an ability can be, never what kind/);
    expect(SYSTEM_PROMPT).not.toContain(character.name);
  });
});

describe("proposeAbility: the engine always has the last word", () => {
  it("a proposal within limits passes unchanged", async () => {
    const r = await proposeAbility(fixed(proposal()), req("A lance of fire."));
    if (!r.ok) throw new Error(r.message);
    expect(r.check.adjustments).toEqual([]);
    expect(r.ability).toMatchObject({ id: "new", powerId: "flame", description: "A lance of fire.", status: "draft" });
  });
  it("over-limit numbers are clamped, with reasons, and the raw proposal is kept for the DM", async () => {
    const big = proposal({ components: [{ ...proposal().components[0]!, dice: { count: 6, die: "d12" }, range: { kind: "ranged", feet: 300 } }], actions: [{ type: "action", rpCost: 1 }] });
    const r = await proposeAbility(fixed(big), req("A huge lance."));
    if (!r.ok) throw new Error(r.message);
    expect(r.ability.components[0]).toMatchObject({ dice: { count: 3, die: "d8" }, range: { feet: 60 } });
    expect(r.check.adjustments.map((a) => a.path)).toEqual(expect.arrayContaining(["components[0].dice.die", "components[0].dice.count", "components[0].range.feet", "actions[0].rpCost"]));
    expect(r.proposal.components[0]!.dice).toEqual({ count: 6, die: "d12" });
  });
  it("rounds stray numbers and treats an empty proposal as incomplete", async () => {
    const odd = proposal({ components: [{ ...proposal().components[0]!, range: { kind: "ranged", feet: 42.6 } }] });
    const r = await proposeAbility(fixed(odd), req("x"));
    expect(r.ok && r.ability.components[0]!.range.feet).toBe(43);
    expect(await proposeAbility(fixed(proposal({ components: [] })), req("x"))).toMatchObject({ ok: false, code: "incomplete" });
  });
  it("rejects malformed proposals from a plug-in interpreter", async () => {
    const broken = { name: "x", interpret: async () => ({ ok: true as const, proposal: { name: 3 } as unknown as Proposal, source: "x" }) };
    expect(await proposeAbility(broken, req("x"))).toMatchObject({ ok: false, code: "unparsed" });
  });
  it("passes interpreter failures through", async () => {
    const down: Interpreter = { name: "down", interpret: async () => ({ ok: false, code: "unavailable", message: "offline" }) };
    expect(await proposeAbility(down, req("x"))).toMatchObject({ ok: false, code: "unavailable" });
  });
});

describe("the offline mock interpreter", () => {
  const cases: [string, string][] = [
    ["I hurl a bolt of fire at an enemy.", "ranged-damage"],
    ["A blade of flame forms in my hand and I slash.", "melee-damage"],
    ["The ground erupts in a burst around the target.", "area-damage"],
    ["I mend a friend's wounds with warm light.", "healing"],
    ["A barrier of light protects me.", "defense"],
    ["Wings of fire let me fly.", "movement"],
    ["I can sense heat through walls.", "detection"],
    ["I empower my allies with warmth.", "buff"],
    ["I make someone tell the truth.", "abstract"],
    ["Something odd and indescribable.", "utility"],
  ];
  it.each(cases)("%s → %s", (text, category) => {
    expect(mockProposal(req(text)).components[0]!.category).toBe(category);
  });
  it("produces schema-valid proposals the engine can check", async () => {
    for (const [text] of cases) {
      expect(AbilityProposal.safeParse(mockProposal(req(text))).success).toBe(true);
      const r = await proposeAbility(new MockInterpreter(), req(text));
      expect(r.ok).toBe(true);
    }
  });
  it("flying is allowed at Novice but trimmed to the Novice speed", async () => {
    const r = await proposeAbility(new MockInterpreter(), req("Wings of fire let me fly."));
    if (!r.ok) throw new Error(r.message);
    expect(r.ability.components[0]!.speed).toEqual({ mode: "fly", feet: 10 });
    expect(r.check.issues.filter((i) => i.severity === "error")).toEqual([]);
  });
  it("reads word forms, areas, target counts and a second effect", () => {
    const boom = mockProposal(req("The bolt explodes on impact, catching everyone near the target."));
    expect(boom.components[0]).toMatchObject({ category: "area-damage", area: { shape: "radius", feet: 10 } });
    expect(mockProposal(req("I breathe a cone of frost.")).components[0]!.area).toEqual({ shape: "cone", feet: 15 });
    expect(mockProposal(req("I shoot bolts at three enemies.")).components[0]!.targets).toBe(3);
    const shove = mockProposal(req("I punch with a fist of stone and knock them back."));
    expect(shove.components.map((c) => c.category)).toEqual(["melee-damage", "control"]);
    expect(shove.governingAbility).toBe("str");
  });
  it("lets the player's description decide over the old look when growing", () => {
    const p = mockProposal({ ...req("Now it explodes, hitting everyone around the target."), look: "I hurl a bolt of fire." });
    expect(p.components[0]!.category).toBe("area-damage");
  });
  it("asks a question when it can't tell what the ability does, and refuses an empty description", async () => {
    expect(mockProposal(req("Something odd.")).questionsForPlayer).toHaveLength(1);
    expect(await new MockInterpreter().interpret(req("  "))).toMatchObject({ ok: false, code: "incomplete" });
  });
});

describe("the Claude interpreter (no network: a stand-in client)", () => {
  type Params = Parameters<ParseClient["beta"]["messages"]["parse"]>[0];
  const client = (reply: (p: Params) => unknown) => {
    const calls: Params[] = [];
    const c = { beta: { messages: { parse: async (p: Params) => { calls.push(p); return reply(p); } } } } as unknown as ParseClient;
    return { c, calls };
  };
  const ok = (p: Proposal) => () => ({ stop_reason: "end_turn", parsed_output: p, model: "claude-opus-5-5", content: [] });

  it("sends the expected request: model, structured output, adaptive thinking, refusal fallback", async () => {
    const { c, calls } = client(ok(proposal()));
    const r = await new ClaudeInterpreter({ client: c }).interpret(req("A lance of fire."));
    expect(r).toMatchObject({ ok: true, source: "Claude (claude-opus-5-5)" });
    const p = calls[0]!;
    expect(p).toMatchObject({
      model: "claude-opus-5-5",
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "high", format: { type: "json_schema" } },
      system: SYSTEM_PROMPT,
    });
    expect(JSON.stringify(p.messages)).toContain("A lance of fire.");
  });
  it("reports refusals, cut-off answers and unreadable output plainly", async () => {
    const run = async (reply: unknown) => new ClaudeInterpreter({ client: client(() => reply).c }).interpret(req("x"));
    expect(await run({ stop_reason: "refusal", parsed_output: null })).toMatchObject({ ok: false, code: "refused" });
    expect(await run({ stop_reason: "max_tokens", parsed_output: null })).toMatchObject({ ok: false, code: "incomplete" });
    expect(await run({ stop_reason: "end_turn", parsed_output: null })).toMatchObject({ ok: false, code: "unparsed" });
  });
  it("turns API errors into messages for the DM", async () => {
    const failWith = (cls: { prototype: object }) => async () =>
      new ClaudeInterpreter({ client: client(() => { throw Object.create(cls.prototype); }).c }).interpret(req("x"));
    expect(await failWith(Anthropic.AuthenticationError)()).toMatchObject({ ok: false, code: "auth" });
    expect(await failWith(Anthropic.RateLimitError)()).toMatchObject({ ok: false, code: "rate-limited" });
    expect(await failWith(Anthropic.APIConnectionError)()).toMatchObject({ ok: false, code: "unavailable" });
    expect(await failWith(Anthropic.InternalServerError)()).toMatchObject({ ok: false, code: "api-error" });
  });
});
