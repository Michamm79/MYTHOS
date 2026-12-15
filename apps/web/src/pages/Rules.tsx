// The DM's rules editor. Rules are data: the main ability limits, costs, gear, potions and rests have
// forms here, and everything else can be changed as JSON. The server checks the whole set before saving.
import { useEffect, useState } from "react";
import { DIE_SIZES, POTENCY_TIERS, ACTION_TYPES, Ruleset, checkRulesetIntegrity, type ItemDef } from "@mythos/rules-data";
import { api } from "../api";
import { href } from "../router";
import { Banner, ErrorBanner, Field, Loading, useToast } from "../components/ui";
import { useCampaignRules } from "../lib/useRules";
import { actionLabel } from "../lib/abilityText";

function Num({ value, onChange, step = 1, label, min = 0 }: { value: number; onChange: (n: number) => void; step?: number; label: string; min?: number }) {
  return (
    <input type="number" inputMode="decimal" aria-label={label} step={step} min={min} style={{ width: "5.5rem" }} value={value}
      onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))} />
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="row spread" style={{ padding: "0.25rem 0" }}><span>{label}</span>{children}</div>;
}

export function RulesPage({ campaignId }: { campaignId: string }) {
  const { data, error, setData } = useCampaignRules(campaignId);
  const [r, setR] = useState<Ruleset | null>(null);
  const [json, setJson] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (data) setR(structuredClone(data.ruleset)); }, [data]);

  if (!data || !r) return error ? <ErrorBanner error={error} /> : <Loading />;
  const stages = r.masteryStages;
  const ar = r.abilityRules;
  const dirty = JSON.stringify(r) !== JSON.stringify(data.ruleset);
  const up = (f: (d: Ruleset) => void) => { const d = structuredClone(r); f(d); setR(d); };

  const validate = (candidate: unknown): Ruleset | null => {
    const parsed = Ruleset.safeParse(candidate);
    if (!parsed.success) {
      setProblems(parsed.error.issues.slice(0, 12).map((i) => `${i.path.join(".")}: ${i.message}`));
      return null;
    }
    const broken = checkRulesetIntegrity(parsed.data);
    setProblems(broken);
    return broken.length ? null : parsed.data;
  };

  const save = async (candidate: unknown = r) => {
    const ok = validate(candidate);
    if (!ok) { toast.show("error", "The rules have problems. See the list above Save."); return; }
    setBusy(true);
    try {
      const res = await api.put<{ ruleset: Ruleset; custom: boolean }>(`/api/campaigns/${campaignId}/rules`, { ruleset: ok });
      setData(res);
      toast.show("good", "Rules saved. Every character in the campaign now uses them.");
    } catch (e) {
      toast.show("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!confirm("Go back to the built-in rules? Your edited copy will be removed.")) return;
    setBusy(true);
    try {
      setData(await api.del<{ ruleset: Ruleset; custom: boolean }>(`/api/campaigns/${campaignId}/rules`));
      toast.show("good", "Back to the built-in rules.");
    } catch (e) {
      toast.show("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }));
    a.download = "mythos-rules.json";
    a.click();
  };

  const setItem = (i: number, patch: Partial<ItemDef>) => up((d) => { d.items[i] = { ...d.items[i]!, ...patch }; });

  return (
    <div className="stack">
      <div>
        <a href={href({ page: "campaign", id: campaignId })}>‹ Campaign</a>
        <h1>Rules</h1>
        <div className="muted">{data.custom ? "This campaign uses an edited copy of the rules." : "This campaign uses the built-in rules."}</div>
      </div>
      <Banner kind="info">These limit how strong an ability can be, never what kind of thing it can be. Changes apply to every character in the campaign.</Banner>

      <details className="card">
        <summary>Ability limits by stage</summary>
        <div className="stack">
          {stages.map((st) => {
            const c = ar.stageCeilings[st.id];
            if (!c) return null;
            const set = (patch: Partial<typeof c>) => up((d) => { d.abilityRules.stageCeilings[st.id] = { ...c, ...patch }; });
            return (
              <div key={st.id} className="card tight">
                <h3>{st.name}</h3>
                <Row label="Largest die">
                  <select value={c.dieCap} onChange={(e) => set({ dieCap: e.target.value as typeof c.dieCap })}>{DIE_SIZES.map((d) => <option key={d}>{d}</option>)}</select>
                </Row>
                <Row label="Most dice"><Num label="most dice" value={c.maxDice} min={1} onChange={(v) => set({ maxDice: v })} /></Row>
                <Row label="Range (ft)"><Num label="range" step={5} value={c.rangeFeet} onChange={(v) => set({ rangeFeet: v })} /></Row>
                <Row label="Area (ft)"><Num label="area" step={5} value={c.areaFeet} onChange={(v) => set({ areaFeet: v })} /></Row>
                <Row label="Speed / teleport (ft)"><Num label="speed" step={5} value={c.speedFeet} onChange={(v) => set({ speedFeet: v })} /></Row>
                <Row label="Duration (rounds)"><Num label="duration" min={1} value={c.durationRounds} onChange={(v) => set({ durationRounds: v })} /></Row>
                <Row label="Targets"><Num label="targets" min={1} value={c.targets} onChange={(v) => set({ targets: v })} /></Row>
                <Row label="Flat bonus/penalty"><Num label="magnitude" value={c.magnitude} onChange={(v) => set({ magnitude: v })} /></Row>
                {POTENCY_TIERS.map((p) => (
                  <Row key={p} label={`${p[0]!.toUpperCase()}${p.slice(1)} potency`}>
                    <select value={c.potency[p] ?? "locked"} onChange={(e) => set({ potency: { ...c.potency, [p]: e.target.value as "allowed" } })}>
                      <option value="allowed">allowed</option><option value="dm-approval">DM approval</option><option value="locked">locked</option>
                    </select>
                  </Row>
                ))}
              </div>
            );
          })}
        </div>
      </details>

      <details className="card">
        <summary>RP costs</summary>
        <div>
          <Row label="Base cost"><Num label="base" value={ar.costs.base} onChange={(v) => up((d) => { d.abilityRules.costs.base = v; })} /></Row>
          <Row label="Per extra die"><Num label="per die" value={ar.costs.perExtraDie} onChange={(v) => up((d) => { d.abilityRules.costs.perExtraDie = v; })} /></Row>
          <Row label="Die steps start above">
            <select value={ar.costs.dieStepBaseline} onChange={(e) => up((d) => { d.abilityRules.costs.dieStepBaseline = e.target.value as typeof ar.costs.dieStepBaseline; })}>
              {DIE_SIZES.map((x) => <option key={x}>{x}</option>)}
            </select>
          </Row>
          <Row label="Per die step"><Num label="per step" value={ar.costs.perDieStep} onChange={(v) => up((d) => { d.abilityRules.costs.perDieStep = v; })} /></Row>
          <Row label="Stays active (persistent)"><Num label="persistent" value={ar.costs.persistent} onChange={(v) => up((d) => { d.abilityRules.costs.persistent = v; })} /></Row>
          {ACTION_TYPES.map((t) => (
            <Row key={t} label={`${actionLabel(t)} surcharge`}>
              <Num label={`${t} surcharge`} min={-10} value={ar.costs.actionSurcharge[t] ?? 0} onChange={(v) => up((d) => { d.abilityRules.costs.actionSurcharge[t] = v; })} />
            </Row>
          ))}
          {POTENCY_TIERS.map((p) => (
            <Row key={p} label={`${p} potency surcharge`}>
              <Num label={`${p} surcharge`} min={-10} value={ar.costs.potencySurcharge[p] ?? 0} onChange={(v) => up((d) => { d.abilityRules.costs.potencySurcharge[p] = v; })} />
            </Row>
          ))}
          <Row label="Cheapest boost"><Num label="upgrade minimum" value={ar.costs.upgradeMinimum} onChange={(v) => up((d) => { d.abilityRules.costs.upgradeMinimum = v; })} /></Row>
          <Row label="Cheapest ability"><Num label="minimum" value={ar.costs.minimum} onChange={(v) => up((d) => { d.abilityRules.costs.minimum = v; })} /></Row>
        </div>
      </details>

      <details className="card">
        <summary>Academy gear</summary>
        <div className="stack">
          <Row label="Extra RP to push through without gear"><Num label="push through" value={ar.gear.noGear.pushThroughRp} onChange={(v) => up((d) => { d.abilityRules.gear.noGear.pushThroughRp = v; })} /></Row>
          <Row label="Largest group"><Num label="group size" min={1} value={ar.gear.maxGroupSize} onChange={(v) => up((d) => { d.abilityRules.gear.maxGroupSize = v; })} /></Row>
          <table className="mini">
            <thead><tr><th>Stage</th><th>Gear roll bonus</th><th>No-gear reach ×</th><th>Buff targets (no gear / gear)</th><th>Debuff targets</th></tr></thead>
            <tbody>
              {stages.map((st) => {
                const buff = ar.gear.targetTables.buff[st.id] ?? { noGear: 1, gear: 1 };
                const debuff = ar.gear.targetTables.debuff[st.id] ?? { noGear: 1, gear: 1 };
                return (
                  <tr key={st.id}>
                    <td>{st.name}</td>
                    <td><Num label={`${st.name} roll bonus`} value={ar.gear.withGear.rollBonusByStage[st.id] ?? 0} onChange={(v) => up((d) => { d.abilityRules.gear.withGear.rollBonusByStage[st.id] = v; })} /></td>
                    <td><Num label={`${st.name} scope`} step={0.05} value={ar.gear.noGear.scopeMultiplierByStage[st.id] ?? 1} onChange={(v) => up((d) => { d.abilityRules.gear.noGear.scopeMultiplierByStage[st.id] = v; })} /></td>
                    <td>
                      <Num label={`${st.name} buff no gear`} min={1} value={buff.noGear} onChange={(v) => up((d) => { d.abilityRules.gear.targetTables.buff[st.id] = { ...buff, noGear: v }; })} />
                      <Num label={`${st.name} buff gear`} min={1} value={buff.gear} onChange={(v) => up((d) => { d.abilityRules.gear.targetTables.buff[st.id] = { ...buff, gear: v }; })} />
                    </td>
                    <td>
                      <Num label={`${st.name} debuff no gear`} min={1} value={debuff.noGear} onChange={(v) => up((d) => { d.abilityRules.gear.targetTables.debuff[st.id] = { ...debuff, noGear: v }; })} />
                      <Num label={`${st.name} debuff gear`} min={1} value={debuff.gear} onChange={(v) => up((d) => { d.abilityRules.gear.targetTables.debuff[st.id] = { ...debuff, gear: v }; })} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>

      <details className="card">
        <summary>Potions and elixirs</summary>
        <div className="stack">
          {r.items.map((it, i) => (
            <div key={i} className="card tight stack">
              <div className="row">
                <input className="grow" aria-label="Item name" value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} />
                <select value={it.kind} onChange={(e) => setItem(i, { kind: e.target.value as ItemDef["kind"] })}><option value="potion">potion</option><option value="elixir">elixir</option></select>
              </div>
              <Field label="Description"><textarea rows={2} value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} /></Field>
              <Row label="Restores HP">
                <span className="row">
                  <Num label="HP dice" value={it.restoresHp?.count ?? 0} onChange={(v) => setItem(i, { restoresHp: v || it.restoresHp?.bonus ? { count: v, die: it.restoresHp?.die ?? "d4", bonus: it.restoresHp?.bonus ?? 0 } : undefined })} />
                  <select value={it.restoresHp?.die ?? "d4"} onChange={(e) => setItem(i, { restoresHp: { count: it.restoresHp?.count ?? 1, die: e.target.value as "d4", bonus: it.restoresHp?.bonus ?? 0 } })}>
                    {DIE_SIZES.map((x) => <option key={x}>{x}</option>)}
                  </select>
                  +<Num label="HP bonus" value={it.restoresHp?.bonus ?? 0} onChange={(v) => setItem(i, { restoresHp: { count: it.restoresHp?.count ?? 0, die: it.restoresHp?.die ?? "d4", bonus: v } })} />
                </span>
              </Row>
              <Row label="Restores RP (share of max)">
                <Num label="RP fraction" step={0.05} value={it.restoresRp?.fractionOfMax ?? 0}
                  onChange={(v) => setItem(i, { restoresRp: v ? { ...it.restoresRp, fractionOfMax: Math.min(1, v) } : it.restoresRp?.dice ? { dice: it.restoresRp.dice } : undefined })} />
              </Row>
              <button className="small ghost danger" onClick={() => up((d) => { d.items.splice(i, 1); })}>Remove</button>
            </div>
          ))}
          <button className="small" onClick={() => up((d) => { d.items.push({ id: `item-${Date.now().toString(36)}`, name: "New potion", source: "custom", kind: "potion", description: "" }); })}>+ Add item</button>
        </div>
      </details>

      <details className="card">
        <summary>Rests</summary>
        <div>
          <Row label="Hit dice back on a long rest">
            <select value={r.rest.longRestHitDice} onChange={(e) => up((d) => { d.rest.longRestHitDice = e.target.value as "all"; })}><option value="all">all</option><option value="half">half</option></select>
          </Row>
          <Row label="Least HP per hit die"><Num label="min heal" value={r.rest.hitDieMinimumHeal} onChange={(v) => up((d) => { d.rest.hitDieMinimumHeal = v; })} /></Row>
        </div>
      </details>

      <details className="card" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) setJson(JSON.stringify(r, null, 2)); }}>
        <summary>Advanced: everything as JSON</summary>
        <div className="stack">
          <small>Species, backgrounds, feats, categories, stages and every other rule. Edit carefully; it's checked before saving.</small>
          <textarea rows={16} style={{ fontFamily: "monospace", fontSize: "0.75rem" }} value={json} onChange={(e) => setJson(e.target.value)} />
          <div className="grid-2">
            <button onClick={() => { try { const p = JSON.parse(json); if (validate(p)) { setR(p); toast.show("good", "Looks good. Save to apply."); } } catch { setProblems(["That isn't valid JSON."]); } }}>Check</button>
            <button onClick={download}>Download</button>
          </div>
          <label className="button">
            Load from file
            <input type="file" accept="application/json,.json" hidden onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try { const p = JSON.parse(await file.text()); if (validate(p)) { setR(p); setJson(JSON.stringify(p, null, 2)); toast.show("good", "Loaded. Save to apply."); } }
              catch { setProblems(["That file isn't valid JSON."]); }
            }} />
          </label>
        </div>
      </details>

      {problems.length > 0 && <Banner kind="error"><strong>Problems:</strong><ul className="issues">{problems.map((p, i) => <li key={i} className="error">{p}</li>)}</ul></Banner>}
      {data.custom && <button className="ghost danger" disabled={busy} onClick={reset}>Reset to the built-in rules</button>}

      <div style={{ height: "4rem" }} />
      <div className="sticky-actions">
        <button disabled={!dirty || busy} onClick={() => { setR(structuredClone(data.ruleset)); setProblems([]); }}>Undo changes</button>
        <button className="primary" disabled={!dirty || busy} onClick={() => save()}>{busy ? "Saving…" : "Save rules"}</button>
      </div>
      {toast.node}
    </div>
  );
}
