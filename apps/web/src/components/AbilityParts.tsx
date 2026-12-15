// Showing an ability, and editing its numbers. The engine re-checks every change.
import { ACTION_TYPES, DIE_SIZES, POTENCY_TIERS, type Ability, type AbilityComponent, type AbilityDuration, type Ruleset } from "@mythos/rules-data";
import type { Adjustment, AbilityCheck } from "@mythos/engine";
import { actionLabel, componentText, costText, durationText, valueText } from "../lib/abilityText";
import { Banner, Field, IssueList, Stepper } from "./ui";

export function AbilityView({ ability, rules, check }: { ability: Ability; rules: Ruleset; check?: AbilityCheck | null }) {
  return (
    <div className="stack">
      <div className="row spread"><h2>{ability.name}</h2><span className={`badge ${ability.status}`}>{ability.status}</span></div>
      {ability.expectedResult && <p>{ability.expectedResult}</p>}
      <dl className="kv">
        <dt>Cost</dt><dd>{costText(ability)}</dd>
        <dt>Duration</dt><dd>{durationText(ability.duration)}{ability.persistent ? " · stays active" : ""}</dd>
        {ability.refreshRpCost !== undefined && <><dt>Keep it going</dt><dd>{ability.refreshRpCost} RP</dd></>}
        <dt>Uses</dt><dd>{ability.governingAbility.toUpperCase()}</dd>
      </dl>
      <ul className="list">
        {ability.components.map((c, i) => <li key={i}><strong>{componentText(c, rules)}</strong><br /><small>{c.summary}</small></li>)}
      </ul>
      {ability.upgrades.length > 0 && (
        <div>
          <h3>Optional boosts</h3>
          <ul className="list">{ability.upgrades.map((u, i) => <li key={i}>+{u.rpCost} RP: {u.summary}{u.maxTimes > 1 ? ` (up to ${u.maxTimes}×)` : ""}</li>)}</ul>
        </div>
      )}
      {ability.specialRules && <p><strong>Special:</strong> {ability.specialRules}</p>}
      {check && (
        <>
          {check.cast.notes.length > 0 && <Banner kind="info">{check.cast.notes.join(" ")}</Banner>}
          {check.usesPerFullPool !== null && <small>A full RP pool pays for about {check.usesPerFullPool} use{check.usesPerFullPool === 1 ? "" : "s"}.</small>}
        </>
      )}
      {ability.look && <p className="muted"><em>{ability.look}</em></p>}
    </div>
  );
}

export function AdjustmentList({ adjustments, title }: { adjustments: Adjustment[]; title: string }) {
  if (!adjustments.length) return null;
  return (
    <Banner kind="warn">
      <strong>{title}</strong>
      <ul className="issues">
        {adjustments.map((a, i) => <li key={i} className="warning">{valueText(a.from)} → {valueText(a.to)}: {a.reason}</li>)}
      </ul>
    </Banner>
  );
}

