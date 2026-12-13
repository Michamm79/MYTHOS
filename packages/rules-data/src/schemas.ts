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
    /** RP perk growth: +1 more RP every `rpEveryLevels` levels after 1st (0 = no growth). */
    rpEveryLevels: z.number().int().min(0).default(0),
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
  /** Players may propose affinities; they stay "pending" until the DM approves them. */
  status: z.enum(["approved", "pending"]).default("approved"),
  /** Who proposed it (player or character id), for DM review. */
  proposedBy: z.string().optional(),
});
export type AffinityDef = z.infer<typeof AffinityDef>;

export const MasteryStageDef = z.object({ id: Id, name: z.string(), order: z.number().int().min(0) });
export type MasteryStageDef = z.infer<typeof MasteryStageDef>;

const twentyLevels = <T extends z.ZodTypeAny>(t: T) => z.array(t).length(20);


// ---------------------------------------------------------------------------
// Ability rules: mastery ceilings, category profiles, costs, Academy gear
// ---------------------------------------------------------------------------

export const POTENCY_TIERS = ["minor", "moderate", "major", "abstract"] as const;
export const Potency = z.enum(POTENCY_TIERS);
export type Potency = z.infer<typeof Potency>;

export const PotencyAccess = z.enum(["allowed", "dm-approval", "locked"]);
export type PotencyAccess = z.infer<typeof PotencyAccess>;

/** The general limits for one mastery stage. Category profiles adjust these per effect type. */
export const StageCeiling = z.object({
  dieCap: Die,
  maxDice: z.number().int().min(1),
  rangeFeet: z.number().int().min(0),
  areaFeet: z.number().int().min(0),
  /** Largest movement speed (or teleport distance) an ability can grant, in feet. */
  speedFeet: z.number().int().min(0),
  durationRounds: z.number().int().min(1),
  /** Targets for effects not covered by the buff/debuff tables. */
  targets: z.number().int().min(1),
  /** Largest flat bonus or penalty (e.g. +2 AC). */
  magnitude: z.number().int().min(0),
  potency: z.record(Potency, PotencyAccess),
});
export type StageCeiling = z.infer<typeof StageCeiling>;

export const CategoryProfile = z.object({
  id: Id,
  name: z.string(),
  description: z.string(),
  /** The 5e spells this profile was balanced against. */
  anchor: z.string(),
  usesDice: z.boolean(),
  diceCountDelta: z.number().int().default(0),
  /** Hard dice-count limit for this category (e.g. a single bonus die for buffs). */
  maxDice: z.number().int().min(1).optional(),
  dieStepDelta: z.number().int().default(0),
  /** Extra die-step change when the effect reaches beyond touch (e.g. ranged healing). */
  rangedDieStepDelta: z.number().int().default(0),
  rangeMultiplier: z.number().positive().default(1),
  /** Fixed range caps by stage id (e.g. melee reach), replacing the multiplied range. */
  rangeCapByStage: z.record(z.string(), z.number().int().min(0)).optional(),
  /** Which target-count rule applies. */
  targetMode: z.enum(["general", "buff", "debuff"]).default("general"),
  /** Going without gear shrinks scope ("scope") or changes reach in targets ("targets"). */
  gearMode: z.enum(["scope", "targets"]).default("scope"),
  /** Added to the minimum RP cost (e.g. −1 for the risk of melee). */
  rpCostModifier: z.number().int().default(0),
  /** Earliest mastery stage that can use this category. */
  minStage: Id.optional(),
  /** Always flag for DM review, whatever the stage. */
  alwaysDmReview: z.boolean().default(false),
});
export type CategoryProfile = z.infer<typeof CategoryProfile>;

export const ACTION_TYPES = ["action", "bonus-action", "reaction", "free"] as const;
export const ActionType = z.enum(ACTION_TYPES);
export type ActionType = z.infer<typeof ActionType>;

export const CostRules = z.object({
  base: z.number().int().min(0),
  perExtraDie: z.number().int().min(0),
  /** Each die step above this baseline adds `perDieStep`. */
  dieStepBaseline: Die,
  perDieStep: z.number().int().min(0),
  persistent: z.number().int().min(0),
  actionSurcharge: z.record(ActionType, z.number().int()),
  potencySurcharge: z.record(Potency, z.number().int()),
  /** Minimum cost of any optional upgrade. */
  upgradeMinimum: z.number().int().min(0),
  minimum: z.number().int().min(0),
});
export type CostRules = z.infer<typeof CostRules>;

