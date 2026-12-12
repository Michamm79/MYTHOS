// Data shapes for MYTHOS rules and characters.
//
// Every rule the engine applies lives in a Ruleset: plain data that the DM can
// edit. The engine never hard-codes numbers; it reads them from here.
import { z } from "zod";

export const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"] as const;
export const AbilityKey = z.enum(ABILITY_KEYS);
export type AbilityKey = z.infer<typeof AbilityKey>;

export const DIE_SIZES = ["d4", "d6", "d8", "d10", "d12"] as const;
export const Die = z.enum(DIE_SIZES);
export type Die = z.infer<typeof Die>;

const Id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "ids are lowercase-kebab-case");

/** Where a piece of content comes from. SRD content carries CC-BY-4.0 attribution. */
export const ContentSource = z.enum(["srd-5.2", "enchala", "custom"]);

/** What a species, background or feat hands the character beyond flavor text. */
export const Grants = z
  .object({
    /** Fixed skill proficiencies (skill ids). */
    skills: z.array(Id).default([]),
    /** Skills the player chooses; `from` omitted means any skill. */
    skillChoices: z.object({ count: z.number().int().min(1), from: z.array(Id).optional() }).optional(),
    /** An extra origin feat of the player's choice (e.g. SRD Human "Versatile"). */
    originFeatChoice: z.boolean().default(false),
    /** Bonus max HP gained per character level (e.g. SRD Dwarf "Dwarven Toughness"). */
    hpPerLevel: z.number().int().default(0),
    /** Flat AC bonus (always on). */
    acBonus: z.number().int().default(0),
    /** Add proficiency bonus to initiative (e.g. SRD "Alert"). */
    initiativeProficiency: z.boolean().default(false),
  })
  .default({});
export type Grants = z.infer<typeof Grants>;

export const Trait = z.object({ name: z.string(), summary: z.string() });

export const SkillDef = z.object({ id: Id, name: z.string(), ability: AbilityKey });
export type SkillDef = z.infer<typeof SkillDef>;

export const SpeciesDef = z.object({
  id: Id,
  name: z.string(),
  source: ContentSource,
  sizes: z.array(z.enum(["Tiny", "Small", "Medium", "Large"])).min(1),
  speed: z.number().int().positive(),
  darkvision: z.number().int().min(0).default(0),
  traits: z.array(Trait).default([]),
  grants: Grants,
});
export type SpeciesDef = z.infer<typeof SpeciesDef>;

export const BackgroundDef = z.object({
  id: Id,
  name: z.string(),
  source: ContentSource,
  /** The three abilities the background's +2/+1 or +1/+1/+1 increase may go to. */
  abilityOptions: z.array(AbilityKey).length(3),
  originFeat: Id,
  tool: z.string().optional(),
  grants: Grants,
});
export type BackgroundDef = z.infer<typeof BackgroundDef>;

export const FeatCategory = z.enum(["origin", "general", "fighting-style", "epic-boon"]);
export type FeatCategory = z.infer<typeof FeatCategory>;

export const FeatDef = z.object({
  id: Id,
  name: z.string(),
  source: ContentSource,
  category: FeatCategory,
  repeatable: z.boolean().default(false),
  prerequisite: z
    .object({
      minLevel: z.number().int().min(1).max(20).optional(),
      /** At least one of these abilities must be at or above `minScore`. */
      anyAbilityAtLeast: z.object({ abilities: z.array(AbilityKey).min(1), minScore: z.number().int() }).optional(),
    })
    .default({}),
  /** Ability score increase the feat grants. */
  abilityIncrease: z
    .object({
      total: z.number().int().min(1),
      maxPerAbility: z.number().int().min(1),
      options: z.array(AbilityKey).min(1),
      maxScore: z.number().int(),
    })
    .optional(),
  grants: Grants,
  summary: z.string(),
});
export type FeatDef = z.infer<typeof FeatDef>;

export const HitDieOption = z.object({
  die: Die,
  /** Short flavor line shown at character creation. */
  label: z.string(),
  /** Trade-off perks so that a bigger die isn't automatically best. */
  perks: z.object({
    rpBonus: z.number().int().default(0),
    extraSkillChoices: z.number().int().min(0).default(0),
  }),
});
export type HitDieOption = z.infer<typeof HitDieOption>;

export const AffinityDef = z.object({
  id: Id,
  name: z.string(),
  group: z.enum(["elemental", "other", "unclassified", "custom"]),
  description: z.string().default(""),
  builtIn: z.boolean().default(false),
});
export type AffinityDef = z.infer<typeof AffinityDef>;

export const MasteryStageDef = z.object({ id: Id, name: z.string(), order: z.number().int().min(0) });
export type MasteryStageDef = z.infer<typeof MasteryStageDef>;

const twentyLevels = <T extends z.ZodTypeAny>(t: T) => z.array(t).length(20);