/** Edits the numbers of an ability. `isDm` adds the ceiling override. */
export function NumbersEditor({ ability, rules, check, isDm, onChange }: {
  ability: Ability;
  rules: Ruleset;
  check: AbilityCheck | null;
  isDm: boolean;
  onChange: (a: Ability) => void;
}) {
  const setComp = (i: number, patch: Partial<AbilityComponent>) =>
    onChange({ ...ability, components: ability.components.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setDuration = (d: AbilityDuration) => onChange({ ...ability, duration: d });

  return (
    <div className="stack">
      <Field label="Name"><input value={ability.name} onChange={(e) => onChange({ ...ability, name: e.target.value })} /></Field>

      {ability.actions.map((a, i) => (
        <div key={i} className="row spread">
          <select value={a.type} onChange={(e) => onChange({ ...ability, actions: ability.actions.map((x, j) => (j === i ? { ...x, type: e.target.value as typeof a.type } : x)) })}>
            {ACTION_TYPES.map((t) => <option key={t} value={t}>{actionLabel(t)}</option>)}
          </select>
          <span className="row">
            <Stepper label="RP cost" value={a.rpCost} min={check?.minimumCosts[i] ?? 0} max={99}
              onChange={(v) => onChange({ ...ability, actions: ability.actions.map((x, j) => (j === i ? { ...x, rpCost: v } : x)) })} />
            <small>RP</small>
          </span>
        </div>
      ))}
      {check && <small>Lowest cost the rules allow: {check.minimumCosts.map((c, i) => `${actionLabel(ability.actions[i]!.type)} ${c} RP`).join(", ")}.</small>}

      <Field label="Duration" hint={check ? `up to ${check.durationCapRounds} rounds at this stage` : undefined}>
        <div className="row">
          <select className="grow" value={ability.duration.kind}
            onChange={(e) => setDuration(e.target.value === "rounds" ? { kind: "rounds", rounds: 1 } : { kind: e.target.value as "instant" })}>
            <option value="instant">Instant</option>
            <option value="rounds">Rounds</option>
            <option value="concentration">Concentration</option>
            <option value="end-of-battle">Until the battle ends</option>
          </select>
          {ability.duration.kind === "rounds" && (
            <Stepper label="rounds" value={ability.duration.rounds} min={1} max={100} onChange={(v) => setDuration({ kind: "rounds", rounds: v })} />
          )}
        </div>
      </Field>

      {ability.components.map((c, i) => {
        const lim = check?.limits[i];
        return (
          <div key={i} className="card tight stack">
            <div className="row spread">
              <strong>Part {i + 1}</strong>
              <select value={c.category} onChange={(e) => setComp(i, { category: e.target.value })}>
                {rules.abilityRules.categories.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            </div>
            <Field label="What it does"><textarea rows={2} value={c.summary} onChange={(e) => setComp(i, { summary: e.target.value })} /></Field>
            {lim && (
              <small className="muted">
                Limits here: {lim.usesDice ? `${lim.maxDice}${lim.dieCap}, ` : ""}{lim.rangeFeet} ft range, {lim.areaFeet} ft area, {lim.speedFeet} ft speed, {lim.targets} target{lim.targets === 1 ? "" : "s"}{lim.magnitude ? `, ±${lim.magnitude}` : ""}.
              </small>
            )}
            {c.dice ? (
              <div className="row spread">
                <span>Dice</span>
                <span className="row">
                  <Stepper label="dice" value={c.dice.count} min={1} max={20} onChange={(v) => setComp(i, { dice: { ...c.dice!, count: v } })} />
                  <select value={c.dice.die} onChange={(e) => setComp(i, { dice: { ...c.dice!, die: e.target.value as typeof c.dice.die } })}>
                    {DIE_SIZES.map((d) => <option key={d}>{d}</option>)}
                  </select>
                  <button type="button" className="small ghost" onClick={() => setComp(i, { dice: undefined })}>Remove</button>
                </span>
              </div>
            ) : lim?.usesDice ? (
              <button type="button" className="small" onClick={() => setComp(i, { dice: { count: 1, die: "d6" } })}>Add dice</button>
            ) : null}
            <div className="row spread">
              <span>Range</span>
              <span className="row">
                <select value={c.range.kind} onChange={(e) => setComp(i, { range: { kind: e.target.value as typeof c.range.kind, feet: e.target.value === "ranged" ? Math.max(c.range.feet, 5) : e.target.value === "reach" ? 5 : 0 } })}>
                  <option value="self">Self</option><option value="touch">Touch</option><option value="reach">Reach</option><option value="ranged">Ranged</option>
                </select>
                {(c.range.kind === "ranged" || c.range.kind === "reach") && (
                  <input style={{ width: "5rem" }} type="number" inputMode="numeric" step={5} min={0} value={c.range.feet} aria-label="range in feet"
                    onChange={(e) => setComp(i, { range: { ...c.range, feet: Math.max(0, Number(e.target.value) || 0) } })} />
                )}
              </span>
            </div>
            <div className="row spread">
              <span>Area</span>
              <span className="row">
                <select value={c.area?.shape ?? ""} onChange={(e) => setComp(i, { area: e.target.value ? { shape: e.target.value as "radius", feet: c.area?.feet ?? 5 } : undefined })}>
                  <option value="">None</option><option value="radius">Radius</option><option value="cone">Cone</option><option value="line">Line</option><option value="cube">Cube</option>
                </select>
                {c.area && <input style={{ width: "5rem" }} type="number" inputMode="numeric" step={5} min={0} value={c.area.feet} aria-label="area in feet"
                  onChange={(e) => setComp(i, { area: { ...c.area!, feet: Math.max(0, Number(e.target.value) || 0) } })} />}
              </span>
            </div>
            <div className="row spread">
              <span>Movement</span>
              <span className="row">
                <select value={c.speed?.mode ?? ""} onChange={(e) => setComp(i, { speed: e.target.value ? { mode: e.target.value as "fly", feet: c.speed?.feet ?? 10 } : undefined })}>
                  <option value="">None</option>
                  {["walk", "fly", "swim", "climb", "burrow", "teleport"].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
                {c.speed && <input style={{ width: "5rem" }} type="number" inputMode="numeric" step={5} min={0} value={c.speed.feet} aria-label="speed in feet"
                  onChange={(e) => setComp(i, { speed: { ...c.speed!, feet: Math.max(0, Number(e.target.value) || 0) } })} />}
              </span>
            </div>
            <div className="row spread"><span>Targets</span><Stepper label="targets" value={c.targets} min={1} max={12} onChange={(v) => setComp(i, { targets: v })} /></div>
            <div className="row spread"><span>Flat bonus/penalty</span><Stepper label="magnitude" value={c.magnitude ?? 0} min={0} max={10} onChange={(v) => setComp(i, { magnitude: v || undefined })} /></div>
            <div className="row spread">
              <span>Potency</span>
              <select value={c.potency} onChange={(e) => setComp(i, { potency: e.target.value as typeof c.potency })}>
                {POTENCY_TIERS.map((p) => <option key={p}>{p}</option>)}
              </select>
            </div>
            {isDm && (
              <label className="check"><input type="checkbox" checked={c.overrideCeilings} onChange={(e) => setComp(i, { overrideCeilings: e.target.checked })} /> DM: keep these numbers even above the limits</label>
            )}
            {ability.components.length > 1 && (
              <button type="button" className="small ghost danger" onClick={() => onChange({ ...ability, components: ability.components.filter((_, j) => j !== i) })}>Remove this part</button>
            )}
          </div>
        );
      })}
      <Field label="Special rules"><textarea rows={2} value={ability.specialRules} onChange={(e) => onChange({ ...ability, specialRules: e.target.value })} /></Field>
      {check && <IssueList issues={check.issues} />}
    </div>
  );
}
