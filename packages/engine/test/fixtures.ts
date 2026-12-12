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
