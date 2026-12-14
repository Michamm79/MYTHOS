// What a player may change on their own character. The DM may change anything.
// Instead of rejecting a whole save, DM-only fields are kept as they were and each kept field is
// reported back, so the player sees exactly what needs the DM.
import type { Ability, Character, Power, Ruleset } from "@mythos/rules-data";
import { rulesIndex } from "@mythos/engine";

export type Role = "dm" | "player";

export interface Kept {
  path: string;
  reason: string;
}

const DM_ONLY_FIELDS = ["rpBonus", "maxHpAdjustment", "mutations"] as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const abilityContent = (a: Ability) => {
  const { status: _s, pendingGrowth: _g, ...rest } = a;
  return rest;
};

function guardPower(incoming: Power, old: Power | undefined, firstStage: string, kept: Kept[]): Power {
  const path = `powers[${incoming.id}]`;
  if (old) {
    // Players may rename and re-describe a power; stage, affinity and special modules are the DM's.
    const restored: Power = { ...old, name: incoming.name, description: incoming.description };
    for (const key of ["masteryStage", "affinityId", "evolutionTrack", "evolutionsApplied", "evolutionLog", "narrativeCues", "traits"] as const)
      if (!same(incoming[key], old[key])) kept.push({ path: `${path}.${key}`, reason: "Only the DM can change this." });
    return restored;
  }
  const fresh: Power = { ...incoming, masteryStage: firstStage, evolutionTrack: [], evolutionsApplied: 0, evolutionLog: [], narrativeCues: [], traits: [] };
  if (incoming.masteryStage !== firstStage) kept.push({ path: `${path}.masteryStage`, reason: "New powers start at the first mastery stage; the DM promotes them." });
  for (const key of ["evolutionTrack", "evolutionLog", "narrativeCues", "traits"] as const)
    if (incoming[key].length) kept.push({ path: `${path}.${key}`, reason: "Only the DM can add this to a power." });
  if (incoming.evolutionsApplied) kept.push({ path: `${path}.evolutionsApplied`, reason: "Only the DM records evolutions." });
  return fresh;
}

function guardAbility(incoming: Ability, old: Ability | undefined, kept: Kept[]): Ability {
  const path = `abilities[${incoming.id}]`;
  if (old && same(abilityContent(incoming), abilityContent(old))) {
    if (incoming.status !== old.status || incoming.pendingGrowth !== old.pendingGrowth)
      kept.push({ path: `${path}.status`, reason: "Only the DM approves or rejects abilities." });
    return old;
  }
  // Changed or new: it goes to the DM for review (or stays a private draft).
  const components = incoming.components.map((c, i) => {
    const before = old?.components[i];
    if (c.overrideCeilings && !(before?.overrideCeilings && same({ ...c }, before))) {
      kept.push({ path: `${path}.components[${i}].overrideCeilings`, reason: "Only the DM can let an ability go past the ceilings." });
      return { ...c, overrideCeilings: false };
    }
    return c;
  });
  const status = incoming.status === "draft" ? "draft" : "pending";
  if (incoming.status === "approved" || incoming.status === "rejected")
    kept.push({ path: `${path}.status`, reason: "Changes go to the DM for review." });
  return { ...incoming, components, status, pendingGrowth: old?.pendingGrowth ?? false };
}

/** Applies a player's save on top of the stored character (or a new one), keeping DM-only fields. */
export function applyPlayerEdit(incoming: Character, old: Character | null, rules: Ruleset): { character: Character; kept: Kept[] } {
  const kept: Kept[] = [];
  const firstStage = rulesIndex(rules).stageOrder[0]!;
  const result: Character = { ...incoming };

  for (const field of DM_ONLY_FIELDS) {
    const before = old ? old[field] : field === "mutations" ? [] : 0;
    if (!same(incoming[field], before)) kept.push({ path: field, reason: "Only the DM can change this." });
    (result as Record<string, unknown>)[field] = before;
  }

  const oldPowers = new Map(old?.powers.map((p) => [p.id, p]));
  result.powers = incoming.powers.map((p) => guardPower(p, oldPowers.get(p.id), firstStage, kept));
  for (const p of old?.powers ?? [])
    if (!incoming.powers.some((x) => x.id === p.id)) {
      result.powers.push(p);
      kept.push({ path: `powers[${p.id}]`, reason: "Only the DM can remove a power." });
    }

  const oldAbilities = new Map(old?.abilities.map((a) => [a.id, a]));
  result.abilities = incoming.abilities.map((a) => guardAbility(a, oldAbilities.get(a.id), kept));
  return { character: result, kept };
}
