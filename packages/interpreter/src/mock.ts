// An offline stand-in for the AI: reads keywords, picks an effect type and middle-of-the-road numbers.
// Deterministic and free, for development, tests and demos. It is deliberately simple; the rules
// engine checks its proposals exactly like the real AI's.
import type { AbilityProposal } from "./proposal.js";
import type { PromptInput } from "./prompt.js";
import type { InterpretResult, Interpreter } from "./interpreter.js";

type Component = AbilityProposal["components"][number];

interface Rule {
  category: string;
  words: RegExp;
  build: (text: string) => Partial<Component>;
}

const has = (text: string, re: RegExp) => re.test(text);

// First match wins, so more specific effect types come first.
const RULES: Rule[] = [
  { category: "abstract", words: /\b(lie|lies|truth|fear|memor(y|ies)|curse|dream|soul)\b/,
    build: () => ({ delivery: "save", saveAbility: "wis", range: { kind: "ranged", feet: 30 }, potency: "abstract", dice: null }) },
  { category: "movement", words: /\b(fly|flies|flight|soar|swim|climb|burrow|teleport|blink|dash|leap)\b/,
    build: (t) => ({
      speed: {
        mode: has(t, /teleport|blink/) ? "teleport" : has(t, /swim/) ? "swim" : has(t, /climb/) ? "climb" : has(t, /burrow/) ? "burrow" : has(t, /fly|flight|soar/) ? "fly" : "walk",
        feet: 30,
      },
      range: { kind: "self", feet: 0 }, dice: null,
    }) },
  { category: "healing", words: /\b(heal|heals|healing|mend|restore|cure)\b/,
    build: (t) => ({ dice: { count: 2, die: "d8" }, range: has(t, /\b(range|distance|afar|feet)\b/) ? { kind: "ranged", feet: 30 } : { kind: "touch", feet: 0 } }) },
  { category: "defense", words: /\b(shield|armor|armour|ward|barrier|protect)\b/,
    build: () => ({ magnitude: 2, range: { kind: "self", feet: 0 }, dice: null }) },
  { category: "summon", words: /\b(summon|conjure|call forth|creature|familiar)\b/,
    build: () => ({ dice: { count: 1, die: "d8" }, range: { kind: "ranged", feet: 30 } }) },
  { category: "detection", words: /\b(sense|detect|see through|track|scan|feel for)\b/,
    build: () => ({ range: { kind: "ranged", feet: 60 }, dice: null }) },
  { category: "control", words: /\b(bind|restrain|trap|push|pull|knock|terrain|wall|grapple)\b/,
    build: () => ({ delivery: "save", saveAbility: "str", range: { kind: "ranged", feet: 30 }, dice: null }) },
  { category: "debuff", words: /\b(weaken|slow|blind|daze|hinder|sap|drain)\b/,
    build: () => ({ delivery: "save", saveAbility: "con", magnitude: 1, range: { kind: "ranged", feet: 30 }, dice: null }) },
  { category: "buff", words: /\b(allies|ally|team|empower|bless|inspire|strengthen|boost)\b/,
    build: () => ({ dice: { count: 1, die: "d4" }, range: { kind: "ranged", feet: 30 }, targets: 2 }) },
  { category: "area-damage", words: /\b(explo(de|sion)|burst|wave|storm|rain|eruption|nova)\b/,
    build: () => ({ dice: { count: 3, die: "d6" }, delivery: "save", saveAbility: "dex", range: { kind: "ranged", feet: 60 }, area: { shape: "radius", feet: 10 } }) },
  { category: "melee-damage", words: /\b(blade|sword|fist|punch|strike|claw|axe|spear|slash|whip)\b/,
    build: () => ({ dice: { count: 1, die: "d8" }, delivery: "attack", range: { kind: "reach", feet: 5 } }) },
  { category: "ranged-damage", words: /\b(bolt|blast|beam|arrow|shot|lance|projectile|fire at|throw)\b/,
    build: () => ({ dice: { count: 2, die: "d6" }, delivery: "attack", range: { kind: "ranged", feet: 60 } }) },
];

