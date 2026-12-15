// An offline stand-in for the AI: reads keywords, picks effect types and middle-of-the-road numbers.
// Deterministic and free: the default whenever the live AI isn't set up. It is deliberately simple; the rules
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

// Patterns match word beginnings, so "explodes", "exploding" and "explosion" all count.
// First match wins, so more specific effect types come first.
const RULES: Rule[] = [
  { category: "abstract", words: /\b(lie|lies|lying|truth|fear|memor|curse|dream|soul|fate|luck)/,
    build: () => ({ delivery: "save", saveAbility: "wis", range: { kind: "ranged", feet: 30 }, potency: "abstract", dice: null }) },
  { category: "movement", words: /\b(fly|flies|flight|flying|soar|swim|climb|burrow|teleport|blink|dash|leap|glide|levitat)/,
    build: (t) => ({
      speed: {
        mode: has(t, /teleport|blink/) ? "teleport" : has(t, /swim/) ? "swim" : has(t, /climb/) ? "climb" : has(t, /burrow/) ? "burrow" : has(t, /fly|flies|flight|soar|glide|levitat/) ? "fly" : "walk",
        feet: 30,
      },
      range: { kind: "self", feet: 0 }, dice: null,
    }) },
  { category: "healing", words: /\b(heal|mend|restor|cure|regenerat|patch up)/,
    build: (t) => ({ dice: { count: 2, die: "d8" }, range: has(t, /\b(range|distance|afar|feet|across)/) ? { kind: "ranged", feet: 30 } : { kind: "touch", feet: 0 } }) },
  { category: "defense", words: /\b(shield|armou?r|ward|barrier|protect|deflect|block)/,
    build: () => ({ magnitude: 2, range: { kind: "self", feet: 0 }, dice: null }) },
  { category: "summon", words: /\b(summon|conjur|call forth|creature|familiar|minion|swarm)/,
    build: () => ({ dice: { count: 1, die: "d8" }, range: { kind: "ranged", feet: 30 } }) },
  { category: "detection", words: /\b(sens|detect|see through|track|scan|feel for|perceiv)/,
    build: () => ({ range: { kind: "ranged", feet: 60 }, dice: null }) },
  { category: "control", words: /\b(bind|restrain|trap|push|pull|knock|terrain|wall|grappl|entangl|shove|hold)/,
    build: () => ({ delivery: "save", saveAbility: "str", range: { kind: "ranged", feet: 30 }, dice: null }) },
  { category: "debuff", words: /\b(weaken|slow|blind|daze|hinder|sap|drain|stun|confus|poison)/,
    build: () => ({ delivery: "save", saveAbility: "con", magnitude: 1, range: { kind: "ranged", feet: 30 }, dice: null }) },
  { category: "buff", words: /\b(allies|ally|team|empower|bless|inspir|strengthen|boost|enhanc)/,
    build: () => ({ dice: { count: 1, die: "d4" }, range: { kind: "ranged", feet: 30 }, targets: 2 }) },
  { category: "area-damage", words: /\b(explo|burst|wave|storm|rain|erupt|nova|shockwave|inferno)/,
    build: () => ({ dice: { count: 3, die: "d6" }, delivery: "save", saveAbility: "dex", range: { kind: "ranged", feet: 60 }, area: { shape: "radius", feet: 10 } }) },
  { category: "melee-damage", words: /\b(blade|sword|fist|punch|strike|claw|axe|spear|slash|whip|kick|bite)/,
    build: () => ({ dice: { count: 1, die: "d8" }, delivery: "attack", range: { kind: "reach", feet: 5 } }) },
  { category: "ranged-damage", words: /\b(bolt|blast|beam|arrow|shot|shoot|lance|projectile|fire at|throw|hurl|launch)/,
    build: () => ({ dice: { count: 2, die: "d6" }, delivery: "attack", range: { kind: "ranged", feet: 60 } }) },
];

/** Effects that can ride along with damage as a second part of the ability. */
const SIDE_EFFECTS = new Set(["control", "debuff", "defense", "movement"]);

const NUMBERS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 };

/** Reads an area from phrases like "everyone near the target", "a cone", "in a line", "around me". */
function areaFrom(text: string): Component["area"] {
  if (has(text, /\bcone\b/)) return { shape: "cone", feet: 15 };
  if (has(text, /\b(line|in a row)\b/)) return { shape: "line", feet: 30 };
  if (has(text, /\b(cube|square)\b/)) return { shape: "cube", feet: 10 };
  if (has(text, /\b(everyone|everything|all|anyone|each)\b.{0,20}\b(near|around|within|close|nearby|in the area)|\baround (me|it|them|the target)|\bradius\b|\barea\b|\bsplash/))
    return { shape: "radius", feet: has(text, /\b(wide|large|huge|big|whole)\b/) ? 15 : 10 };
  return null;
}

function targetsFrom(text: string): number | null {
  const m = text.match(/\b(two|three|four|five|six|[2-6])\s+(enemies|targets|foes|allies|people|creatures|friends)/);
  return m ? NUMBERS[m[1]!]! : null;
}

