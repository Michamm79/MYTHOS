// Ability checking: the AI proposes, this module validates and clamps.
//
// The ability is stored at full strength, capped by the power's mastery ceilings and the
// category profile of each component. Gear is applied separately as a cast-time view, so
// the stored numbers never change when a character picks up or drops Academy gear.
import type {
  Ability,
  AbilityComponent,
  AbilityDuration,
  AbilityRange,
  AbilityRules,
  ActionType,
  CategoryProfile,
  Character,
  Die,
  Power,
  Ruleset,
} from "@mythos/rules-data";
import { IssueList, type Issue } from "./issues.js";
import { dieStep, rulesIndex, shiftDie } from "./lookup.js";
import { powerCeiling, roundFeet, roundRounds, stageIndex, stageName } from "./power.js";
import { maxResonance } from "./stats.js";

/** Used for components whose category has no profile yet: the general stage limits, unchanged. */
const GENERAL_PROFILE: CategoryProfile = {
  id: "general",
  name: "General",
  description: "Fallback limits for effect types without their own profile.",
  anchor: "",
  usesDice: true,
  diceCountDelta: 0,
  dieStepDelta: 0,
  rangedDieStepDelta: 0,
  rangeMultiplier: 1,
  targetMode: "general",
  gearMode: "scope",
  rpCostModifier: 0,
  alwaysDmReview: false,
};

export interface Adjustment {
  path: string;
  from: unknown;
  to: unknown;
  reason: string;
}

/** The limits one component was checked against. */
export interface ComponentLimits {
  category: string;
  usesDice: boolean;
  dieCap: Die;
  maxDice: number;
  rangeFeet: number;
  areaFeet: number;
  speedFeet: number;
  targets: number;
  magnitude: number;
}

/** How the ability behaves when cast, given the character's gear. */
export interface CastProfile {
  academyGear: boolean;
  /** Bonus to the ability's attack roll or save DC from gear. */
  rollBonus: number;
  /** Extra RP to cast at full strength without gear, or null when nothing is reduced. */
  pushThroughRp: number | null;
  components: { range: AbilityRange; areaFeet?: number; speedFeet?: number; targets: number }[];
  duration: AbilityDuration;
  notes: string[];
}

export interface AbilityCheck {
  /** The ability after clamping and cost corrections. */
  ability: Ability;
  adjustments: Adjustment[];
  issues: Issue[];
  stage: string;
  ceilingSource: string;
  limits: ComponentLimits[];
  durationCapRounds: number;
  /** Minimum RP for each entry in ability.actions. */
  minimumCosts: number[];
  cast: CastProfile;
  /** Casts of the cheapest action a full RP pool pays for (null if it's free). */
  usesPerFullPool: number | null;
}

export interface AbilityContext {
  character: Character;
  power: Power;
  rules: Ruleset;
  /** The character's other abilities, for concurrency checks. */
  library?: Ability[];
}

const fmtDice = (d?: { count: number; die: Die }) => (d ? `${d.count}${d.die}` : "none");

export function categoryProfile(id: string, rules: Ruleset): CategoryProfile | undefined {
  return rulesIndex(rules).categories.get(id);
}

export function componentLimits(
  comp: AbilityComponent,
  cat: CategoryProfile,
  ability: Pick<Ability, "persistent">,
  ctx: AbilityContext,
): ComponentLimits {
  const { ceiling } = powerCeiling(ctx.power, ctx.rules);
  const ar = ctx.rules.abilityRules;
  const stage = ctx.power.masteryStage;
  const dieShift = cat.dieStepDelta + (comp.range.kind === "ranged" ? cat.rangedDieStepDelta : 0);
  let maxDice = Math.max(1, ceiling.maxDice + cat.diceCountDelta);
  if (cat.maxDice !== undefined) maxDice = Math.min(maxDice, cat.maxDice);
  // Persistent abilities (e.g. a summoned weapon) are used over and over for free: one die.
  if (ability.persistent) maxDice = 1;

  let targets = ceiling.targets;
  if (cat.targetMode !== "general") {
    const row = ar.gear.targetTables[cat.targetMode][stage];
    if (row) targets = ctx.character.academyGear ? row.gear : row.noGear;
  }
  return {
    category: cat.id,
    usesDice: cat.usesDice,
    dieCap: shiftDie(ceiling.dieCap, dieShift),
    maxDice,
    rangeFeet: cat.rangeCapByStage?.[stage] ?? roundFeet(ceiling.rangeFeet * cat.rangeMultiplier, ar.feetStep),
    areaFeet: ceiling.areaFeet,
    speedFeet: ceiling.speedFeet,
    targets: Math.min(targets, ar.gear.maxGroupSize),
    magnitude: ceiling.magnitude,
  };
}