const DAMAGE_TYPES: [RegExp, string][] = [
  [/\b(fire|flame|burn|ember|blaze)\b/, "fire"], [/\b(ice|frost|cold|freez)/, "cold"], [/\b(lightning|spark|storm|thunderbolt)\b/, "lightning"],
  [/\b(thunder|sound|sonic)\b/, "thunder"], [/\b(acid|corrode)\b/, "acid"], [/\b(poison|venom|toxin)\b/, "poison"],
  [/\b(light|radian|holy|sun)\b/, "radiant"], [/\b(shadow|necro|rot|death)\b/, "necrotic"], [/\b(mind|psychic)\b/, "psychic"],
  [/\b(force|aura|energy)\b/, "force"],
];

const DAMAGING = new Set(["melee-damage", "ranged-damage", "area-damage", "summon"]);

const STOP = new Set(["that", "this", "with", "from", "into", "over", "then", "they", "them", "their", "have", "make", "makes", "lets", "when", "while", "around", "some", "someone", "something", "enemy", "enemies", "target"]);

function titleFrom(text: string): string {
  const words = text.replace(/[^\p{L}\s'-]/gu, " ").split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w.toLowerCase())).slice(0, 3);
  if (!words.length) return "New Ability";
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}

export function mockProposal(input: PromptInput): AbilityProposal {
  const text = `${input.description} ${input.look ?? ""} ${input.expectedResult ?? ""}`.toLowerCase();
  const rule = RULES.find((r) => r.words.test(text));
  const category = rule?.category ?? "utility";
  const damageType = DAMAGING.has(category) ? (DAMAGE_TYPES.find(([re]) => re.test(text))?.[1] ?? "force") : null;
  const base: Component = {
    category,
    summary: input.description.trim().split(/(?<=[.!?])\s/)[0] ?? input.description.trim(),
    dice: null,
    damageType,
    delivery: "automatic",
    saveAbility: null,
    range: { kind: "self", feet: 0 },
    area: null,
    speed: null,
    targets: 1,
    magnitude: null,
    potency: category === "abstract" ? "abstract" : "minor",
  };
  const comp: Component = { ...base, ...(rule?.build(text) ?? {}) };
  const bonus = has(text, /\b(bonus action|quick|instantly|swift)\b/);
  const lasting = has(text, /\b(lasts?|for a while|keeps?|maintain|stays?)\b/) || ["buff", "debuff", "defense", "movement", "detection", "control"].includes(category);
  const persistent = has(text, /\b(stays|persistent|always on|summoned weapon|until dismissed)\b/);
  return {
    name: input.existing?.name ?? titleFrom(input.description),
    look: input.look?.trim() || input.description.trim(),
    expectedResult: input.expectedResult?.trim() || comp.summary,
    governingAbility: input.existing?.governingAbility ?? "con",
    components: [comp],
    actions: [{ type: bonus ? "bonus-action" : "action", rpCost: 1 }],
    duration: persistent ? { kind: "end-of-battle", rounds: null } : lasting ? { kind: "rounds", rounds: 3 } : { kind: "instant", rounds: null },
    refreshRpCost: null,
    persistent,
    specialRules: "",
    upgrades: comp.dice ? [{ summary: "+1 die", rpCost: 1, kind: "extra-die", amount: 1, componentIndex: 0, maxTimes: 1 }] : [],
    reasoning: `Offline mock: read as ${category} from keywords; standard starting numbers.`,
    questionsForPlayer: rule ? [] : ["What should this ability do in play: harm, protect, move, sense, or something else?"],
    notesForDm: ["Proposed by the offline mock interpreter, not the AI."],
  };
}

export class MockInterpreter implements Interpreter {
  readonly name = "Offline mock";
  async interpret(input: PromptInput): Promise<InterpretResult> {
    if (!input.description.trim()) return { ok: false, code: "incomplete", message: "Describe the ability first." };
    return { ok: true, proposal: mockProposal(input), source: this.name };
  }
}