const TargetRow = z.object({ noGear: z.number().int().min(1), gear: z.number().int().min(1) });

export const GearRules = z.object({
  noGear: z.object({
    /** Range, area and duration multiplier by stage id for "scope" categories. */
    scopeMultiplierByStage: z.record(z.string(), z.number().positive().max(1)),
    /**
     * At these stages a cut that rounding would erase is replaced by a guaranteed small one:
     * sizes of at least `feetThreshold` lose at least `feet`; durations of at least `roundsThreshold` lose at least `rounds`.
     */
    minimumCut: z.object({
      stages: z.array(Id),
      feetThreshold: z.number().int().min(0),
      feet: z.number().int().min(0),
      roundsThreshold: z.number().int().min(1),
      rounds: z.number().int().min(0),
    }),
    /** Range kinds that shrink without gear; reach and touch (your own arm or weapon) do not by default. */
    shrinkRangeKinds: z.array(z.enum(["self", "touch", "reach", "ranged"])),
    /** Durations that are never shortened. */
    exemptDurations: z.array(z.enum(["instant", "rounds", "concentration", "end-of-battle"])),
    /** Extra RP to cast at full strength. */
    pushThroughRp: z.number().int().min(0),
  }),
  withGear: z.object({
    /** Bonus to the ability's attack roll or save DC by stage id; levels off as mastery grows. */
    rollBonusByStage: z.record(z.string(), z.number().int()),
    /** Fixed allowances: categories gear supports (null = all) and extra RP per cast (null = no limit). */
    allowedCategories: z.array(Id).nullable(),
    maxExtraRpPerCast: z.number().int().min(0).nullable(),
  }),
  /** Buff and debuff reach by stage id, with and without gear. */
  targetTables: z.object({
    buff: z.record(z.string(), TargetRow),
    debuff: z.record(z.string(), TargetRow),
  }),
  /** Hard cap on group-wide effects (three Competition teams of two). */
  maxGroupSize: z.number().int().min(1),
});
export type GearRules = z.infer<typeof GearRules>;

export const AbilityRules = z.object({
  stageCeilings: z.record(z.string(), StageCeiling),
  categories: z.array(CategoryProfile),
  costs: CostRules,
  gear: GearRules,
  /** Ranges and areas round to multiples of this many feet. */
  feetStep: z.number().int().min(1),
});
export type AbilityRules = z.infer<typeof AbilityRules>;

/** e.g. 2d4 + 2 */
export const DiceExpr = z.object({
  count: z.number().int().min(0),
  die: Die,
  bonus: z.number().int().default(0),
});
export type DiceExpr = z.infer<typeof DiceExpr>;

export const ItemDef = z.object({
  id: Id,
  name: z.string(),
  source: ContentSource,
  kind: z.enum(["elixir", "potion"]),
  description: z.string().default(""),
  restoresHp: DiceExpr.optional(),
  restoresRp: z
    .object({
      dice: DiceExpr.optional(),
      /** Fraction of max RP, rounded up. */
      fractionOfMax: z.number().min(0).max(1).optional(),
    })
    .optional(),
});
export type ItemDef = z.infer<typeof ItemDef>;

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
  abilityRules: AbilityRules,
  items: z.array(ItemDef).default([]),
  rest: z.object({
    /** Hit dice regained on a long rest: "all" (SRD 5.2) or "half". */
    longRestHitDice: z.enum(["all", "half"]),
    /** Minimum HP regained per hit die spent. */
    hitDieMinimumHeal: z.number().int().min(0),
  }),
});
export type Ruleset = z.infer<typeof Ruleset>;


// ---------------------------------------------------------------------------
// Powers and abilities
// ---------------------------------------------------------------------------

/** How an evolution sets the ceilings of the stage it unlocks, relative to an earlier stage. */
export const EvolutionCeilings = z.object({
  /** Stage whose ceilings the boosts start from (e.g. "adept"). */
  from: Id,
  dieSteps: z.number().int().min(0),
  rangeMultiplier: z.number().positive().default(1),
  areaMultiplier: z.number().positive().default(1),
  /** New duration = the larger (or smaller) of from + addRounds and from × multiplier. */
  duration: z
    .object({
      addRounds: z.number().int().min(0).default(0),
      multiplier: z.number().positive().default(1),
      pick: z.enum(["larger", "smaller"]).default("larger"),
    })
    .default({}),
});
export type EvolutionCeilings = z.infer<typeof EvolutionCeilings>;