/** Minimum RP for one way of using the ability. */
export function minimumCost(ability: Ability, action: ActionType, rules: Ruleset): number {
  const c = rules.abilityRules.costs;
  let cost = c.base + (c.actionSurcharge[action] ?? 0);
  if (ability.persistent) cost += c.persistent;
  for (const comp of ability.components) {
    if (comp.dice) {
      cost += (comp.dice.count - 1) * c.perExtraDie;
      cost += Math.max(0, dieStep(comp.dice.die) - dieStep(c.dieStepBaseline)) * c.perDieStep;
    }
    cost += c.potencySurcharge[comp.potency] ?? 0;
  }
  const modifiers = ability.components.map((comp) => categoryProfile(comp.category, rules)?.rpCostModifier ?? 0);
  // The strongest discount and the strongest surcharge each apply once, however many components share them.
  cost += Math.min(0, ...modifiers) + Math.max(0, ...modifiers);
  return Math.max(c.minimum, cost);
}

export function checkAbility(input: Ability, ctx: AbilityContext): AbilityCheck {
  const { rules, power, character } = ctx;
  const ar: AbilityRules = rules.abilityRules;
  const issues = new IssueList();
  const adjustments: Adjustment[] = [];
  const ability: Ability = structuredClone(input);
  const stage = power.masteryStage;
  const sName = stageName(stage, rules);
  const { ceiling, source } = powerCeiling(power, rules);
  const adjust = (path: string, from: unknown, to: unknown, reason: string) => adjustments.push({ path, from, to, reason });

  if (ability.powerId !== power.id)
    issues.error("ability.power", "powerId", `This ability belongs to power "${ability.powerId}", not "${power.id}".`);

  // --- Components --------------------------------------------------------------------------
  const profiles: CategoryProfile[] = [];
  const limits: ComponentLimits[] = ability.components.map((comp, i) => {
    const path = `components[${i}]`;
    let cat = categoryProfile(comp.category, rules);
    if (!cat) {
      issues.warn("category.unprofiled", `${path}.category`,
        `"${comp.category}" has no profile yet, so the general ${sName} limits apply. The DM can add a profile.`);
      cat = { ...GENERAL_PROFILE, id: comp.category, name: comp.category };
    }
    profiles.push(cat);
    if (cat.minStage && stageIndex(stage, rules) < stageIndex(cat.minStage, rules))
      issues.error("category.locked", `${path}.category`, `${cat.name} effects unlock at ${stageName(cat.minStage, rules)}.`);
    if (cat.alwaysDmReview) issues.warn("dm.review", `${path}.category`, `${cat.name} effects are always reviewed by the DM.`);

    const access = ceiling.potency[comp.potency] ?? "locked";
    if (access === "locked") issues.error("potency.locked", `${path}.potency`, `${cap(comp.potency)} effects aren't available at ${sName}.`);
    else if (access === "dm-approval")
      issues.warn("potency.dmApproval", `${path}.potency`, `${cap(comp.potency)} effects at ${sName} need DM approval.`);

    const lim = componentLimits(comp, cat, ability, ctx);
    if (comp.overrideCeilings) {
      issues.warn("dm.override", path, "The DM kept this component's numbers even where they exceed the ceilings.");
      return lim;
    }

    if (comp.dice) {
      if (!lim.usesDice) {
        adjust(`${path}.dice`, fmtDice(comp.dice), "none", `${cat.name} effects don't roll dice.`);
        delete comp.dice;
      } else {
        if (dieStep(comp.dice.die) > dieStep(lim.dieCap)) {
          adjust(`${path}.dice.die`, comp.dice.die, lim.dieCap, `${sName} ${cat.name.toLowerCase()} is capped at ${lim.dieCap}${comp.range.kind === "ranged" && cat.rangedDieStepDelta ? " at range" : ""}.`);
          comp.dice.die = lim.dieCap;
        }
        if (comp.dice.count > lim.maxDice) {
          const why = ability.persistent ? "Persistent abilities roll a single die (basic attacks with them are free)." : `${sName} ${cat.name.toLowerCase()} rolls at most ${lim.maxDice} dice.`;
          adjust(`${path}.dice.count`, comp.dice.count, lim.maxDice, why);
          comp.dice.count = lim.maxDice;
        }
      }
    }
    if ((comp.range.kind === "ranged" || comp.range.kind === "reach") && comp.range.feet > lim.rangeFeet) {
      adjust(`${path}.range.feet`, comp.range.feet, lim.rangeFeet, `${sName} ${cat.name.toLowerCase()} reaches at most ${lim.rangeFeet} ft.`);
      comp.range.feet = lim.rangeFeet;
    }
    if (comp.area && comp.area.feet > lim.areaFeet) {
      adjust(`${path}.area.feet`, comp.area.feet, lim.areaFeet, `${sName} areas are at most ${lim.areaFeet} ft.`);
      comp.area.feet = lim.areaFeet;
    }
    if (comp.speed && comp.speed.feet > lim.speedFeet) {
      const what = comp.speed.mode === "teleport" ? "teleports reach" : `${comp.speed.mode} speeds are`;
      adjust(`${path}.speed.feet`, comp.speed.feet, lim.speedFeet, `${sName} ${what} at most ${lim.speedFeet} ft.`);
      comp.speed.feet = lim.speedFeet;
    }
    if (comp.targets > lim.targets) {
      const why =
        cat.targetMode === "general"
          ? `${sName} effects reach at most ${lim.targets} targets.`
          : `${cap(cat.targetMode)}s at ${sName} reach ${lim.targets} ${character.academyGear ? "with" : "without"} Academy gear.`;
      adjust(`${path}.targets`, comp.targets, lim.targets, why);
      comp.targets = lim.targets;
    }
    if (comp.magnitude !== undefined && comp.magnitude > lim.magnitude) {
      adjust(`${path}.magnitude`, comp.magnitude, lim.magnitude, `${sName} bonuses and penalties are at most ${lim.magnitude}.`);
      comp.magnitude = lim.magnitude;
    }
    if (comp.delivery === "save" && !comp.saveAbility)
      issues.warn("component.saveAbility", `${path}.saveAbility`, "Save-based effect doesn't say which saving throw.");
    return lim;
  });
  const allOverridden = ability.components.every((c) => c.overrideCeilings);

  // --- Duration ------------------------------------------------------------------------------
  const durationCap = ceiling.durationRounds;
  if (ability.duration.kind === "rounds" && ability.duration.rounds > durationCap && !allOverridden) {
    adjust("duration.rounds", ability.duration.rounds, durationCap, `${sName} effects last at most ${durationCap} rounds (concentration and until-end-of-battle are not capped).`);
    ability.duration = { kind: "rounds", rounds: durationCap };
  }
  if (ability.refreshRpCost !== undefined && ability.duration.kind !== "rounds")
    issues.warn("refresh.noDuration", "refreshRpCost", "Only abilities that last a set number of rounds can be refreshed.");
  if (ability.refreshRpCost !== undefined && ability.refreshRpCost < ar.costs.minimum) {
    adjust("refreshRpCost", ability.refreshRpCost, ar.costs.minimum, `Refreshing costs at least ${ar.costs.minimum} RP.`);
    ability.refreshRpCost = ar.costs.minimum;
  }

  // --- Costs -----------------------------------------------------------------------------------
  const minimumCosts = ability.actions.map((a, i) => {
    const min = minimumCost(ability, a.type, rules);
    if (a.rpCost < min) {
      adjust(`actions[${i}].rpCost`, a.rpCost, min, `As ${a.type === "action" ? "an" : "a"} ${a.type.replace("-", " ")}, this ability costs at least ${min} RP for its dice, potency${ability.persistent ? ", persistence" : ""} and action type.`);
      a.rpCost = min;
    }
    return min;
  });
  const types = ability.actions.map((a) => a.type);
  if (new Set(types).size !== types.length) issues.error("actions.duplicate", "actions", "Each action type can be listed once.");

  // --- Upgrades ----------------------------------------------------------------------------------
  ability.upgrades = ability.upgrades.filter((u, i) => {
    const path = `upgrades[${i}]`;
    if (u.rpCost < ar.costs.upgradeMinimum) {
      adjust(`${path}.rpCost`, u.rpCost, ar.costs.upgradeMinimum, `Upgrades cost at least ${ar.costs.upgradeMinimum} RP.`);
      u.rpCost = ar.costs.upgradeMinimum;
    }
    const comp = ability.components[u.componentIndex];
    const lim = limits[u.componentIndex];
    if (!comp || !lim) {
      issues.error("upgrade.component", path, `Upgrade "${u.summary}" points at a component that doesn't exist.`);
      return true;
    }
    if (comp.overrideCeilings || u.kind === "other") return true;
    const headroom = upgradeHeadroom(u.kind, comp, lim, ability.duration, durationCap);
    if (headroom === null) {
      issues.error("upgrade.inapplicable", path, `"${u.summary}" can't apply: the component has no ${u.kind.replace("-", " ")} to raise.`);
      return true;
    }
    const allowed = Math.floor(headroom / u.amount);
    if (allowed <= 0) {
      adjust(path, u.summary, "removed", `"${u.summary}" would go past the ${sName} ceiling, so it was removed.`);
      return false;
    }
    if (allowed < u.maxTimes) {
      adjust(`${path}.maxTimes`, u.maxTimes, allowed, `"${u.summary}" can be bought ${allowed} time(s) before reaching the ${sName} ceiling.`);
      u.maxTimes = allowed;
    }
    return true;
  });

  // --- Concurrency -------------------------------------------------------------------------------
  if (ability.exclusiveWith.includes(ability.id)) issues.error("exclusive.self", "exclusiveWith", "An ability can't exclude itself.");
  if (ctx.library) {
    const known = new Set(ctx.library.map((a) => a.id));
    for (const id of ability.exclusiveWith)
      if (id !== ability.id && !known.has(id))
        issues.warn("exclusive.unknown", "exclusiveWith", `"${id}" isn't in ${character.name}'s ability library.`);
  }

  // --- Gear allowances -------------------------------------------------------------------------------
  if (character.academyGear) {
    const allowed = ar.gear.withGear.allowedCategories;
    if (allowed)
      ability.components.forEach((c, i) => {
        if (!allowed.includes(c.category))
          issues.warn("gear.category", `components[${i}].category`, `Academy gear doesn't support ${profiles[i]!.name.toLowerCase()} effects.`);
      });
    const limit = ar.gear.withGear.maxExtraRpPerCast;
    const extra = ability.upgrades.reduce((t, u) => t + u.rpCost * u.maxTimes, 0);
    if (limit !== null && extra > limit)
      issues.warn("gear.extraRp", "upgrades", `Academy gear channels at most ${limit} extra RP per cast; all upgrades together cost ${extra}.`);
  }

  if (ability.governingAbility === undefined)
    issues.error("ability.governing", "governingAbility", "Choose the ability score that governs this ability.");

  const cast = castProfile(ability, profiles, ctx);
  const cheapest = Math.min(...ability.actions.map((a) => a.rpCost));
  const maxRp = maxResonance(character, rules).max;

  return {
    ability,
    adjustments,
    issues: issues.items,
    stage,
    ceilingSource: source,
    limits,
    durationCapRounds: durationCap,
    minimumCosts,
    cast,
    usesPerFullPool: cheapest > 0 ? Math.floor(maxRp / cheapest) : null,
  };
}

