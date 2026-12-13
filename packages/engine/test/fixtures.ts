import { Character, type CharacterInput } from "@mythos/rules-data";

/** A valid level-1 character: Soldier Orc with a d8 body, built with the standard array. */
export function makeCharacter(overrides: Partial<CharacterInput> = {}): Character {
  return Character.parse({
    id: "c1",
    name: "Test Character",
    level: 1,
    speciesId: "orc",
    backgroundId: "soldier",
    backgroundIncreases: { str: 2, con: 1 },
    abilityScoreMethod: "standard-array",
    baseScores: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 },
    hitDie: "d8",
    savingThrowProficiencies: ["str", "con"],
    skillProficiencies: ["perception", "survival", "acrobatics"],
    affinityIds: ["fire"],
    ...overrides,
  });
}

import { Ability, Power, type AbilityInput, type PowerInput } from "@mythos/rules-data";

export function makePower(overrides: Partial<PowerInput> = {}): Power {
  return Power.parse({ id: "flame", name: "Test Flame", affinityId: "fire", masteryStage: "novice", ...overrides });
}

/**
 * An evolution track shaped like the Tejas Urre plan: Evolution 1 takes Adept to Specialist, Evolution 2
 * takes Specialist to Expert, and Master is reached by normal promotion.
 */
export const twoEvolutionTrack: PowerInput["evolutionTrack"] = [
  { name: "Evolution 1", gatesStage: "specialist",
    ceilings: { from: "adept", dieSteps: 1, rangeMultiplier: 1.5, duration: { addRounds: 1, multiplier: 1.5, pick: "larger" } } },
  { name: "Evolution 2", gatesStage: "expert",
    ceilings: { from: "adept", dieSteps: 2, rangeMultiplier: 2, duration: { multiplier: 2 } } },
];

export function makeAbility(overrides: Partial<AbilityInput> = {}): Ability {
  return Ability.parse({
    id: "bolt",
    name: "Test Bolt",
    powerId: "flame",
    governingAbility: "wis",
    components: [{ category: "ranged-damage", summary: "A bolt of flame.", dice: { count: 1, die: "d6" }, delivery: "attack", range: { kind: "ranged", feet: 60 } }],
    actions: [{ type: "action", rpCost: 1 }],
    duration: { kind: "instant" },
    ...overrides,
  });
}

// Abilities shaped like the four Tejas Urre Novice abilities, used to prove the engine supports the reference.
export const soulBladeLike = (o: Partial<AbilityInput> = {}) => makeAbility({
  id: "soul-blade", name: "Soul Blade", persistent: true,
  components: [{ category: "melee-damage", summary: "Greatsword of soul flame.", dice: { count: 1, die: "d6" }, delivery: "attack", range: { kind: "reach", feet: 10 } }],
  actions: [{ type: "action", rpCost: 2 }],
  duration: { kind: "end-of-battle" },
  upgrades: [{ summary: "Raise one strike to the next die size.", rpCost: 1, kind: "die-step" }],
  specialRules: "Out of RP: the blade stays; basic attacks deal one die size above the user's default.",
  ...o,
});

export const soulArmorLike = (o: Partial<AbilityInput> = {}) => makeAbility({
  id: "soul-armor", name: "Soul Armor",
  components: [{ category: "defense", summary: "+2 AC robe of soul flame.", range: { kind: "self" }, magnitude: 2 }],
  actions: [{ type: "action", rpCost: 1 }, { type: "bonus-action", rpCost: 2 }],
  duration: { kind: "rounds", rounds: 3 }, refreshRpCost: 1,
  ...o,
});

export const teamBuffLike = (o: Partial<AbilityInput> = {}) => makeAbility({
  id: "team-buff", name: "Team Buff",
  components: [{ category: "buff", summary: "Advantage on attack rolls.", range: { kind: "ranged", feet: 30 }, targets: 2, potency: "moderate" }],
  actions: [{ type: "action", rpCost: 2 }],
  duration: { kind: "rounds", rounds: 2 }, refreshRpCost: 1, exclusiveWith: ["flame-sense"],
  ...o,
});

export const flameSenseLike = (o: Partial<AbilityInput> = {}) => makeAbility({
  id: "flame-sense", name: "Flame Sense",
  components: [{ category: "detection", summary: "Detects living creatures; blocked by metal.", range: { kind: "ranged", feet: 60 } }],
  actions: [{ type: "action", rpCost: 1 }],
  duration: { kind: "concentration" }, exclusiveWith: ["team-buff"],
  upgrades: [{ summary: "+30 ft.", rpCost: 1, kind: "range", amount: 30, maxTimes: 2 }],
  ...o,
});
