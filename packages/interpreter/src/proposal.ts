// The shape the AI must return. It mirrors the stored Ability, but every field is required
// (optional values are null) so it works as a strict structured-output schema.
// The AI only proposes; the rules engine checks and clamps every number afterwards.
import { z } from "zod/v4";
import {
  ABILITY_KEYS,
  ACTION_TYPES,
  Ability,
  POTENCY_TIERS,
  type Ability as AbilityT,
} from "@mythos/rules-data";

const DIE = ["d4", "d6", "d8", "d10", "d12"] as const;
/** Whole numbers; plain numbers keep the schema clean, and proposalToAbility rounds them. */
const whole = () => z.number();
/** Rounds and floors at a minimum. */
const n = (v: number, min: number) => Math.max(min, Math.round(v));

export const ProposedComponent = z.object({
  category: z.string().describe("Effect type id from the list provided, or a short new id if none fits."),
  summary: z.string().describe("One sentence: what this part of the ability does."),
  dice: z.object({ count: whole(), die: z.enum(DIE) }).nullable(),
  damageType: z.string().nullable(),
  delivery: z.enum(["attack", "save", "automatic"]),
  saveAbility: z.enum(ABILITY_KEYS).nullable(),
  range: z.object({ kind: z.enum(["self", "touch", "reach", "ranged"]), feet: whole() }),
  area: z.object({ shape: z.enum(["radius", "cone", "line", "cube"]), feet: whole() }).nullable(),
  speed: z.object({ mode: z.enum(["walk", "fly", "swim", "climb", "burrow", "teleport"]), feet: whole() }).nullable(),
  targets: whole(),
  magnitude: whole().nullable(),
  potency: z.enum(POTENCY_TIERS),
});

export const AbilityProposal = z.object({
  name: z.string(),
  look: z.string().describe("How it looks and feels when used, in the player's spirit."),
  expectedResult: z.string().describe("What happens in play, in plain language."),
  governingAbility: z.enum(ABILITY_KEYS),
  components: z.array(ProposedComponent),
  actions: z.array(z.object({ type: z.enum(ACTION_TYPES), rpCost: whole() })),
  duration: z.object({
    kind: z.enum(["instant", "rounds", "concentration", "end-of-battle"]),
    rounds: whole().nullable(),
  }),
  refreshRpCost: whole().nullable(),
  persistent: z.boolean(),
  specialRules: z.string(),
  upgrades: z.array(
    z.object({
      summary: z.string(),
      rpCost: whole(),
      kind: z.enum(["die-step", "extra-die", "range", "area", "speed", "duration", "targets", "magnitude", "other"]),
      amount: whole(),
      componentIndex: whole(),
      maxTimes: whole(),
    }),
  ),
  reasoning: z.string().describe("Short explanation of the numbers chosen."),
  questionsForPlayer: z.array(z.string()).describe("Only if the description is genuinely ambiguous; otherwise empty."),
  notesForDm: z.array(z.string()).describe("Anything the DM should look at; otherwise empty."),
});
export type AbilityProposal = z.infer<typeof AbilityProposal>;

const nn = <T,>(v: T | null): T | undefined => (v === null ? undefined : v);

/** Turns a proposal into a stored-ability draft. Throws if the proposal can't form a valid ability. */
export function proposalToAbility(
  p: AbilityProposal,
  meta: { id: string; powerId: string; description: string; existing?: AbilityT },
): AbilityT {
  const duration =
    p.duration.kind === "rounds" ? { kind: "rounds" as const, rounds: n(p.duration.rounds ?? 1, 1) } : { kind: p.duration.kind };
  return Ability.parse({
    id: meta.id,
    name: p.name,
    description: meta.description,
    look: p.look,
    expectedResult: p.expectedResult,
    powerId: meta.powerId,
    governingAbility: p.governingAbility,
    components: p.components.map((c) => ({
      category: c.category,
      summary: c.summary,
      dice: c.dice ? { count: n(c.dice.count, 1), die: c.dice.die } : undefined,
      damageType: nn(c.damageType),
      delivery: c.delivery,
      saveAbility: nn(c.saveAbility),
      range: { kind: c.range.kind, feet: n(c.range.feet, 0) },
      area: c.area ? { shape: c.area.shape, feet: n(c.area.feet, 0) } : undefined,
      speed: c.speed ? { mode: c.speed.mode, feet: n(c.speed.feet, 0) } : undefined,
      targets: n(c.targets, 1),
      magnitude: c.magnitude === null ? undefined : n(c.magnitude, 0),
      potency: c.potency,
    })),
    actions: p.actions.map((a) => ({ type: a.type, rpCost: n(a.rpCost, 0) })),
    duration,
    refreshRpCost: p.refreshRpCost === null ? undefined : n(p.refreshRpCost, 0),
    persistent: p.persistent,
    specialRules: p.specialRules,
    upgrades: p.upgrades.map((u) => ({
      ...u,
      rpCost: n(u.rpCost, 0),
      amount: n(u.amount, 1),
      componentIndex: n(u.componentIndex, 0),
      maxTimes: n(u.maxTimes, 1),
    })),
    exclusiveWith: meta.existing?.exclusiveWith ?? [],
    reasoning: p.reasoning,
    status: "draft",
    pendingGrowth: false,
  });
}