/**
 * HP surge when an evolution happens. Any max HP lost so far is negated: the new max is the
 * character's full max HP for their level (or a reroll of it, at the player's option) × multiplier,
 * and they heal to that new max. The new max becomes the baseline that later levels add to.
 * Evolving at the edge (a last stand) first adds `lastStandExtraLevels` more levels of HP.
 */
export const HpSurge = z.object({
  multiplier: z.number().positive().default(1.5),
  allowReroll: z.boolean().default(true),
  lastStandExtraLevels: z.number().int().min(0).default(1),
});
export type HpSurge = z.infer<typeof HpSurge>;

export const EvolutionStep = z.object({
  name: z.string(),
  hpSurge: HpSurge.optional(),
  /** The mastery stage this evolution unlocks; the power cannot reach it without the evolution. */
  gatesStage: Id,
  /** Custom ceilings for the unlocked stage. Omit to use the general stage table. */
  ceilings: EvolutionCeilings.optional(),
  description: z.string().default(""),
});
export type EvolutionStep = z.infer<typeof EvolutionStep>;

/** One recorded evolution, kept as campaign history. */
export const EvolutionRecord = z.object({
  evolution: z.string(),
  fromStage: Id,
  toStage: Id,
  /** Optional story note: the moment that triggered it. */
  note: z.string().default(""),
  /** When it happened, as the DM writes it (in-game or real date). */
  when: z.string().default(""),
});
export type EvolutionRecord = z.infer<typeof EvolutionRecord>;

export const NarrativeCue = z.object({
  /** Mastery stage id, or "any". */
  stage: z.string(),
  label: z.string(),
  text: z.string(),
});

/** A rule module attached to a power; `config` is checked by the module itself. */
export const TraitAttachment = z.object({
  type: Id,
  config: z.record(z.string(), z.unknown()).default({}),
});
export type TraitAttachment = z.infer<typeof TraitAttachment>;

/** A character's magical source. Most powers have no modules; special ones carry an evolution track, traits, cues. */
export const Power = z.object({
  id: Id,
  name: z.string().min(1),
  affinityId: Id,
  description: z.string().default(""),
  masteryStage: Id,
  evolutionTrack: z.array(EvolutionStep).default([]),
  /** How many evolutions the DM has recorded. */
  evolutionsApplied: z.number().int().min(0).default(0),
  evolutionLog: z.array(EvolutionRecord).default([]),
  narrativeCues: z.array(NarrativeCue).default([]),
  /** Optional rule modules (e.g. "life-force-drain"), each with its own settings. */
  traits: z.array(TraitAttachment).default([]),
});
export type Power = z.infer<typeof Power>;
export type PowerInput = z.input<typeof Power>;

export const AbilityRange = z.object({
  kind: z.enum(["self", "touch", "reach", "ranged"]),
  feet: z.number().int().min(0).default(0),
});
export type AbilityRange = z.infer<typeof AbilityRange>;

export const AbilityDuration = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("instant") }),
  z.object({ kind: z.literal("rounds"), rounds: z.number().int().min(1) }),
  z.object({ kind: z.literal("concentration") }),
  z.object({ kind: z.literal("end-of-battle") }),
]);
export type AbilityDuration = z.infer<typeof AbilityDuration>;

/** One effect within an ability (an ability may combine several, e.g. damage plus a debuff). */
export const AbilityComponent = z.object({
  category: Id,
  summary: z.string(),
  dice: z.object({ count: z.number().int().min(1), die: Die }).optional(),
  damageType: z.string().optional(),
  delivery: z.enum(["attack", "save", "automatic"]).default("automatic"),
  saveAbility: AbilityKey.optional(),
  range: AbilityRange,
  area: z.object({ shape: z.enum(["radius", "cone", "line", "cube"]), feet: z.number().int().min(0) }).optional(),
  /** Movement the effect grants: a speed, or the distance of a teleport. */
  speed: z.object({ mode: z.enum(["walk", "fly", "swim", "climb", "burrow", "teleport"]), feet: z.number().int().min(0) }).optional(),
  targets: z.number().int().min(1).default(1),
  /** Flat bonus/penalty size, e.g. 2 for "+2 AC". */
  magnitude: z.number().int().min(0).optional(),
  potency: Potency.default("minor"),
  /** Set by the DM to keep this component's numbers even if they exceed the ceilings. */
  overrideCeilings: z.boolean().default(false),
});
export type AbilityComponent = z.infer<typeof AbilityComponent>;

