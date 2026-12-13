import type { Ability, Character, CharacterState, Ruleset } from "@mythos/rules-data";
import type { z } from "zod";
import type { StateEvent } from "../hp.js";

export interface TraitContext<C> {
  config: C;
  character: Character;
  state: CharacterState;
  rules: Ruleset;
}

/** What a trait shows on the sheet. */
export interface TraitStatus {
  type: string;
  name: string;
  /** Short label for the current phase, e.g. "Stage 2: HP". */
  stage: string;
  rollMode: "normal" | "disadvantage";
  /** The software has reached a point only the DM can decide (it never decides story outcomes). */
  dmCall: boolean;
  notes: string[];
}

export interface ShortfallPayment {
  state: CharacterState;
  events: StateEvent[];
  hpPaid: number;
  maxHpPaid: number;
}

/**
 * A power trait: an optional rule module attached to one power. All hooks are pure and optional.
 * New traits are added by writing a module and registering it; characters opt in through data.
 */
export interface TraitModule<C = unknown> {
  type: string;
  name: string;
  description: string;
  /** Validates and fills defaults for the attachment's config. */
  config: z.ZodType<C, z.ZodTypeDef, unknown>;
  /** Pays RP the character doesn't have. Return null to refuse (then the cast fails). */
  coverShortfall?(ctx: TraitContext<C>, rpShort: number, ability: Ability): ShortfallPayment | null;
  /** Extra RP to roll normally while the trait imposes disadvantage, or null if not offered. */
  rollNormallyCost?(ctx: TraitContext<C>): number | null;
  /** Lets the trait record what happened after a cast (e.g. whether life force was used). */
  afterCast?(ctx: TraitContext<C>, paidWithLifeForce: boolean): CharacterState;
  status?(ctx: TraitContext<C>): TraitStatus;
  /** Runs at the start of a long rest, before HP and RP are refilled. */
  onLongRest?(ctx: TraitContext<C>): { state: CharacterState; events: StateEvent[] };
}
