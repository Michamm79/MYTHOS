import { useEffect, useMemo, useState } from "react";
import { ABILITY_KEYS, type AbilityKey, type Character, type Ruleset } from "@mythos/rules-data";
import { currentCues, dieFaces, rulesIndex, stageName } from "@mythos/engine";
import { ApiError, api } from "../api";
import { href } from "../router";
import type { ActionResponse, CharacterView, ConflictDraft, HistoryEntry } from "../types";
import { Banner, Chips, ErrorBanner, Field, IssueList, Loading, Segmented, Stepper, signed, useLoad, useToast } from "../components/ui";
import { ABILITY_NAMES } from "../lib/builder";
import { PowerDmControls } from "../components/PowerDm";

type Tab = "live" | "sheet" | "magic" | "edit" | "history";
const TABS: { id: Tab; label: string }[] = [
  { id: "live", label: "Live" },
  { id: "sheet", label: "Sheet" },
  { id: "magic", label: "Magic" },
  { id: "edit", label: "Edit" },
  { id: "history", label: "History" },
];

export function CharacterPage({ id, tab: tabParam }: { id: string; tab?: string }) {
  const tab: Tab = (TABS.find((t) => t.id === tabParam)?.id ?? "live");
  const { data: view, setData: setView, error, reload } = useLoad(() => api.get<CharacterView>(`/api/characters/${id}`), [id]);
  const [rules, setRules] = useState<Ruleset | null>(null);
  const drafts = useLoad(() => api.get<{ drafts: ConflictDraft[] }>(`/api/characters/${id}/drafts`), [id]);
  const toast = useToast();

  useEffect(() => {
    if (view && !rules) api.get<{ ruleset: Ruleset }>(`/api/campaigns/${view.campaignId}/rules`).then((r) => setRules(r.ruleset), () => {});
  }, [view, rules]);

  if (!view || !rules) return error ? <ErrorBanner error={error} /> : <Loading />;
  const { character, state, sheet } = view;
  const idx = rulesIndex(rules);
  const effectiveMax = Math.max(1, sheet.hitPoints.max - state.permanentMaxHpLoss - state.maxHpLostSinceRest);

  /** A save that might collide with someone else's: on conflict the server keeps a draft. */
  const onConflict = (e: unknown) => {
    if (e instanceof ApiError && e.code === "conflict") {
      toast.show("warn", e.message);
      void reload();
      void drafts.reload();
      return true;
    }
    return false;
  };

  return (
    <div className="stack">
      <div>
        <a href={href({ page: "campaign", id: view.campaignId })}>‹ Campaign</a>
        <h1>{character.name}</h1>
        <div className="muted">
          Level {character.level} · {idx.species.get(character.speciesId)?.name} · {idx.backgrounds.get(character.backgroundId)?.name} · {character.hitDie}
          {!view.canEdit && " · view only"}
        </div>
      </div>

      {drafts.data?.drafts.map((d) => (
        <DraftBanner key={d.id} draft={d} view={view}
          onDone={(v, msg) => { if (v) setView(v); void drafts.reload(); toast.show("good", msg); }}
          onError={(e) => { if (!onConflict(e)) toast.show("error", (e as Error).message); }} />
      ))}
      {view.kept && view.kept.length > 0 && (
        <Banner kind="info">
          Saved. Some changes need the DM and were left as they were:
          <ul className="issues">{view.kept.map((k, i) => <li key={i} className="warning">{k.path}: {k.reason}</li>)}</ul>
        </Banner>
      )}

      <div className="card tight stack">
        <Pool label="HP" now={state.currentHp} max={effectiveMax} kind="hp" extra={state.tempHp ? `+${state.tempHp} temp` : undefined}
          note={effectiveMax < sheet.hitPoints.max ? `max reduced from ${sheet.hitPoints.max}` : undefined} />
        <Pool label="RP" now={state.currentRp} max={sheet.resonance.max} kind="rp" />
        {view.traitStatuses.map((t) => (
          <Banner key={t.type} kind={t.dmCall ? "error" : t.rollMode === "disadvantage" ? "warn" : "info"}>
            <strong>{t.name}: {t.stage}.</strong> {t.notes.join(" ")}
          </Banner>
        ))}
      </div>

      <nav className="tabs">
        {TABS.filter((t) => t.id !== "edit" || view.canEdit).map((t) => (
          <a key={t.id} className={t.id === tab ? "on" : ""} href={href({ page: "character", id, tab: t.id })}>{t.label}</a>
        ))}
      </nav>

      {tab === "live" && <LiveTab view={view} rules={rules} onChange={(r) => setView({ ...view, state: r.state, traitStatuses: r.traitStatuses })} toast={toast.show} />}
      {tab === "sheet" && <SheetTab view={view} />}
      {tab === "magic" && <MagicTab view={view} rules={rules} onView={setView} toast={toast.show} />}
      {tab === "edit" && view.canEdit && <EditTab view={view} rules={rules} onSaved={(v) => { setView(v); toast.show("good", "Saved."); }} onConflict={onConflict} toast={toast.show} />}
      {tab === "history" && <HistoryTab id={id} />}
      {toast.node}
    </div>
  );
}

