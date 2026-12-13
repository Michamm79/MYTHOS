import type { Character, CharacterState, Power, Ruleset, TraitAttachment } from "@mythos/rules-data";
import { lifeForceDrain } from "./life-force-drain.js";
import type { TraitContext, TraitModule, TraitStatus } from "./types.js";

const registry = new Map<string, TraitModule<unknown>>();

/** Adds a trait module. New power traits are written as modules and registered here. */
export function registerTrait<C>(module: TraitModule<C>): void {
  registry.set(module.type, module as TraitModule<unknown>);
}
export const getTrait = (type: string): TraitModule<unknown> | undefined => registry.get(type);
export const registeredTraits = (): TraitModule<unknown>[] => [...registry.values()];

registerTrait(lifeForceDrain);

/** A power's trait with its config parsed (defaults filled in). Throws on bad config; validatePower reports it first. */
export interface BoundTrait {
  module: TraitModule<unknown>;
  ctx: (state: CharacterState) => TraitContext<unknown>;
}

export function bindTraits(power: Power, character: Character, rules: Ruleset): BoundTrait[] {
  return power.traits.flatMap((t: TraitAttachment) => {
    const module = registry.get(t.type);
    if (!module) return [];
    const config = module.config.parse(t.config);
    return [{ module, ctx: (state: CharacterState) => ({ config, character, state, rules }) }];
  });
}

/** Every trait status on the character, across all powers. */
export function traitStatuses(character: Character, state: CharacterState, rules: Ruleset): (TraitStatus & { powerId: string })[] {
  return character.powers.flatMap((p) =>
    bindTraits(p, character, rules).flatMap((b) => (b.module.status ? [{ ...b.module.status(b.ctx(state)), powerId: p.id }] : [])),
  );
}