const DAMAGE_TYPES: [RegExp, string][] = [
  [/\b(fire|flame|burn|ember|blaze)\b/, "fire"], [/\b(ice|frost|cold|freez)/, "cold"], [/\b(lightning|spark|storm|thunderbolt)\b/, "lightning"],
  [/\b(thunder|sound|sonic)\b/, "thunder"], [/\b(acid|corrode)\b/, "acid"], [/\b(poison|venom|toxin)\b/, "poison"],
  [/\b(light|radian|holy|sun)\b/, "radiant"], [/\b(shadow|necro|rot|death)\b/, "necrotic"], [/\b(mind|psychic)\b/, "psychic"],
  [/\b(force|aura|energy)\b/, "force"],
  [/\b(stone|rock|earth|fist|punch|kick|club|hammer|boulder)/, "bludgeoning"], [/\b(blade|sword|claw|slash|axe|razor)/, "slashing"],
  [/\b(arrow|spear|spike|thorn|pierc|needle|stinger)/, "piercing"],
];

const DAMAGING = new Set(["melee-damage", "ranged-damage", "area-damage", "summon"]);

const STOP = new Set(["that", "this", "with", "from", "into", "over", "then", "they", "them", "their", "have", "make", "makes", "lets", "when", "while", "around", "some", "someone", "something", "enemy", "enemies", "target"]);

function titleFrom(text: string): string {
  const words = text.replace(/[^\p{L}\s'-]/gu, " ").split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w.toLowerCase())).slice(0, 3);
  if (!words.length) return "New Ability";
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}

export function mockProposal(input: PromptInput): AbilityProposal {
  const said = input.description.toLowerCase();
  const text = `${input.description} ${input.look ?? ""} ${input.expectedResult ?? ""}`.toLowerCase();
  // The player's description decides; the look and expected result only help when it says nothing usable.
  const matches = RULES.filter((r) => r.words.test(said));
  // When harm and a side effect are both described ("punch and knock back"), the harm leads.
  const first = matches[0];
  const harm = matches.find((r) => DAMAGING.has(r.category));
  const rule = (first && SIDE_EFFECTS.has(first.category) && harm ? harm : first) ?? RULES.find((r) => r.words.test(text));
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
  const comp: Component = { ...base, ...(rule?.build(said || text) ?? {}) };
  const area = areaFrom(said);
  if (area && !comp.speed) {
    comp.area = area;
    if (DAMAGING.has(category) && comp.delivery === "attack") comp.delivery = "save", comp.saveAbility = "dex";
  }
  const targets = targetsFrom(said);
  if (targets && !comp.area) comp.targets = targets;

  // A second effect, e.g. damage that also knocks back, or a strike that slows.
  const components: Component[] = [comp];
  const side = RULES.find((r) => r !== rule && SIDE_EFFECTS.has(r.category) && r.words.test(said));
  if (side && DAMAGING.has(category)) {
    const extra = side.build(said);
    components.push({
      ...base, category: side.category, damageType: null, dice: null,
      summary: `Also ${side.category === "control" ? "moves or holds the target" : side.category === "debuff" ? "weakens the target" : side.category === "defense" ? "protects you" : "moves you"}`,
      ...extra,
      range: extra.range?.kind === "self" ? extra.range : comp.range,
      area: comp.area,
      targets: comp.targets,
    });
  }

  const bonus = has(text, /\b(bonus action|quick|instantly|swift)/);
  const lasting = has(said, /\b(lasts?|for a while|keeps?|maintain|stays?|for (a few|several) (rounds|turns))\b/) || ["buff", "debuff", "defense", "movement", "detection", "control"].includes(category);
  const persistent = has(said, /\b(stays|persistent|always on|summoned weapon|until dismissed)\b/);
  return {
    name: input.existing?.name ?? titleFrom(input.description),
    look: input.look?.trim() || input.description.trim(),
    expectedResult: input.expectedResult?.trim() || comp.summary,
    governingAbility: input.existing?.governingAbility ?? (category === "melee-damage" ? "str" : ["ranged-damage", "movement"].includes(category) ? "dex" : ["healing", "detection", "buff"].includes(category) ? "wis" : "con"),
    components,
    actions: [{ type: bonus ? "bonus-action" : "action", rpCost: 1 }],
    duration: persistent ? { kind: "end-of-battle", rounds: null } : lasting ? { kind: "rounds", rounds: 3 } : { kind: "instant", rounds: null },
    refreshRpCost: null,
    persistent,
    specialRules: "",
    upgrades: comp.dice ? [{ summary: "+1 die", rpCost: 1, kind: "extra-die", amount: 1, componentIndex: 0, maxTimes: 1 }] : [],
    reasoning: `Offline helper: read as ${components.map((c) => c.category).join(" + ")} from keywords; standard starting numbers.`,
    questionsForPlayer: rule ? [] : ["What should this ability do in play: harm, protect, move, sense, or something else?"],
    notesForDm: ["Built by the offline helper from keywords, not by the AI. Check that the numbers match the description."],
  };
}

export class MockInterpreter implements Interpreter {
  readonly name = "Offline helper (no AI)";
  async interpret(input: PromptInput): Promise<InterpretResult> {
    if (!input.description.trim()) return { ok: false, code: "incomplete", message: "Describe the ability first." };
    return { ok: true, proposal: mockProposal(input), source: this.name };
  }
}
