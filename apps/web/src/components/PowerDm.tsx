// DM controls for one power: promote, record an evolution (story note, HP surge with optional reroll),
// and the power's settings (evolution track, traits, cues).
import { useMemo, useState } from "react";
import { Power, type Character, type EvolutionStep, type Ruleset } from "@mythos/rules-data";
import { applyEvolution, computeHpSurge, dieFaces, promotePower, stageName } from "@mythos/engine";
import { api } from "../api";
import type { CharacterView } from "../types";
import { Banner, Field, Segmented } from "./ui";

type Toast = (k: "good" | "error" | "info" | "warn", t: string) => void;

export function PowerDmControls({ view, power, rules, onView, toast }: {
  view: CharacterView;
  power: Power;
  rules: Ruleset;
  onView: (v: CharacterView) => void;
  toast: Toast;
}) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<"evolve" | "settings" | null>(null);
  const promo = promotePower(power, rules);
  const evo = applyEvolution(power, rules);

  const promote = async () => {
    if (!promo.ok || !confirm(`Promote ${power.name} to ${stageName(promo.power.masteryStage, rules)}?`)) return;
    setBusy(true);
    try {
      onView(await api.post<CharacterView>(`/api/characters/${view.id}/powers/${power.id}/promote`));
      toast("good", `${power.name} is now ${stageName(promo.power.masteryStage, rules)}.`);
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack" style={{ borderTop: "1px solid var(--line)", paddingTop: "0.75rem" }}>
      <h3>DM</h3>
      <div className="grid-2">
        <button disabled={busy || !promo.ok} onClick={promote}>
          {promo.ok ? `Promote to ${stageName(promo.power.masteryStage, rules)}` : promo.reason === "max-stage" ? "Highest stage" : "Next stage needs evolution"}
        </button>
        <button disabled={busy || !evo.ok} onClick={() => setOpen(open === "evolve" ? null : "evolve")}>
          {evo.ok ? `Record ${evo.evolution.name}` : "No evolution available"}
        </button>
      </div>
      {open === "evolve" && evo.ok && (
        <EvolveForm view={view} power={power} rules={rules} evolution={evo.evolution} onDone={(v) => { onView(v); setOpen(null); }} toast={toast} />
      )}
      <button className="ghost small" onClick={() => setOpen(open === "settings" ? null : "settings")}>{open === "settings" ? "Close settings" : "Power settings"}</button>
      {open === "settings" && <PowerSettings view={view} power={power} rules={rules} onView={(v) => { onView(v); setOpen(null); }} toast={toast} />}
    </div>
  );
}

