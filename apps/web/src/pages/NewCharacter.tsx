// Character creation, one step at a time. The rules engine runs in the browser to check each step
// as the player goes; the server checks everything again when the character is saved.
import { useMemo, useState, type ReactNode } from "react";
import { ABILITY_KEYS, type AbilityKey, type Die, type Ruleset } from "@mythos/rules-data";
import {
  abilityModifier,
  deriveCharacterSheet,
  dieFaces,
  finalAbilityScores,
  maxResonance,
  pointBuyCost,
  rulesIndex,
  skillPickCount,
} from "@mythos/engine";
import { api } from "../api";
import { go, href } from "../router";
import type { CharacterView } from "../types";
import { Banner, Chips, ErrorBanner, Field, IssueList, Loading, Segmented, Stepper, signed, useLoad } from "../components/ui";
import {
  ABILITY_NAMES,
  asCharacter,
  draftIssues,
  evenSpread,
  fixedSkills,
  increasePattern,
  newDraft,
  setPlusTwoPlusOne,
  slugify,
  standardArrayAssignment,
  stepForIssue,
  type Draft,
  type StepId,
} from "../lib/builder";

const STEPS: { id: StepId; title: string }[] = [
  { id: "basics", title: "Name" },
  { id: "species", title: "Species" },
  { id: "background", title: "Background" },
  { id: "scores", title: "Ability scores" },
  { id: "body", title: "Hit die" },
  { id: "proficiencies", title: "Saves & skills" },
  { id: "magic", title: "Magic" },
  { id: "review", title: "Review" },
];

export function NewCharacter({ campaignId }: { campaignId: string }) {
  const { data, error } = useLoad(() => api.get<{ ruleset: Ruleset }>(`/api/campaigns/${campaignId}/rules`), [campaignId]);
  if (!data) return error ? <ErrorBanner error={error} /> : <Loading />;
  return <Wizard campaignId={campaignId} rules={data.ruleset} />;
}

function Wizard({ campaignId, rules }: { campaignId: string; rules: Ruleset }) {
  const [draft, setDraft] = useState<Draft>(() => newDraft(rules));
  const [step, setStep] = useState(0);
  const [power, setPower] = useState({ name: "", affinityId: "" });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const withPower = useMemo<Draft>(() => {
    if (!power.name.trim() || !power.affinityId) return draft;
    return { ...draft, powers: [{ id: slugify(power.name, "power"), name: power.name.trim(), affinityId: power.affinityId, description: "", masteryStage: rules.masteryStages[0]!.id, evolutionTrack: [], evolutionsApplied: 0, evolutionLog: [], narrativeCues: [], traits: [] }] };
  }, [draft, power, rules]);
  const issues = useMemo(() => draftIssues(withPower, rules), [withPower, rules]);
  const current = STEPS[step]!;
  const stepIssues = issues.filter((i) => stepForIssue(i) === current.id && (current.id !== "magic" || i.code !== "affinity.none" || draft.affinityIds.length === 0));
  const blocking = (id: StepId) => issues.some((i) => i.severity === "error" && stepForIssue(i) === id);

  const create = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const v = await api.post<CharacterView>(`/api/campaigns/${campaignId}/characters`, { character: { ...withPower, name: withPower.name.trim() } });
      go({ page: "character", id: v.id });
    } catch (e) {
      setSaveError(e);
      setSaving(false);
    }
  };

  const body: Record<StepId, ReactNode> = {
    basics: (
      <div className="stack">
        <Field label="Character name"><input value={draft.name} onChange={(e) => update({ name: e.target.value })} autoFocus /></Field>
        <Field label="Notes" hint="optional: concept, look, backstory"><textarea value={draft.notes} onChange={(e) => update({ notes: e.target.value })} /></Field>
        <p className="muted">There are no classes in MYTHOS. Your species, background, scores and magic make the character.</p>
      </div>
    ),
    species: <SpeciesStep draft={draft} rules={rules} update={update} />,
    background: <BackgroundStep draft={draft} rules={rules} update={update} />,
    scores: <ScoresStep draft={draft} rules={rules} update={update} />,
    body: <HitDieStep draft={draft} rules={rules} update={update} />,
    proficiencies: <ProficiencyStep draft={draft} rules={rules} update={update} />,
    magic: <MagicStep draft={draft} rules={rules} update={update} power={power} setPower={setPower} campaignId={campaignId} />,
    review: <Review draft={withPower} rules={rules} issues={issues} />,
  };

  return (
    <div className="stack">
      <a href={href({ page: "campaign", id: campaignId })}>‹ Cancel</a>
      <div className="progress" aria-hidden>{STEPS.map((s, i) => <span key={s.id} className={i <= step ? "done" : ""} />)}</div>
      <small>Step {step + 1} of {STEPS.length}</small>
      <h1>{current.title}</h1>
      {body[current.id]}
      {current.id !== "review" && <IssueList issues={stepIssues} />}
      <ErrorBanner error={saveError} />
      <div style={{ height: "4rem" }} />
      <div className="sticky-actions">
        <button disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
        {current.id === "review" ? (
          <button className="primary" disabled={saving || !draft.name.trim() || issues.some((i) => i.severity === "error")} onClick={create}>
            {saving ? "Saving…" : "Create character"}
          </button>
        ) : (
          <button className="primary" disabled={(current.id === "basics" && !draft.name.trim()) || blocking(current.id)} onClick={() => setStep(step + 1)}>Next</button>
        )}
      </div>
    </div>
  );
}

