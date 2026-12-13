// Life-force drain: once RP is empty, special abilities are paid for with the wielder's own life.
//   Stage 1 (RP): normal.            Stage 2 (HP): each missing RP costs HP; rolls at disadvantage
//   unless the player pays extra.    Stage 3 (≤ 10% HP): each missing RP lowers max HP instead.
//   The edge (≤ 5% HP): the software stops at "DM's call". It never decides the story outcome.
// Long rests return only part of the max HP lost, and less the more was lost.
import { z } from "zod";
import { dieFaces } from "../lookup.js";
import { averageHpPerLevel } from "../stats.js";
import { normalMaxHp, type StateEvent } from "../hp.js";
import type { TraitContext, TraitModule, TraitStatus } from "./types.js";

const RecoveryTier = z.object({
  /** Applies when the max HP lost is at most this fraction of max HP. */
  upToFraction: z.number().min(0).max(1),
  numerator: z.number().int().min(0),
  denominator: z.number().int().min(1),
});

export const LifeForceDrainConfig = z.object({
  /** HP per missing RP: the average of the character's hit die (d8 → 5), or a fixed number. */
  hpPerRp: z.union([z.literal("hit-die-average"), z.number().int().min(1)]).default("hit-die-average"),
  maxHpStageAt: z.number().min(0).max(1).default(0.1),
  edgeAt: z.number().min(0).max(1).default(0.05),
  /** Extra RP (paid the same way) to roll normally while draining. */
  rollNormallyExtraRp: z.number().int().min(0).default(1),
  recovery: z
    .array(RecoveryTier)
    .min(1)
    .default([
      { upToFraction: 0.25, numerator: 1, denominator: 2 },
      { upToFraction: 0.5, numerator: 2, denominator: 5 },
      { upToFraction: 1, numerator: 1, denominator: 3 },
    ]),
});
export type LifeForceDrainConfig = z.infer<typeof LifeForceDrainConfig>;

export const LIFE_FORCE_DRAIN = "life-force-drain";

type Ctx = TraitContext<LifeForceDrainConfig>;
type Stage = "rp" | "hp" | "max-hp" | "edge";

const hpPerRp = (ctx: Ctx): number =>
  ctx.config.hpPerRp === "hit-die-average" ? averageHpPerLevel(dieFaces(ctx.character.hitDie)) : ctx.config.hpPerRp;

const maxNow = (ctx: Ctx, s = ctx.state) =>
  Math.max(1, normalMaxHp(ctx.character, ctx.rules) - s.permanentMaxHpLoss - s.maxHpLostSinceRest);

export function drainStage(ctx: Ctx, s = ctx.state): Stage {
  if (s.currentRp > 0) return "rp";
  const max = maxNow(ctx, s);
  if (s.currentHp <= max * ctx.config.edgeAt) return "edge";
  if (s.currentHp <= max * ctx.config.maxHpStageAt) return "max-hp";
  return "hp";
}

const STAGE_LABEL: Record<Stage, string> = {
  rp: "Stage 1: Resonance",
  hp: "Stage 2: life force (HP)",
  "max-hp": "Stage 3: life force (max HP)",
  edge: "The edge",
};

export const lifeForceDrain: TraitModule<LifeForceDrainConfig> = {
  type: LIFE_FORCE_DRAIN,
  name: "Life-force drain",
  description: "When RP runs out, special abilities draw on HP, then on max HP. At the edge, the DM decides what happens.",
  config: LifeForceDrainConfig,

  coverShortfall(ctx, rpShort) {
    const s = structuredClone(ctx.state);
    const h = hpPerRp(ctx);
    let hpPaid = 0;
    let maxHpPaid = 0;
    const events: StateEvent[] = [];
    for (let i = 0; i < rpShort; i++) {
      const max = maxNow(ctx, s);
      if (s.currentHp > max * ctx.config.maxHpStageAt) {
        const take = Math.min(h, s.currentHp);
        s.currentHp -= take;
        hpPaid += take;
      } else {
        s.maxHpLostSinceRest += h;
        maxHpPaid += h;
        s.currentHp = Math.min(s.currentHp, maxNow(ctx, s));
      }
    }
    if (hpPaid) events.push({ kind: "drain.hp", message: `Life force: paid ${hpPaid} HP for ${rpShort} missing RP (${h} HP each).` });
    if (maxHpPaid) events.push({ kind: "drain.maxHp", message: `Life force: max HP reduced by ${maxHpPaid}. Part of it returns after a long rest.` });
    const before = drainStage(ctx);
    const after = drainStage(ctx, s);
    if (after === "max-hp" && before !== "max-hp")
      events.push({ kind: "drain.stage3", message: `At ${Math.round(ctx.config.maxHpStageAt * 100)}% HP or below: further abilities reduce max HP.` });
    if (after === "edge")
      events.push({ kind: "drain.edge", message: "The edge: HP is critically low. DM's call." });
    return { state: s, events, hpPaid, maxHpPaid };
  },

  rollNormallyCost: (ctx) => ctx.config.rollNormallyExtraRp,

  afterCast(ctx, paidWithLifeForce) {
    return { ...ctx.state, traitState: { ...ctx.state.traitState, [LIFE_FORCE_DRAIN]: { lifeForceUsed: paidWithLifeForce } } };
  },

  status(ctx): TraitStatus {
    const stage = drainStage(ctx);
    const draining = ctx.state.currentRp === 0 && ctx.state.traitState[LIFE_FORCE_DRAIN]?.lifeForceUsed === true;
    const h = hpPerRp(ctx);
    const notes: string[] = [];
    if (stage === "hp") notes.push(`Special abilities cost ${h} HP per missing RP.`);
    if (stage === "max-hp" || stage === "edge") notes.push(`Special abilities lower max HP by ${h} per missing RP.`);
    if (draining) notes.push(`Rolls at disadvantage; spend +${ctx.config.rollNormallyExtraRp} RP (paid in life force) to roll normally.`);
    if (stage === "edge") notes.push("DM's call.");
    return { type: LIFE_FORCE_DRAIN, name: "Life-force drain", stage: STAGE_LABEL[stage], rollMode: draining ? "disadvantage" : "normal", dmCall: stage === "edge", notes };
  },

  onLongRest(ctx) {
    const s = structuredClone(ctx.state);
    const lost = s.maxHpLostSinceRest;
    if (lost === 0) return { state: s, events: [] };
    const before = Math.max(1, normalMaxHp(ctx.character, ctx.rules) - s.permanentMaxHpLoss);
    const fraction = lost / before;
    const tier = ctx.config.recovery.find((t) => fraction <= t.upToFraction) ?? ctx.config.recovery.at(-1)!;
    const recovered = Math.floor((lost * tier.numerator) / tier.denominator);
    s.permanentMaxHpLoss += lost - recovered;
    s.maxHpLostSinceRest = 0;
    return {
      state: s,
      events: [{
        kind: "drain.recovery",
        message: `Long rest: ${recovered} of ${lost} lost max HP returned (${tier.numerator}/${tier.denominator}). ${lost - recovered} stays lost until an evolution.`,
      }],
    };
  },
};