function EvolveForm({ view, power, rules, evolution, onDone, toast }: {
  view: CharacterView;
  power: Power;
  rules: Ruleset;
  evolution: EvolutionStep;
  onDone: (v: CharacterView) => void;
  toast: Toast;
}) {
  const c = view.character;
  const faces = dieFaces(c.hitDie);
  const levels = Math.max(0, c.level - 1);
  const [note, setNote] = useState("");
  const [when, setWhen] = useState("");
  const [hpMode, setHpMode] = useState<"keep" | "reroll">("keep");
  const [rolls, setRolls] = useState<string[]>(() => Array.from({ length: levels }, () => ""));
  const [lastStandHp, setLastStandHp] = useState("");
  const [busy, setBusy] = useState(false);

  const rerolls = hpMode === "reroll" ? rolls.map(Number) : undefined;
  const rollsReady = hpMode === "keep" || rolls.every((r) => Number(r) >= 1 && Number(r) <= faces);
  const preview = useMemo(() => {
    if (!evolution.hpSurge || !rollsReady) return null;
    return computeHpSurge(c, view.state, rules, evolution.hpSurge, {
      rerolledHpRolls: rerolls,
      lastStandLevelHp: lastStandHp === "" ? undefined : Number(lastStandHp),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c, view.state, rules, evolution, hpMode, rolls, lastStandHp, rollsReady]);

  const submit = async () => {
    if (!confirm(`Record ${evolution.name} for ${power.name}? This can't be undone from the app.`)) return;
    setBusy(true);
    try {
      const r = await api.post<CharacterView & { events: { message: string }[] }>(`/api/characters/${view.id}/powers/${power.id}/evolve`, {
        note: note || undefined, when: when || undefined, rerolledHpRolls: rerolls,
        lastStandLevelHp: lastStandHp === "" ? undefined : Number(lastStandHp),
      });
      toast("good", r.events.map((e) => e.message).join(" "));
      onDone(r);
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card tight stack">
      <p>
        <strong>{evolution.name}</strong>: {stageName(power.masteryStage, rules)} → {stageName(evolution.gatesStage, rules)}.
        {evolution.description ? ` ${evolution.description}` : ""}
      </p>
      <Field label="What happened?" hint="story note, optional"><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Field label="When" hint="optional, e.g. Session 14"><input value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
      {evolution.hpSurge && (
        <div className="stack">
          <Field label="Max HP">
            <Segmented value={hpMode} onChange={setHpMode} options={[
              { value: "keep", label: "Keep HP rolls" },
              ...(evolution.hpSurge.allowReroll && levels > 0 ? [{ value: "reroll" as const, label: "Player rerolls" }] : []),
            ]} />
          </Field>
          {hpMode === "reroll" && (
            <div className="stack">
              <small>Enter the player's {c.hitDie} roll for each level after the first.</small>
              <div className="grid-3">
                {rolls.map((r, i) => (
                  <input key={i} type="number" inputMode="numeric" min={1} max={faces} value={r} aria-label={`Level ${i + 2} roll`} placeholder={`Lv ${i + 2}`}
                    onChange={(e) => setRolls(rolls.map((x, j) => (j === i ? e.target.value : x)))} />
                ))}
              </div>
              <button type="button" className="small" onClick={() => setRolls(rolls.map(() => String(1 + Math.floor(Math.random() * faces))))}>Roll for me</button>
            </div>
          )}
          {preview && !preview.ok && <Banner kind="error">{preview.message}</Banner>}
          {preview?.ok && (
            <Banner kind={preview.surge.lastStand ? "warn" : "good"}>
              <strong>Max HP {preview.surge.oldMaxHp} → {preview.surge.newMaxHp}</strong>, fully healed. {preview.surge.explanation}
            </Banner>
          )}
          {preview?.ok && preview.surge.lastStand && (
            <Field label="Last stand: HP for the extra level" hint="leave empty to take the average">
              <input type="number" inputMode="numeric" min={0} value={lastStandHp} onChange={(e) => setLastStandHp(e.target.value)} />
            </Field>
          )}
        </div>
      )}
      <button className="primary block" disabled={busy || !rollsReady || (preview !== null && !preview.ok)} onClick={submit}>
        {busy ? "Recording…" : `Record ${evolution.name}`}
      </button>
      <small>Abilities of this power are then marked "ready to grow".</small>
    </div>
  );
}

/** Evolution track and advanced modules. Evolutions and the life-force drain are for Tejas Urre powers only. */
function PowerSettings({ view, power, rules, onView, toast }: {
  view: CharacterView;
  power: Power;
  rules: Ruleset;
  onView: (v: CharacterView) => void;
  toast: Toast;
}) {
  const [track, setTrack] = useState<EvolutionStep[]>(power.evolutionTrack);
  const [advanced, setAdvanced] = useState(() => JSON.stringify({ traits: power.traits, narrativeCues: power.narrativeCues }, null, 2));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stages = rules.masteryStages;

  const setStep = (i: number, patch: Partial<EvolutionStep>) => setTrack(track.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  const save = async () => {
    let extra: { traits?: unknown; narrativeCues?: unknown };
    try {
      extra = JSON.parse(advanced);
    } catch {
      setProblem("The advanced settings aren't valid JSON.");
      return;
    }
    const parsed = Power.safeParse({ ...power, evolutionTrack: track, traits: extra.traits ?? [], narrativeCues: extra.narrativeCues ?? [] });
    if (!parsed.success) {
      setProblem(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      const character: Character = { ...view.character, powers: view.character.powers.map((p) => (p.id === power.id ? parsed.data : p)) };
      onView(await api.put<CharacterView>(`/api/characters/${view.id}`, { character, version: view.version }));
      toast("good", "Power settings saved.");
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card tight stack">
      <Banner kind="info">Evolutions, the HP surge and the life-force drain are for Tejas Urre powers only. Leave this empty for any other power.</Banner>
      <h3>Evolution track</h3>
      {track.map((s, i) => (
        <div key={i} className="stack" style={{ borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
          <div className="row">
            <input className="grow" value={s.name} aria-label="Evolution name" onChange={(e) => setStep(i, { name: e.target.value })} />
            <button type="button" className="small ghost danger" disabled={i < power.evolutionsApplied} onClick={() => setTrack(track.filter((_, j) => j !== i))}>Remove</button>
          </div>
          <Field label="Unlocks">
            <select value={s.gatesStage} onChange={(e) => setStep(i, { gatesStage: e.target.value })}>
              {stages.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
            </select>
          </Field>
          <label className="check">
            <input type="checkbox" checked={!!s.hpSurge} onChange={(e) => setStep(i, { hpSurge: e.target.checked ? { multiplier: 1.5, allowReroll: true, lastStandExtraLevels: 1 } : undefined })} />
            HP surge
          </label>
          {s.hpSurge && (
            <div className="row">
              <span>× </span>
              <input style={{ width: "5rem" }} type="number" step={0.1} min={1} value={s.hpSurge.multiplier} aria-label="HP multiplier"
                onChange={(e) => setStep(i, { hpSurge: { ...s.hpSurge!, multiplier: Number(e.target.value) || 1 } })} />
              <label className="check"><input type="checkbox" checked={s.hpSurge.allowReroll} onChange={(e) => setStep(i, { hpSurge: { ...s.hpSurge!, allowReroll: e.target.checked } })} /> reroll allowed</label>
            </div>
          )}
          {s.ceilings && <small>Has its own limits, built from {stageName(s.ceilings.from, rules)}; they are kept.</small>}
          <Field label="Description"><textarea rows={2} value={s.description} onChange={(e) => setStep(i, { description: e.target.value })} /></Field>
        </div>
      ))}
      <button type="button" className="small" onClick={() => setTrack([...track, { name: `Evolution ${track.length + 1}`, gatesStage: stages[Math.min(stages.length - 1, 2 + track.length)]!.id, description: "" }])}>
        + Add evolution
      </button>
      <details>
        <summary>Advanced: traits and story cues (JSON)</summary>
        <textarea rows={10} style={{ fontFamily: "monospace", fontSize: "0.8rem" }} value={advanced} onChange={(e) => setAdvanced(e.target.value)} />
      </details>
      {problem && <Banner kind="error">{problem}</Banner>}
      <button className="primary block" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save power settings"}</button>
    </div>
  );
}