function Pool({ label, now, max, kind, extra, note }: { label: string; now: number; max: number; kind: "hp" | "rp"; extra?: string; note?: string }) {
  const pct = Math.max(0, Math.min(100, (now / Math.max(1, max)) * 100));
  return (
    <div>
      <div className="row spread">
        <div className="pool"><span className="now">{now}</span><span className="muted">/ {max} {label}</span></div>
        <small>{[extra, note].filter(Boolean).join(" · ")}</small>
      </div>
      <div className={`meter ${kind}`} role="meter" aria-label={label} aria-valuenow={now} aria-valuemax={max}><span style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

// ---- Live -----------------------------------------------------------------------------------------

function LiveTab({ view, rules, onChange, toast }: { view: CharacterView; rules: Ruleset; onChange: (r: ActionResponse) => void; toast: (k: "good" | "error" | "info" | "warn", t: string) => void }) {
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [hitDice, setHitDice] = useState(0);
  const [give, setGive] = useState({ itemId: rules.items[0]?.id ?? "", count: 1 });
  const { character, state } = view;
  const canAct = view.canEdit;
  const n = Number(amount);
  const hitDiceLeft = character.level - state.hitDiceSpent;

  const act = async (body: object) => {
    setBusy(true);
    try {
      const r = await api.post<ActionResponse>(`/api/characters/${view.id}/actions`, body);
      onChange(r);
      toast("good", r.events.map((e) => e.message).join(" ") || "Done.");
      setAmount("");
    } catch (e) {
      toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const owned = Object.entries(state.inventory).filter(([, c]) => c > 0);
  const approved = character.abilities.filter((a) => a.status === "approved");

  return (
    <div className="stack">
      {canAct && (
        <div className="card stack">
          <h2>HP</h2>
          <input type="number" inputMode="numeric" min={0} placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <div className="grid-3">
            <button className="danger" disabled={busy || !(n > 0)} onClick={() => act({ type: "damage", amount: n })}>Damage</button>
            <button disabled={busy || !(n > 0)} onClick={() => act({ type: "heal", amount: n })}>Heal</button>
            <button disabled={busy || !(n > 0)} onClick={() => act({ type: "temp-hp", amount: n })}>Temp HP</button>
          </div>
        </div>
      )}

      <div className="card stack">
        <h2>Abilities</h2>
        {approved.length ? approved.map((a) => {
          const active = state.activeAbilities.includes(a.id);
          return (
            <div key={a.id} className="row spread" style={{ borderBottom: "1px solid var(--line)", paddingBottom: "0.5rem" }}>
              <div className="grow"><strong>{a.name}</strong><br /><small>{a.actions.map((x) => `${x.rpCost} RP ${x.type.replace("-", " ")}`).join(" · ")}</small></div>
              {canAct && (active
                ? <button className="small" disabled={busy} onClick={() => act({ type: "end-ability", abilityId: a.id })}>End</button>
                : a.actions.map((x) => <button key={x.type} className="small primary" disabled={busy} onClick={() => act({ type: "cast", abilityId: a.id, action: x.type })}>Use{a.actions.length > 1 ? ` (${x.type.replace("-", " ")})` : ""}</button>))}
            </div>
          );
        }) : <p className="muted">No approved abilities yet. Create them on the Magic tab; the DM approves them.</p>}
        {canAct && state.activeAbilities.length > 0 && <button disabled={busy} onClick={() => act({ type: "end-battle" })}>End battle</button>}
      </div>

      {canAct && (
        <div className="card stack">
          <h2>Rest</h2>
          <div className="row spread">
            <span>Hit dice to spend <small>({hitDiceLeft} of {character.level} {character.hitDie} left)</small></span>
            <Stepper label="hit dice" value={hitDice} min={0} max={hitDiceLeft} onChange={setHitDice} />
          </div>
          <div className="grid-2">
            <button disabled={busy} onClick={() => act({ type: "short-rest", hitDice })}>Short rest</button>
            <button disabled={busy} onClick={() => { if (confirm("Take a long rest? HP, RP and hit dice refill.")) void act({ type: "long-rest" }); }}>Long rest</button>
          </div>
          <small>Short rest: regain ⅓ of max RP (rounded up) and roll hit dice to heal.</small>
        </div>
      )}

      <div className="card stack">
        <h2>Potions & elixirs</h2>
        {owned.length ? owned.map(([itemId, count]) => {
          const item = rules.items.find((i) => i.id === itemId);
          return (
            <div key={itemId} className="row spread">
              <div className="grow"><strong>{item?.name ?? itemId}</strong> × {count}<br /><small>{item?.description}</small></div>
              {canAct && <button className="small" disabled={busy} onClick={() => act({ type: "use-item", itemId })}>Use</button>}
            </div>
          );
        }) : <p className="muted">Nothing in the bag.</p>}
        {view.isDm && (
          <div className="row">
            <select className="grow" value={give.itemId} onChange={(e) => setGive({ ...give, itemId: e.target.value })}>
              {rules.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
            <Stepper label="count" value={give.count} min={1} max={20} onChange={(c) => setGive({ ...give, count: c })} />
            <button className="small" disabled={busy} onClick={() => act({ type: "add-item", ...give })}>Give</button>
          </div>
        )}
      </div>

      {view.isDm && (
        <button className="ghost danger" disabled={busy} onClick={() => { if (confirm("Reset HP, RP and everything on the live sheet?")) void act({ type: "reset" }); }}>
          Reset live sheet (DM)
        </button>
      )}
    </div>
  );
}

// ---- Sheet ------------------------------------------------------------------------------------------

function SheetTab({ view }: { view: CharacterView }) {
  const { sheet } = view;
  return (
    <div className="stack">
      <div className="grid-3">
        <div className="stat"><div className="label">AC</div><div className="big">{sheet.armorClass}</div></div>
        <div className="stat"><div className="label">Initiative</div><div className="big">{signed(sheet.initiative)}</div></div>
        <div className="stat"><div className="label">Speed</div><div className="big">{sheet.speed}</div><div className="sub">ft</div></div>
        <div className="stat"><div className="label">Prof.</div><div className="big">{signed(sheet.proficiencyBonus)}</div></div>
        <div className="stat"><div className="label">Passive Perc.</div><div className="big">{sheet.passivePerception}</div></div>
        <div className="stat"><div className="label">Size</div><div className="big" style={{ fontSize: "1.1rem", paddingTop: "0.3rem" }}>{sheet.size}</div></div>
      </div>
      <div className="grid-3 wide-6">
        {ABILITY_KEYS.map((k) => (
          <div key={k} className="stat">
            <div className="label">{k}</div>
            <div className="big">{signed(sheet.abilityModifiers[k])}</div>
            <div className="sub">{sheet.abilityScores[k]}</div>
          </div>
        ))}
      </div>
      <div className="card">
        <h2>Saving throws</h2>
        {ABILITY_KEYS.map((k) => (
          <div key={k} className="skill-row"><span>{sheet.savingThrows[k].proficient ? <span className="prof">● </span> : "○ "}{ABILITY_NAMES[k]}</span><strong>{signed(sheet.savingThrows[k].modifier)}</strong></div>
        ))}
      </div>
      <div className="card">
        <h2>Skills</h2>
        {sheet.skills.map((s) => (
          <div key={s.id} className="skill-row">
            <span>{s.proficient ? <span className="prof">● </span> : "○ "}{s.name} <small>({s.ability})</small></span>
            <strong>{signed(s.modifier)}</strong>
          </div>
        ))}
      </div>
      <div className="card">
        <h2>Resonance</h2>
        <p className="muted">Attack bonus and save DC for abilities governed by each score.</p>
        {ABILITY_KEYS.map((k) => (
          <div key={k} className="skill-row"><span>{ABILITY_NAMES[k]}</span><span>{signed(sheet.resonanceByAbility[k].attackBonus)} to hit · DC {sheet.resonanceByAbility[k].saveDc}</span></div>
        ))}
        <dl className="kv" style={{ marginTop: "0.75rem" }}>
          <dt>Max RP</dt><dd>{sheet.resonance.max}</dd>
          <dt>From level</dt><dd>{sheet.resonance.base} + {sheet.resonance.fromLevel}</dd>
          <dt>Hit-die perk</dt><dd>{signed(sheet.resonance.hitDiePerk)}</dd>
          {sheet.resonance.bonus !== 0 && <><dt>DM bonus</dt><dd>{signed(sheet.resonance.bonus)}</dd></>}
        </dl>
      </div>
      <div className="card">
        <h2>Feats</h2>
        {sheet.feats.length ? sheet.feats.map((f) => <p key={f.name + f.source}><strong>{f.name}</strong> <small>({f.source})</small><br />{f.summary}</p>) : <p className="muted">None.</p>}
      </div>
      {view.character.mutations.length > 0 && (
        <div className="card">
          <h2>Mutations</h2>
          {view.character.mutations.map((m) => <p key={m.id}><strong>{m.name}</strong> <small>({m.origin})</small><br />{m.description}{m.acquired && <><br /><small>{m.acquired}</small></>}</p>)}
        </div>
      )}
      {view.character.notes && <div className="card"><h2>Notes</h2><p style={{ whiteSpace: "pre-wrap" }}>{view.character.notes}</p></div>}
      {view.issues.length > 0 && <div className="card"><h2>Rule checks</h2><IssueList issues={view.issues} /></div>}
    </div>
  );
}

// ---- Magic ------------------------------------------------------------------------------------------

function MagicTab({ view, rules, onView, toast }: {
  view: CharacterView;
  rules: Ruleset;
  onView: (v: CharacterView) => void;
  toast: (k: "good" | "error" | "info" | "warn", t: string) => void;
}) {
  const { character } = view;
  const affinityName = (id: string) => rules.affinities.find((a) => a.id === id)?.name ?? id;
  return (
    <div className="stack">
      <div className="card">
        <h2>Affinities</h2>
        <p>{character.affinityIds.map(affinityName).join(", ") || "None yet."}</p>
        <small>{character.academyGear ? "Uses Academy gear." : "No Academy gear."}</small>
      </div>
      {character.powers.length === 0 && <p className="muted">No powers yet. Add one on the Edit tab.</p>}
      {character.powers.map((p) => {
        const abilities = character.abilities.filter((a) => a.powerId === p.id);
        return (
          <div key={p.id} className="card stack">
            <div className="row spread"><h2>{p.name}</h2><span className="badge">{stageName(p.masteryStage, rules)}</span></div>
            <small>{affinityName(p.affinityId)}{p.description ? ` · ${p.description}` : ""}</small>
            {currentCues(p).map((c, i) => <small key={i}><strong>{c.label}:</strong> {c.text}</small>)}
            {p.evolutionLog.length > 0 && (
              <div>
                <h3>Evolutions</h3>
                {p.evolutionLog.map((e, i) => <p key={i}><strong>{e.evolution}</strong> ({stageName(e.fromStage, rules)} → {stageName(e.toStage, rules)}){e.when ? `, ${e.when}` : ""}{e.note ? <><br /><small>{e.note}</small></> : null}</p>)}
              </div>
            )}
            <h3>Abilities</h3>
            {abilities.length ? abilities.map((a) => (
              <a key={a.id} href={href({ page: "ability", characterId: view.id, abilityId: a.id })}
                style={{ borderTop: "1px solid var(--line)", paddingTop: "0.5rem", color: "inherit", textDecoration: "none", display: "block" }}>
                <div className="row spread"><strong>{a.name} ›</strong><span className={`badge ${a.pendingGrowth ? "approved" : a.status}`}>{a.pendingGrowth ? "can grow" : a.status}</span></div>
                <small>{a.expectedResult || a.description}</small>
              </a>
            )) : <p className="muted">None yet.</p>}
            {view.canEdit && <a className="button block" href={href({ page: "ability", characterId: view.id, abilityId: "new", powerId: p.id })}>+ New ability</a>}
            {view.isDm && <PowerDmControls view={view} power={p} rules={rules} onView={onView} toast={toast} />}
          </div>
        );
      })}
    </div>
  );
}

// ---- Edit & level up --------------------------------------------------------------------------------

function EditTab({ view, rules, onSaved, onConflict, toast }: {
  view: CharacterView;
  rules: Ruleset;
  onSaved: (v: CharacterView) => void;
  onConflict: (e: unknown) => boolean;
  toast: (k: "good" | "error" | "info" | "warn", t: string) => void;
}) {
  const [edit, setEdit] = useState<Character>(view.character);
  const [busy, setBusy] = useState(false);
  const [newPower, setNewPower] = useState({ name: "", affinityId: "" });
  useEffect(() => setEdit(view.character), [view.character]);
  const dirty = JSON.stringify(edit) !== JSON.stringify(view.character);

  const save = async (character: Character) => {
    setBusy(true);
    try {
      onSaved(await api.put<CharacterView>(`/api/characters/${view.id}`, { character, version: view.version }));
    } catch (e) {
      if (!onConflict(e)) toast("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const addPower = () => {
    const id = newPower.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "power";
    setEdit({
      ...edit,
      powers: [...edit.powers, { id: edit.powers.some((p) => p.id === id) ? `${id}-${edit.powers.length + 1}` : id, name: newPower.name.trim(), affinityId: newPower.affinityId, description: "",
        masteryStage: rules.masteryStages[0]!.id, evolutionTrack: [], evolutionsApplied: 0, evolutionLog: [], narrativeCues: [], traits: [] }],
    });
    setNewPower({ name: "", affinityId: "" });
  };

  return (
    <div className="stack">
      <LevelUp view={view} rules={rules} busy={busy} onLevelUp={save} />

      <div className="card stack">
        <h2>Details</h2>
        <Field label="Name"><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <Field label="Notes"><textarea value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
        <Field label="Experience points" hint="optional">
          <input type="number" inputMode="numeric" value={edit.xp ?? ""} onChange={(e) => setEdit({ ...edit, xp: e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)) })} />
        </Field>
        <Field label="AC bonus" hint="armor, shields and the like">
          <Stepper label="AC bonus" value={edit.acBonus} min={-5} max={15} onChange={(v) => setEdit({ ...edit, acBonus: v })} />
        </Field>
        <label className="check"><input type="checkbox" checked={edit.academyGear} onChange={(e) => setEdit({ ...edit, academyGear: e.target.checked })} /> Uses Academy gear</label>
        <Field label="Affinities">
          <Chips options={rules.affinities.map((a) => ({ id: a.id, label: `${a.name}${a.status === "pending" ? " (pending)" : ""}` }))} selected={edit.affinityIds}
            onToggle={(id) => setEdit({ ...edit, affinityIds: edit.affinityIds.includes(id) ? edit.affinityIds.filter((x) => x !== id) : [...edit.affinityIds, id] })} />
        </Field>
      </div>

      <div className="card stack">
        <h2>Powers</h2>
        {edit.powers.map((p, i) => (
          <div key={p.id} className="stack" style={{ borderBottom: "1px solid var(--line)", paddingBottom: "0.75rem" }}>
            <Field label="Power name" hint={`${stageName(p.masteryStage, rules)} · ${rules.affinities.find((a) => a.id === p.affinityId)?.name ?? p.affinityId}`}>
              <input value={p.name} onChange={(e) => setEdit({ ...edit, powers: edit.powers.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            </Field>
            <Field label="Description"><textarea value={p.description} onChange={(e) => setEdit({ ...edit, powers: edit.powers.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} /></Field>
          </div>
        ))}
        <div className="row">
          <input className="grow" placeholder="New power name" value={newPower.name} onChange={(e) => setNewPower({ ...newPower, name: e.target.value })} />
          <select className="grow" value={newPower.affinityId} onChange={(e) => setNewPower({ ...newPower, affinityId: e.target.value })}>
            <option value="">Affinity…</option>
            {edit.affinityIds.map((id) => <option key={id} value={id}>{rules.affinities.find((a) => a.id === id)?.name ?? id}</option>)}
          </select>
          <button className="small" disabled={!newPower.name.trim() || !newPower.affinityId} onClick={addPower}>Add</button>
        </div>
        <small>New powers start at {stageName(rules.masteryStages[0]!.id, rules)}. The DM promotes them.</small>
      </div>

      {view.isDm && (
        <div className="card stack">
          <h2>DM adjustments</h2>
          <Field label="Max HP adjustment"><Stepper label="max HP adjustment" value={edit.maxHpAdjustment} min={-100} max={500} onChange={(v) => setEdit({ ...edit, maxHpAdjustment: v })} /></Field>
          <Field label="RP bonus"><Stepper label="RP bonus" value={edit.rpBonus} min={-20} max={50} onChange={(v) => setEdit({ ...edit, rpBonus: v })} /></Field>
          <small>Promotions and evolutions are on the Magic tab.</small>
        </div>
      )}

      {view.isDm && (
        <div className="card stack">
          <h2>Mutations</h2>
          <small>Geld mutations and other permanent changes. Add one whenever it happens.</small>
          {edit.mutations.map((m, i) => {
            const setM = (patch: Partial<typeof m>) => setEdit({ ...edit, mutations: edit.mutations.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <div key={m.id} className="stack" style={{ borderTop: "1px solid var(--line)", paddingTop: "0.5rem" }}>
                <div className="row">
                  <input className="grow" value={m.name} aria-label="Mutation name" onChange={(e) => setM({ name: e.target.value })} />
                  <select value={m.origin} onChange={(e) => setM({ origin: e.target.value as "geld" | "other" })}>
                    <option value="geld">Geld</option><option value="other">Other</option>
                  </select>
                </div>
                <Field label="What it does"><textarea rows={2} value={m.description} onChange={(e) => setM({ description: e.target.value })} /></Field>
                <Field label="How it happened" hint="optional"><input value={m.acquired} onChange={(e) => setM({ acquired: e.target.value })} /></Field>
                <button className="small ghost danger" onClick={() => setEdit({ ...edit, mutations: edit.mutations.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            );
          })}
          <button className="small" onClick={() => setEdit({ ...edit, mutations: [...edit.mutations, { id: `mut-${Date.now().toString(36)}`, name: "New mutation", origin: "geld", description: "", acquired: "", traits: [] }] })}>
            + Add mutation
          </button>
        </div>
      )}

      <div style={{ height: "4rem" }} />
      <div className="sticky-actions">
        <button disabled={!dirty || busy} onClick={() => setEdit(view.character)}>Undo changes</button>
        <button className="primary" disabled={!dirty || busy || !edit.name.trim()} onClick={() => save(edit)}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

function LevelUp({ view, rules, busy, onLevelUp }: { view: CharacterView; rules: Ruleset; busy: boolean; onLevelUp: (c: Character) => void }) {
  const p = view.levelUp;
  const [mode, setMode] = useState<"average" | "roll">("average");
  const [roll, setRoll] = useState("");
  const [featId, setFeatId] = useState("");
  const [increases, setIncreases] = useState<Partial<Record<AbilityKey, number>>>({});
  const [skills, setSkills] = useState<string[]>([]);
  const idx = useMemo(() => rulesIndex(rules), [rules]);
  if (!p) return <div className="card"><h2>Level 20</h2><p className="muted">The highest level.</p></div>;

  const c = view.character;
  const faces = dieFaces(c.hitDie);
  const rollN = Number(roll);
  const slot = p.newFeatSlot;
  const feat = featId ? idx.feats.get(featId) : undefined;
  const featOptions = slot ? rules.feats.filter((f) => slot.allowed.includes(f.category)) : [];
  const incTotal = Object.values(increases).reduce((a, b) => a + (b ?? 0), 0);
  const featReady = !slot || (feat && (!feat.abilityIncrease || incTotal === feat.abilityIncrease.total) && (!feat.grants.skillChoices || skills.length === feat.grants.skillChoices.count));
  const ready = (mode === "average" || (rollN >= 1 && rollN <= faces)) && featReady;

  const apply = () => {
    const hpRolls = [...c.hpRolls];
    while (hpRolls.length < p.toLevel - 2) hpRolls.push(null);
    hpRolls[p.toLevel - 2] = mode === "roll" ? rollN : null;
    const levelFeats = slot && feat ? [...c.levelFeats, { level: p.toLevel, featId: feat.id, abilityIncreases: increases, skillChoices: skills }] : c.levelFeats;
    onLevelUp({ ...c, level: p.toLevel, hpRolls, levelFeats });
  };

  return (
    <details className="card">
      <summary>Level up to {p.toLevel}</summary>
      <div className="stack">
        <dl className="kv">
          <dt>RP</dt><dd>+{p.rpGain}</dd>
          <dt>Proficiency bonus</dt><dd>{signed(p.proficiencyBonus.from)} → {signed(p.proficiencyBonus.to)}</dd>
          {p.xpRequired !== null && <><dt>XP needed</dt><dd>{p.xpRequired.toLocaleString()}</dd></>}
        </dl>
        <Field label="Hit points">
          <Segmented value={mode} onChange={setMode} options={[{ value: "average", label: `Take ${p.hpGainAverage}` }, { value: "roll", label: `Roll ${c.hitDie}` }]} />
        </Field>
        {mode === "roll" && (
          <Field label={`Your ${c.hitDie} roll`} hint={`1–${faces}; Con and bonuses are added for you (${p.hpRollRange[0]}–${p.hpRollRange[1]} HP)`}>
            <input type="number" inputMode="numeric" min={1} max={faces} value={roll} onChange={(e) => setRoll(e.target.value)} />
          </Field>
        )}
        {slot && (
          <div className="stack">
            <Field label={slot.kind === "epic-boon" ? "Epic boon" : "Feat"} hint="a new feat slot at this level">
              <select value={featId} onChange={(e) => { setFeatId(e.target.value); setIncreases({}); setSkills([]); }}>
                <option value="">Choose…</option>
                {featOptions.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </Field>
            {feat && <p className="muted">{feat.summary}</p>}
            {feat?.abilityIncrease && (
              <Field label="Ability increases" hint={`${incTotal} of ${feat.abilityIncrease.total}, up to ${feat.abilityIncrease.maxPerAbility} each`}>
                {feat.abilityIncrease.options.map((k) => (
                  <div key={k} className="row spread">
                    <span>{ABILITY_NAMES[k]}</span>
                    <Stepper label={ABILITY_NAMES[k]} value={increases[k] ?? 0} min={0}
                      max={Math.min(feat.abilityIncrease!.maxPerAbility, (increases[k] ?? 0) + feat.abilityIncrease!.total - incTotal)}
                      onChange={(v) => setIncreases({ ...increases, [k]: v })} />
                  </div>
                ))}
              </Field>
            )}
            {feat?.grants.skillChoices && (
              <Field label="Skills" hint={`choose ${feat.grants.skillChoices.count}`}>
                <Chips options={(feat.grants.skillChoices.from ?? rules.skills.map((s) => s.id)).map((id) => ({ id, label: idx.skills.get(id)?.name ?? id }))}
                  selected={skills} max={feat.grants.skillChoices.count} onToggle={(id) => setSkills(skills.includes(id) ? skills.filter((x) => x !== id) : [...skills, id])} />
              </Field>
            )}
          </div>
        )}
        <button className="primary block" disabled={!ready || busy} onClick={apply}>Level up to {p.toLevel}</button>
      </div>
    </details>
  );
}

// ---- History & drafts ---------------------------------------------------------------------------------

function HistoryTab({ id }: { id: string }) {
  const { data, error } = useLoad(() => api.get<{ history: HistoryEntry[] }>(`/api/characters/${id}/history`), [id]);
  if (!data) return error ? <ErrorBanner error={error} /> : <Loading />;
  return (
    <div className="card">
      <ul className="list log">
        {data.history.map((h) => <li key={h.id}><small>{new Date(h.at).toLocaleString()}</small><br />{h.message}</li>)}
      </ul>
      {!data.history.length && <p className="muted">Nothing yet.</p>}
    </div>
  );
}

function DraftBanner({ draft, view, onDone, onError }: {
  draft: ConflictDraft;
  view: CharacterView;
  onDone: (v: CharacterView | null, message: string) => void;
  onError: (e: unknown) => void;
}) {
  const [busy, setBusy] = useState(false);
  const what = draft.kind === "ability" ? `your changes to the ability "${draft.payload?.name ?? "?"}"` : "your changes to this character";
  const reapply = async () => {
    if (!confirm("Re-apply your saved changes on top of the latest version? Anything the other person changed in the same places will be replaced by yours.")) return;
    setBusy(true);
    try {
      const v = draft.kind === "ability"
        ? await api.put<CharacterView>(`/api/characters/${view.id}/abilities/${draft.payload.id}`, { ability: draft.payload, version: view.version })
        : await api.put<CharacterView>(`/api/characters/${view.id}`, { character: draft.payload, version: view.version });
      await api.del(`/api/characters/${view.id}/drafts/${draft.id}`);
      onDone(v, "Your changes were re-applied.");
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  const discard = async () => {
    if (!confirm("Discard this draft? Your unsaved changes will be gone.")) return;
    setBusy(true);
    try {
      await api.del(`/api/characters/${view.id}/drafts/${draft.id}`);
      onDone(null, "Draft discarded.");
    } catch (e) { onError(e); } finally { setBusy(false); }
  };
  const download = () => {
    const blob = new Blob([JSON.stringify(draft.payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `mythos-draft-${draft.createdAt.slice(0, 16).replace(/[:T]/g, "-")}.json`;
    a.click();
  };
  return (
    <Banner kind="warn">
      <p><strong>Saved draft.</strong> Someone else saved while you were editing, so {what} from {new Date(draft.createdAt).toLocaleString()} were kept here instead of being lost.</p>
      <div className="row">
        <button className="small primary" disabled={busy} onClick={reapply}>Re-apply mine</button>
        <button className="small" disabled={busy} onClick={download}>Download</button>
        <button className="small ghost" disabled={busy} onClick={discard}>Discard</button>
      </div>
    </Banner>
  );
}