export const CreationRules = z.object({
  standardArray: z.array(z.number().int()).length(6),
  pointBuy: z.object({
    budget: z.number().int().positive(),
    /** Cost by score, e.g. {"8":0, ..., "15":9}. Scores not listed are not buyable. */
    costs: z.record(z.string(), z.number().int().min(0)),
  }),
  rolled: z.object({ min: z.number().int(), max: z.number().int() }),
  /** Highest score from normal advancement (feats may set their own cap, e.g. epic boons). */
  maxScore: z.number().int(),
  savingThrowPicks: z.number().int().min(0),
  skillPicks: z.number().int().min(0),
});
export type CreationRules = z.infer<typeof CreationRules>;

export const Progression = z.object({
  /** XP needed to reach each level; index 0 = level 1. */
  xpThresholds: twentyLevels(z.number().int().min(0)),
  /** Proficiency bonus at each level; index 0 = level 1. */
  proficiencyBonus: twentyLevels(z.number().int()),
  /** Levels at which the character picks a general feat (Ability Score Improvement etc.). */
  generalFeatLevels: z.array(z.number().int().min(1).max(20)),
  /** Levels at which the character picks an epic boon. */
  epicBoonLevels: z.array(z.number().int().min(1).max(20)),
});
export type Progression = z.infer<typeof Progression>;

export const ResonanceRules = z.object({
  /** Max RP = base + perLevel × (level − 1) + hit-die perk + character bonus. */
  base: z.number().int().min(0),
  perLevel: z.number().int().min(0),
  /** Short rest restores ceil(max × numerator / denominator), never above max. */
  shortRest: z.object({ numerator: z.number().int().min(0), denominator: z.number().int().min(1) }),
});
export type ResonanceRules = z.infer<typeof ResonanceRules>;

export const Ruleset = z.object({
  id: Id,
  version: z.number().int().min(1),
  name: z.string(),
  attribution: z.string(),
  creation: CreationRules,
  progression: Progression,
  resonance: ResonanceRules,
  skills: z.array(SkillDef),
  species: z.array(SpeciesDef),
  backgrounds: z.array(BackgroundDef),
  feats: z.array(FeatDef),
  hitDice: z.array(HitDieOption).min(1),
  affinities: z.array(AffinityDef),
  masteryStages: z.array(MasteryStageDef).min(1),
});
export type Ruleset = z.infer<typeof Ruleset>;

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

export const AbilityScores = z.object({
  str: z.number().int(),
  dex: z.number().int(),
  con: z.number().int(),
  int: z.number().int(),
  wis: z.number().int(),
  cha: z.number().int(),
});
export type AbilityScores = z.infer<typeof AbilityScores>;

const AbilityIncreases = z.record(AbilityKey, z.number().int()).default({});

/** A feat taken at a level-based feat slot (general feat or epic boon). */
export const LevelFeat = z.object({
  level: z.number().int().min(1).max(20),
  featId: Id,
  abilityIncreases: AbilityIncreases,
  /** Skill ids picked through the feat's grants.skillChoices, if any. */
  skillChoices: z.array(Id).default([]),
});
export type LevelFeat = z.infer<typeof LevelFeat>;

export const OriginFeatPick = z.object({
  featId: Id,
  abilityIncreases: AbilityIncreases,
  skillChoices: z.array(Id).default([]),
});
export type OriginFeatPick = z.infer<typeof OriginFeatPick>;

export const Character = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  level: z.number().int().min(1).max(20),
  xp: z.number().int().min(0).optional(),

  speciesId: Id,
  size: z.enum(["Tiny", "Small", "Medium", "Large"]).optional(),
  /** Skills picked through the species' grants.skillChoices (e.g. Human "Skillful"). */
  speciesSkillChoices: z.array(Id).default([]),
  /** Origin feat from the species (e.g. Human "Versatile"), when the species grants one. */
  speciesOriginFeat: OriginFeatPick.optional(),

  backgroundId: Id,
  /** +2/+1 or +1/+1/+1 spread across the background's three abilities. */
  backgroundIncreases: AbilityIncreases,
  /** Choices for the background's origin feat (its id is fixed by the background). */
  backgroundFeat: OriginFeatPick.omit({ featId: true }).default({}),

  abilityScoreMethod: z.enum(["standard-array", "point-buy", "rolled", "manual"]),
  baseScores: AbilityScores,

  hitDie: Die,
  /** HP rolled for levels 2..N in order. `null` (or a missing entry) takes the fixed average. */
  hpRolls: z.array(z.number().int().nullable()).default([]),

  savingThrowProficiencies: z.array(AbilityKey).default([]),
  /** Skills picked from the general pool (creation picks + hit-die perk). */
  skillProficiencies: z.array(Id).default([]),
  levelFeats: z.array(LevelFeat).default([]),

  academyGear: z.boolean().default(false),
  affinityIds: z.array(Id).default([]),
  /** The character's Competition partner (another character's id). */
  partnerId: z.string().optional(),

  /** DM-granted adjustments. */
  rpBonus: z.number().int().default(0),
  maxHpAdjustment: z.number().int().default(0),
  /** Armor, shields and other AC sources until equipment is modeled. */
  acBonus: z.number().int().default(0),
  notes: z.string().default(""),
});
export type Character = z.infer<typeof Character>;
export type CharacterInput = z.input<typeof Character>;
