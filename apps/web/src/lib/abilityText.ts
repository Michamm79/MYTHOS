// Plain-language text for abilities. Display only: the engine owns every number.
import type { Ability, AbilityComponent, AbilityDuration, AbilityRange, Ruleset } from "@mythos/rules-data";

export const actionLabel = (t: string) =>
  ({ action: "Action", "bonus-action": "Bonus action", reaction: "Reaction", free: "Free" })[t] ?? t;

export function rangeText(r: AbilityRange): string {
  if (r.kind === "self") return "Self";
  if (r.kind === "touch") return "Touch";
  if (r.kind === "reach") return `Reach ${r.feet} ft`;
  return `${r.feet} ft`;
}

export function durationText(d: AbilityDuration): string {
  switch (d.kind) {
    case "instant": return "Instant";
    case "rounds": return `${d.rounds} round${d.rounds === 1 ? "" : "s"}`;
    case "concentration": return "Concentration";
    case "end-of-battle": return "Until the battle ends";
  }
}

export function componentText(c: AbilityComponent, rules: Ruleset): string {
  const cat = rules.abilityRules.categories.find((k) => k.id === c.category)?.name ?? c.category;
  const bits: string[] = [];
  if (c.dice) bits.push(`${c.dice.count}${c.dice.die}${c.damageType ? ` ${c.damageType}` : ""}`);
  if (c.magnitude) bits.push(`±${c.magnitude}`);
  if (c.delivery === "attack") bits.push("attack roll");
  if (c.delivery === "save") bits.push(`${(c.saveAbility ?? "").toUpperCase()} save`);
  bits.push(rangeText(c.range));
  if (c.area) bits.push(`${c.area.feet} ft ${c.area.shape}`);
  if (c.speed) bits.push(c.speed.mode === "teleport" ? `teleport ${c.speed.feet} ft` : `${c.speed.mode} ${c.speed.feet} ft`);
  if (c.targets > 1) bits.push(`${c.targets} targets`);
  if (c.potency !== "minor") bits.push(`${c.potency} potency`);
  return `${cat}: ${bits.join(" · ")}`;
}

export const costText = (a: Ability) => a.actions.map((x) => `${actionLabel(x.type)} · ${x.rpCost} RP`).join("  |  ");

/** Shows an adjustment's values the way a player reads them. */
export function valueText(v: unknown): string {
  if (v === null || v === undefined) return "none";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("count" in o && "die" in o) return `${o.count}${o.die}`;
    if ("kind" in o) return o.kind === "rounds" ? `${o.rounds} rounds` : o.kind === "ranged" || o.kind === "reach" ? `${o.kind} ${o.feet} ft` : String(o.kind);
    if ("feet" in o) return `${o.feet} ft`;
    return JSON.stringify(v);
  }
  return String(v);
}