export const AbilityUpgrade = z.object({
  summary: z.string(),
  rpCost: z.number().int().min(0),
  kind: z.enum(["die-step", "extra-die", "range", "area", "speed", "duration", "targets", "magnitude", "other"]),
  /** Per purchase: die steps, dice, feet, rounds, targets or magnitude points. */
  amount: z.number().int().min(1).default(1),
  componentIndex: z.number().int().min(0).default(0),
  maxTimes: z.number().int().min(1).default(1),
});
export type AbilityUpgrade = z.infer<typeof AbilityUpgrade>;

export const Ability = z.object({
  id: Id,
  name: z.string().min(1),
  /** The player's own words. */
  description: z.string().default(""),
  look: z.string().default(""),
  expectedResult: z.string().default(""),
  powerId: Id,
  governingAbility: AbilityKey,
  components: z.array(AbilityComponent).min(1),
  /** Ways to use it; some abilities allow several, each with its own cost. */
  actions: z.array(z.object({ type: ActionType, rpCost: z.number().int().min(0) })).min(1),
  duration: AbilityDuration,
  refreshRpCost: z.number().int().min(0).optional(),
  /** Stays active after casting; basic attacks with it are free. */
  persistent: z.boolean().default(false),
  /** Extra rule text, e.g. what happens when RP runs out. */
  specialRules: z.string().default(""),
  upgrades: z.array(AbilityUpgrade).default([]),
  /** Abilities that cannot be active at the same time as this one. */
  exclusiveWith: z.array(Id).default([]),
  /** The AI's short reasoning for its numbers. */
  reasoning: z.string().default(""),
  status: z.enum(["draft", "pending", "approved", "rejected"]).default("draft"),
  /** Set when the power evolves: the player may re-describe the ability within the new ceilings. */
  pendingGrowth: z.boolean().default(false),
});
export type Ability = z.infer<typeof Ability>;
export type AbilityInput = z.input<typeof Ability>;

/** Story-driven physical change (e.g. from Geld exposure), added at any time. */
export const Mutation = z.object({
  id: Id,
  name: z.string().min(1),
  origin: z.enum(["geld", "other"]).default("geld"),
  description: z.string().default(""),
  /** Story note on how and when it happened. */
  acquired: z.string().default(""),
  traits: z.array(Trait).default([]),
});
export type Mutation = z.infer<typeof Mutation>;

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

  powers: z.array(Power).default([]),
  abilities: z.array(Ability).default([]),
  mutations: z.array(Mutation).default([]),
});
export type Character = z.infer<typeof Character>;
export type CharacterInput = z.input<typeof Character>;

// ---------------------------------------------------------------------------
// Live state (the character sheet during play)
// ---------------------------------------------------------------------------

export const CharacterState = z.object({
  currentHp: z.number().int(),
  tempHp: z.number().int().min(0).default(0),
  currentRp: z.number().int().min(0),
  hitDiceSpent: z.number().int().min(0).default(0),
  /** Max HP lost since the last long rest (e.g. through a life-force drain). */
  maxHpLostSinceRest: z.number().int().min(0).default(0),
  /** Max HP that did not come back; stays until an evolution resets it. */
  permanentMaxHpLoss: z.number().int().min(0).default(0),
  /** Ability ids currently active (sustained or until-end-of-battle). */
  activeAbilities: z.array(Id).default([]),
  /** Item id → count. */
  inventory: z.record(z.string(), z.number().int().min(0)).default({}),
  /** Per-trait bookkeeping, keyed by trait type. */
  traitState: z.record(z.string(), z.record(z.string(), z.unknown())).default({}),
});
export type CharacterState = z.infer<typeof CharacterState>;
export type CharacterStateInput = z.input<typeof CharacterState>;