/** Room left under the ceiling for an upgrade, in the upgrade's units; null if it can't apply. */
function upgradeHeadroom(
  kind: Exclude<Ability["upgrades"][number]["kind"], "other">,
  comp: AbilityComponent,
  lim: ComponentLimits,
  duration: AbilityDuration,
  durationCap: number,
): number | null {
  switch (kind) {
    case "die-step":
      return comp.dice ? dieStep(lim.dieCap) - dieStep(comp.dice.die) : null;
    case "extra-die":
      return comp.dice ? lim.maxDice - comp.dice.count : null;
    case "range":
      return comp.range.kind === "ranged" || comp.range.kind === "reach" ? lim.rangeFeet - comp.range.feet : null;
    case "area":
      return comp.area ? lim.areaFeet - comp.area.feet : null;
    case "speed":
      return comp.speed ? lim.speedFeet - comp.speed.feet : null;
    case "duration":
      return duration.kind === "rounds" ? durationCap - duration.rounds : null;
    case "targets":
      return lim.targets - comp.targets;
    case "magnitude":
      return comp.magnitude !== undefined ? lim.magnitude - comp.magnitude : null;
  }
}

/** Gear at cast time: without gear, "scope" categories shrink (die size untouched); with gear, rolls get a bonus. */
export function castProfile(ability: Ability, profiles: CategoryProfile[], ctx: AbilityContext): CastProfile {
  const ar = ctx.rules.abilityRules;
  const stage = ctx.power.masteryStage;
  const gear = ctx.character.academyGear;
  const notes: string[] = [];

  if (gear) {
    const rollBonus = ar.gear.withGear.rollBonusByStage[stage] ?? 0;
    if (rollBonus) notes.push(`Academy gear: +${rollBonus} to this ability's attack roll or save DC.`);
    return {
      academyGear: true,
      rollBonus,
      pushThroughRp: null,
      components: ability.components.map((c) => ({ range: c.range, ...(c.area ? { areaFeet: c.area.feet } : {}), ...(c.speed ? { speedFeet: c.speed.feet } : {}), targets: c.targets })),
      duration: ability.duration,
      notes,
    };
  }

  const ng = ar.gear.noGear;
  const mult = ng.scopeMultiplierByStage[stage] ?? 1;
  const guaranteed = mult < 1 && ng.minimumCut.stages.includes(stage);
  // Multiply and round to playable units; where rounding would erase the cut, apply the guaranteed minimum.
  const shrinkFeet = (full: number) => {
    let r = roundFeet(full * mult, ar.feetStep);
    if (guaranteed && full >= ng.minimumCut.feetThreshold && full - r < ng.minimumCut.feet)
      r = Math.max(ar.feetStep, full - ng.minimumCut.feet);
    return r;
  };
  const shrinkRounds = (full: number) => {
    let r = roundRounds(full * mult);
    if (guaranteed && full >= ng.minimumCut.roundsThreshold && full - r < ng.minimumCut.rounds)
      r = Math.max(1, full - ng.minimumCut.rounds);
    return r;
  };

  let anyScope = false;
  const components = ability.components.map((c, i) => {
    const scoped = mult < 1 && profiles[i]?.gearMode === "scope" && !c.overrideCeilings;
    if (!scoped) return { range: c.range, ...(c.area ? { areaFeet: c.area.feet } : {}), ...(c.speed ? { speedFeet: c.speed.feet } : {}), targets: c.targets };
    anyScope = true;
    const range = ng.shrinkRangeKinds.includes(c.range.kind) && c.range.feet > 0 ? { ...c.range, feet: shrinkFeet(c.range.feet) } : c.range;
    if (range.feet !== c.range.feet) notes.push(`Without gear: range ${c.range.feet} → ${range.feet} ft.`);
    const areaFeet = c.area ? shrinkFeet(c.area.feet) : undefined;
    if (c.area && areaFeet !== c.area.feet) notes.push(`Without gear: area ${c.area.feet} → ${areaFeet} ft.`);
    const speedFeet = c.speed ? shrinkFeet(c.speed.feet) : undefined;
    if (c.speed && speedFeet !== c.speed.feet) notes.push(`Without gear: ${c.speed.mode} ${c.speed.feet} → ${speedFeet} ft.`);
    return { range, ...(areaFeet !== undefined ? { areaFeet } : {}), ...(speedFeet !== undefined ? { speedFeet } : {}), targets: c.targets };
  });

  let duration = ability.duration;
  if (anyScope && duration.kind === "rounds" && !ng.exemptDurations.includes("rounds")) {
    const rounds = shrinkRounds(duration.rounds);
    if (rounds !== duration.rounds) notes.push(`Without gear: duration ${duration.rounds} → ${rounds} rounds.`);
    duration = { kind: "rounds", rounds };
  }
  const reduced = notes.length > 0;
  if (reduced) notes.push(`Spend +${ar.gear.noGear.pushThroughRp} RP to cast at full strength.`);
  return {
    academyGear: false,
    rollBonus: 0,
    pushThroughRp: reduced ? ar.gear.noGear.pushThroughRp : null,
    components,
    duration,
    notes,
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