type StepProps = { draft: Draft; rules: Ruleset; update: (p: Partial<Draft>) => void };

function SpeciesStep({ draft, rules, update }: StepProps) {
  const idx = rulesIndex(rules);
  const species = idx.species.get(draft.speciesId)!;
  const choose = (id: string) => {
    const s = idx.species.get(id)!;
    update({ speciesId: id, size: s.sizes.length === 1 ? s.sizes[0] : undefined, speciesSkillChoices: [], speciesOriginFeat: undefined });
  };
  const skillChoice = species.grants.skillChoices;
  const originFeats = rules.feats.filter((f) => f.category === "origin");
  const pickedFeat = draft.speciesOriginFeat ? idx.feats.get(draft.speciesOriginFeat.featId) : undefined;
  return (
    <div className="stack">
      <Field label="Species">
        <select value={draft.speciesId} onChange={(e) => choose(e.target.value)}>
          {rules.species.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <div className="card tight">
        <p className="muted">Speed {species.speed} ft{species.darkvision ? ` · darkvision ${species.darkvision} ft` : ""}{species.grants.hpPerLevel ? ` · +${species.grants.hpPerLevel} HP per level` : ""}</p>
        <ul className="issues">{species.traits.map((t) => <li key={t.name}><span><strong>{t.name}.</strong> {t.summary}</span></li>)}</ul>
      </div>
      {species.sizes.length > 1 && (
        <Field label="Size">
          <Segmented value={draft.size ?? ("" as never)} onChange={(v) => update({ size: v })} options={species.sizes.map((s) => ({ value: s, label: s }))} />
        </Field>
      )}
      {skillChoice && (
        <Field label={`${species.name} skill`} hint={`choose ${skillChoice.count}`}>
          <Chips
            options={(skillChoice.from ?? rules.skills.map((s) => s.id)).map((id) => ({ id, label: idx.skills.get(id)?.name ?? id }))}
            selected={draft.speciesSkillChoices}
            max={skillChoice.count}
            onToggle={(id) => update({ speciesSkillChoices: toggle(draft.speciesSkillChoices, id) })}
          />
        </Field>
      )}
      {species.grants.originFeatChoice && (
        <Field label="Extra origin feat">
          <select value={draft.speciesOriginFeat?.featId ?? ""} onChange={(e) => update({ speciesOriginFeat: e.target.value ? { featId: e.target.value, abilityIncreases: {}, skillChoices: [] } : undefined })}>
            <option value="">Choose a feat…</option>
            {originFeats.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          {pickedFeat && <p className="muted" style={{ marginTop: "0.5rem" }}>{pickedFeat.summary}</p>}
          {pickedFeat?.grants.skillChoices && draft.speciesOriginFeat && (
            <Chips
              options={rules.skills.map((s) => ({ id: s.id, label: s.name }))}
              selected={draft.speciesOriginFeat.skillChoices}
              max={pickedFeat.grants.skillChoices.count}
              onToggle={(id) => update({ speciesOriginFeat: { ...draft.speciesOriginFeat!, skillChoices: toggle(draft.speciesOriginFeat!.skillChoices, id) } })}
            />
          )}
        </Field>
      )}
    </div>
  );
}

function BackgroundStep({ draft, rules, update }: StepProps) {
  const idx = rulesIndex(rules);
  const bg = idx.backgrounds.get(draft.backgroundId)!;
  const feat = idx.feats.get(bg.originFeat);
  const pattern = increasePattern(draft.backgroundIncreases);
  const two = (Object.entries(draft.backgroundIncreases).find(([, v]) => v === 2)?.[0] ?? "") as AbilityKey | "";
  const one = (Object.entries(draft.backgroundIncreases).find(([, v]) => v === 1)?.[0] ?? "") as AbilityKey | "";
  const opts = bg.abilityOptions;
  return (
    <div className="stack">
      <Field label="Background">
        <select value={draft.backgroundId} onChange={(e) => update({ backgroundId: e.target.value, backgroundIncreases: {}, backgroundFeat: { abilityIncreases: {}, skillChoices: [] } })}>
          {rules.backgrounds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </Field>
      <div className="card tight">
        <p><strong>Skills:</strong> {bg.grants.skills.map((s) => idx.skills.get(s)?.name ?? s).join(", ") || "none"}{bg.tool ? ` · Tool: ${bg.tool}` : ""}</p>
        {feat && <p><strong>Origin feat: {feat.name}.</strong> {feat.summary}</p>}
      </div>
      <Field label="Ability score increases" hint={`from ${opts.map((k) => ABILITY_NAMES[k]).join(", ")}`}>
        <Segmented value={pattern} onChange={(v) => update({ backgroundIncreases: v === "1-1-1" ? evenSpread(opts) : {} })}
          options={[{ value: "2-1", label: "+2 and +1" }, { value: "1-1-1", label: "+1 to all three" }]} />
      </Field>
      {pattern === "2-1" && (
        <div className="grid-2">
          <Field label="+2 to">
            <select value={two} onChange={(e) => update({ backgroundIncreases: setPlusTwoPlusOne(opts, e.target.value as AbilityKey, (one || opts.find((k) => k !== e.target.value)!) as AbilityKey) })}>
              <option value="">Choose…</option>
              {opts.map((k) => <option key={k} value={k}>{ABILITY_NAMES[k]}</option>)}
            </select>
          </Field>
          <Field label="+1 to">
            <select value={one} disabled={!two} onChange={(e) => update({ backgroundIncreases: setPlusTwoPlusOne(opts, two as AbilityKey, e.target.value as AbilityKey) })}>
              <option value="">Choose…</option>
              {opts.filter((k) => k !== two).map((k) => <option key={k} value={k}>{ABILITY_NAMES[k]}</option>)}
            </select>
          </Field>
        </div>
      )}
      {feat?.grants.skillChoices && (
        <Field label={`${feat.name}: skills`} hint={`choose ${feat.grants.skillChoices.count}`}>
          <Chips options={rules.skills.map((s) => ({ id: s.id, label: s.name }))} selected={draft.backgroundFeat.skillChoices} max={feat.grants.skillChoices.count}
            onToggle={(id) => update({ backgroundFeat: { ...draft.backgroundFeat, skillChoices: toggle(draft.backgroundFeat.skillChoices, id) } })} />
        </Field>
      )}
    </div>
  );
}

function ScoresStep({ draft, rules, update }: StepProps) {
  const c = rules.creation;
  const method = draft.abilityScoreMethod;
  const setMethod = (m: Draft["abilityScoreMethod"]) => {
    const base = m === "point-buy" ? 8 : m === "standard-array" ? 0 : 10;
    update({ abilityScoreMethod: m, baseScores: Object.fromEntries(ABILITY_KEYS.map((k) => [k, base])) as Draft["baseScores"] });
  };
  const assigned = standardArrayAssignment(draft, rules);
  const remaining = [...c.standardArray];
  ABILITY_KEYS.forEach((k) => { const v = assigned[k]; if (v !== null) remaining.splice(remaining.indexOf(v), 1); });
  const spent = pointBuyCost(draft.baseScores, rules);
  const final = finalAbilityScores(asCharacter(draft), rules).scores;
  const setScore = (k: AbilityKey, v: number) => update({ baseScores: { ...draft.baseScores, [k]: v } });
  const buyable = Object.keys(c.pointBuy.costs).map(Number);

  return (
    <div className="stack">
      <Field label="Method">
        <select value={method} onChange={(e) => setMethod(e.target.value as Draft["abilityScoreMethod"])}>
          <option value="standard-array">Standard array ({c.standardArray.join(", ")})</option>
          <option value="point-buy">Point buy ({c.pointBuy.budget} points)</option>
          <option value="rolled">Rolled at the table</option>
          <option value="manual">Set by the DM</option>
        </select>
      </Field>
      {method === "point-buy" && <Banner kind={spent === c.pointBuy.budget ? "good" : "info"}>Points spent: {spent ?? "?"} of {c.pointBuy.budget}</Banner>}
      {method === "standard-array" && remaining.length > 0 && <p className="muted">Still to place: {remaining.join(", ")}</p>}
      <div className="card tight">
        {ABILITY_KEYS.map((k) => (
          <div key={k} className="row spread" style={{ padding: "0.4rem 0", borderBottom: "1px solid var(--line)" }}>
            <div className="grow">
              <strong>{ABILITY_NAMES[k]}</strong>
              <br />
              <small>{method === "standard-array" && assigned[k] === null ? "Not placed yet" : `Final ${final[k]} (${signed(abilityModifier(final[k]))})`}</small>
            </div>
            {method === "standard-array" ? (
              <select style={{ width: "6rem" }} value={assigned[k] ?? ""} onChange={(e) => setScore(k, e.target.value ? Number(e.target.value) : 0)}>
                <option value="">—</option>
                {[...new Set([...(assigned[k] !== null ? [assigned[k]!] : []), ...remaining])].sort((a, b) => b - a).map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            ) : method === "point-buy" ? (
              <Stepper label={ABILITY_NAMES[k]} value={draft.baseScores[k]} min={Math.min(...buyable)} max={Math.max(...buyable)} onChange={(v) => setScore(k, v)} />
            ) : (
              <input style={{ width: "5rem" }} type="number" inputMode="numeric" value={draft.baseScores[k] || ""} onChange={(e) => setScore(k, Number(e.target.value) || 0)} />
            )}
          </div>
        ))}
      </div>
      <p className="muted">Final scores include your background{draft.speciesOriginFeat ? " and feat" : ""} increases.</p>
    </div>
  );
}

function HitDieStep({ draft, rules, update }: StepProps) {
  const ch = asCharacter(draft);
  const con = abilityModifier(finalAbilityScores(ch, rules).scores.con);
  return (
    <div className="stack">
      <p className="muted">Your body's resilience. Bigger dice mean more HP; smaller dice give more Resonance (RP) and skills.</p>
      {rules.hitDice.map((h) => {
        const faces = dieFaces(h.die);
        const rp = maxResonance({ ...ch, hitDie: h.die as Die }, rules);
        const rp10 = maxResonance({ ...ch, hitDie: h.die as Die, level: 10 }, rules);
        const perks = [
          h.perks.rpBonus ? `+${h.perks.rpBonus} RP${h.perks.rpEveryLevels ? `, +1 more every ${h.perks.rpEveryLevels} levels` : ""}` : "",
          h.perks.extraSkillChoices ? `+${h.perks.extraSkillChoices} skill` : "",
        ].filter(Boolean);
        const on = draft.hitDie === h.die;
        return (
          <button key={h.die} type="button" className={`card ${on ? "" : "ghost"}`} aria-pressed={on} onClick={() => update({ hitDie: h.die as Die })}
            style={{ display: "block", width: "100%", textAlign: "left", borderColor: on ? "var(--accent)" : undefined }}>
            <div className="row spread"><h3>{h.die} · {h.label}</h3>{on && <span className="badge dm">Chosen</span>}</div>
            <div className="muted">Level 1 HP {Math.max(1, faces + con)} · RP {rp.max} (level 10: {rp10.max})</div>
            <div>{perks.join(" · ") || "No extra perks"}</div>
          </button>
        );
      })}
    </div>
  );
}

function ProficiencyStep({ draft, rules, update }: StepProps) {
  const picks = skillPickCount(asCharacter(draft), rules);
  const fixed = fixedSkills(draft, rules);
  return (
    <div className="stack">
      <Field label="Saving throws" hint={`choose ${rules.creation.savingThrowPicks}`}>
        <Chips options={ABILITY_KEYS.map((k) => ({ id: k, label: ABILITY_NAMES[k] }))} selected={draft.savingThrowProficiencies} max={rules.creation.savingThrowPicks}
          onToggle={(id) => update({ savingThrowProficiencies: toggle(draft.savingThrowProficiencies, id as AbilityKey) })} />
      </Field>
      <Field label="Skills" hint={`choose ${picks}; ✓ = already known`}>
        <Chips options={rules.skills.map((s) => ({ id: s.id, label: s.name }))} selected={draft.skillProficiencies} max={picks} locked={fixed}
          onToggle={(id) => update({ skillProficiencies: toggle(draft.skillProficiencies, id) })} />
      </Field>
      <small>{draft.skillProficiencies.length} of {picks} chosen</small>
    </div>
  );
}

function MagicStep({ draft, rules, update, power, setPower, campaignId }: StepProps & {
  power: { name: string; affinityId: string };
  setPower: (p: { name: string; affinityId: string }) => void;
  campaignId: string;
}) {
  const groups = [
    { id: "elemental", label: "Elemental" },
    { id: "other", label: "Other" },
    { id: "unclassified", label: "Unclassified" },
    { id: "custom", label: "This campaign" },
  ];
  return (
    <div className="stack">
      <Field label="Affinities" hint="the kinds of magic you can draw on">
        <div className="stack">
          {groups.map((g) => {
            const list = rules.affinities.filter((a) => a.group === g.id);
            if (!list.length) return null;
            return (
              <div key={g.id}>
                <small>{g.label}</small>
                <Chips options={list.map((a) => ({ id: a.id, label: `${a.name}${a.status === "pending" ? " (pending)" : ""}` }))} selected={draft.affinityIds}
                  onToggle={(id) => {
                    const next = toggle(draft.affinityIds, id);
                    update({ affinityIds: next });
                    if (power.affinityId && !next.includes(power.affinityId)) setPower({ ...power, affinityId: "" });
                  }} />
              </div>
            );
          })}
        </div>
      </Field>
      <p className="muted">Don't see yours? <a href={href({ page: "campaign", id: campaignId })}>Propose a new affinity</a> to the DM.</p>
      <label className="check"><input type="checkbox" checked={draft.academyGear} onChange={(e) => update({ academyGear: e.target.checked })} /> Uses Academy gear</label>
      <small>With gear: a bonus to your ability rolls and wider buffs. Without: freedom, but abilities reach slightly less far.</small>
      <div className="card stack">
        <h3>First power <span className="muted">(optional)</span></h3>
        <p className="muted">Your magical source. It starts at Novice; you'll create abilities for it next.</p>
        <Field label="Power name"><input value={power.name} onChange={(e) => setPower({ ...power, name: e.target.value })} placeholder="e.g. Ember Heart" /></Field>
        <Field label="Affinity">
          <select value={power.affinityId} onChange={(e) => setPower({ ...power, affinityId: e.target.value })} disabled={!draft.affinityIds.length}>
            <option value="">{draft.affinityIds.length ? "Choose…" : "Pick an affinity above first"}</option>
            {draft.affinityIds.map((id) => <option key={id} value={id}>{rules.affinities.find((a) => a.id === id)?.name ?? id}</option>)}
          </select>
        </Field>
      </div>
    </div>
  );
}

function Review({ draft, rules, issues }: { draft: Draft; rules: Ruleset; issues: ReturnType<typeof draftIssues> }) {
  const sheet = deriveCharacterSheet(asCharacter(draft), rules);
  const idx = rulesIndex(rules);
  return (
    <div className="stack">
      {issues.some((i) => i.severity === "error") ? <Banner kind="warn">A few things still need fixing:</Banner> : <Banner kind="good">Everything checks out.</Banner>}
      <IssueList issues={issues} />
      <div className="card">
        <h2>{draft.name || "Unnamed"}</h2>
        <p className="muted">{idx.species.get(draft.speciesId)?.name} · {idx.backgrounds.get(draft.backgroundId)?.name} · {draft.hitDie}</p>
        <div className="grid-3">
          <div className="stat"><div className="label">HP</div><div className="big">{sheet.hitPoints.max}</div></div>
          <div className="stat"><div className="label">RP</div><div className="big">{sheet.resonance.max}</div></div>
          <div className="stat"><div className="label">AC</div><div className="big">{sheet.armorClass}</div></div>
        </div>
        <div className="grid-3 wide-6" style={{ marginTop: "0.5rem" }}>
          {ABILITY_KEYS.map((k) => (
            <div key={k} className="stat"><div className="label">{k}</div><div className="big">{sheet.abilityScores[k]}</div><div className="sub">{signed(sheet.abilityModifiers[k])}</div></div>
          ))}
        </div>
        <p style={{ marginTop: "0.75rem" }}>
          <strong>Skills:</strong> {sheet.skills.filter((s) => s.proficient).map((s) => s.name).join(", ") || "none"}
          <br />
          <strong>Feats:</strong> {sheet.feats.map((f) => f.name).join(", ") || "none"}
          <br />
          <strong>Magic:</strong> {draft.affinityIds.map((id) => rules.affinities.find((a) => a.id === id)?.name ?? id).join(", ") || "no affinities"}
          {draft.powers[0] ? ` · Power: ${draft.powers[0].name}` : ""}
        </p>
      </div>
    </div>
  );
}

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}
