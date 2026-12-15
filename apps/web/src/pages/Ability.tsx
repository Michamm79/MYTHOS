// One ability: describe it, let the AI propose numbers, adjust them, then save or send to the DM.
// The DM reviews here too. The engine in the browser previews every check; the server repeats it.
import { useMemo, useState } from "react";
import type { Ability } from "@mythos/rules-data";
import { checkAbility, stageName, type Adjustment, type Issue } from "@mythos/engine";
import { ApiError, api } from "../api";
import { go, href } from "../router";
import type { CharacterView } from "../types";
import { AbilityView, AdjustmentList, NumbersEditor } from "../components/AbilityParts";
import { Banner, ErrorBanner, Field, IssueList, Loading, useLoad, useToast } from "../components/ui";
import { useCampaignRules } from "../lib/useRules";

interface Proposal {
  ability: Ability;
  adjustments: Adjustment[];
  issues: Issue[];
  questionsForPlayer: string[];
  notesForDm: string[];
  source: string;
}

export function AbilityPage({ characterId, abilityId, powerId: powerParam }: { characterId: string; abilityId: string; powerId?: string }) {
  const { data: view, setData: setView, error, reload } = useLoad(() => api.get<CharacterView>(`/api/characters/${characterId}`), [characterId]);
  const rulesLoad = useCampaignRules(view?.campaignId);
  const config = useLoad(() => api.get<{ interpreter: string }>("/api/config"), []);
  const helper = config.data?.interpreter ?? "The helper";
  const offline = /offline/i.test(helper);
  const rules = rulesLoad.data?.ruleset;
  const toast = useToast();

  const isNew = abilityId === "new";
  const saved = !isNew ? view?.character.abilities.find((a) => a.id === abilityId) : undefined;
  const [working, setWorking] = useState<Ability | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [form, setForm] = useState<{ powerId: string; description: string; look: string; expectedResult: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [describeOpen, setDescribeOpen] = useState(false);
  const [note, setNote] = useState("");

  const ability = working ?? saved ?? null;
  const power = view?.character.powers.find((p) => p.id === (ability?.powerId ?? form?.powerId ?? powerParam));
  const check = useMemo(() => {
    if (!view || !rules || !ability || !power) return null;
    try {
      return checkAbility(ability, { character: view.character, power, rules, library: view.character.abilities });
    } catch {
      return null;
    }
  }, [view, rules, ability, power]);

  if (!view || !rules) return error ? <ErrorBanner error={error} /> : <Loading />;
  if (!isNew && !saved) return <Banner kind="error">That ability no longer exists. <a href={href({ page: "character", id: characterId, tab: "magic" })}>Back to Magic</a></Banner>;

  const f = form ?? {
    powerId: saved?.powerId ?? powerParam ?? view.character.powers[0]?.id ?? "",
    description: saved?.description ?? "",
    look: saved?.look ?? "",
    expectedResult: saved?.expectedResult ?? "",
  };
  const setF = (patch: Partial<typeof f>) => setForm({ ...f, ...patch });
  const growing = !!saved?.pendingGrowth;
  const dirty = working !== null;

  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.code === "conflict") {
      toast.show("warn", e.message);
      void reload();
    } else toast.show("error", (e as Error).message);
  };

  const propose = async () => {
    setBusy("propose");
    try {
      const r = await api.post<Proposal>(`/api/characters/${characterId}/abilities/propose`, {
        powerId: f.powerId, description: f.description, look: f.look || undefined, expectedResult: f.expectedResult || undefined,
        growAbilityId: saved?.id,
      });
      setProposal(r);
      // Keep the saved id and status bookkeeping; the AI only proposes content.
      setWorking({ ...r.ability, status: saved?.status ?? "draft", pendingGrowth: saved?.pendingGrowth ?? false });
      setEditing(false);
      setDescribeOpen(false);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const save = async (submit: boolean) => {
    if (!ability) return;
    setBusy(submit ? "submit" : "save");
    try {
      const v = await api.put<CharacterView>(`/api/characters/${characterId}/abilities/${ability.id}`, { ability, version: view.version, submit });
      setView(v);
      setWorking(null);
      setProposal(null);
      toast.show("good", view.isDm ? "Saved." : submit ? "Sent to the DM for review." : "Saved as a private draft.");
      if (isNew) go({ page: "ability", characterId, abilityId: ability.id });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const review = async (decision: "approve" | "reject", force = false) => {
    if (!ability) return;
    setBusy(decision);
    try {
      const v = await api.post<CharacterView>(`/api/characters/${characterId}/abilities/${ability.id}/review`, {
        decision, note: note || undefined, force, ability: dirty ? ability : undefined,
      });
      setView(v);
      setWorking(null);
      setProposal(null);
      setNote("");
      toast.show("good", decision === "approve" ? "Approved. It can be used now." : "Sent back to the player.");
    } catch (e) {
      if (e instanceof ApiError && e.code === "has-errors") {
        if (confirm(`${e.message}\n\nApprove anyway?`)) { setBusy(null); return review(decision, true); }
      } else fail(e);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!saved || !confirm(`Delete ${saved.name}? This can't be undone.`)) return;
    setBusy("delete");
    try {
      await api.del(`/api/characters/${characterId}/abilities/${saved.id}`);
      go({ page: "character", id: characterId, tab: "magic" });
    } catch (e) {
      fail(e);
      setBusy(null);
    }
  };

  const powers = view.character.powers;
  const canDescribe = view.canEdit && f.powerId && f.description.trim().length >= 3;

  return (
    <div className="stack">
      <div>
        <a href={href({ page: "character", id: characterId, tab: "magic" })}>‹ {view.character.name}</a>
        <h1>{isNew ? "New ability" : saved!.name}</h1>
        {power && <div className="muted">{power.name} · {stageName(power.masteryStage, rules)}</div>}
      </div>

      {!powers.length && <Banner kind="warn">Add a power first (Edit tab). Abilities belong to a power.</Banner>}
      {growing && (
        <Banner kind="info">
          <strong>Ready to grow.</strong> {power?.name} evolved. Describe how this ability changes; the new limits are higher. The DM approves the result.
        </Banner>
      )}
      {saved?.status === "rejected" && <Banner kind="warn">The DM sent this back. Check the History tab for their note, change it, and send it again.</Banner>}

      {view.canEdit && (isNew || growing || describeOpen) && (
        <div className="card stack">
          <h2>{growing ? "How does it grow?" : isNew ? "Describe it" : "Describe it again"}</h2>
          {isNew && powers.length > 1 && (
            <Field label="Power">
              <select value={f.powerId} onChange={(e) => setF({ powerId: e.target.value })}>
                {powers.map((p) => <option key={p.id} value={p.id}>{p.name} ({stageName(p.masteryStage, rules)})</option>)}
              </select>
            </Field>
          )}
          <Field label="What does it do?" hint="your own words; anything goes">
            <textarea rows={4} value={f.description} onChange={(e) => setF({ description: e.target.value })}
              placeholder="e.g. I wrap my fist in fire and punch hard enough to knock them back." />
          </Field>
          <Field label="What does it look like?" hint="optional">
            <textarea rows={2} value={f.look} onChange={(e) => setF({ look: e.target.value })} />
          </Field>
          <Field label="What should happen?" hint="optional">
            <textarea rows={2} value={f.expectedResult} onChange={(e) => setF({ expectedResult: e.target.value })} />
          </Field>
          <button className="primary block" disabled={!canDescribe || busy !== null} onClick={propose}>
            {busy === "propose" ? (offline ? "Building…" : "Thinking… (this can take a minute)") : ability ? "Ask again" : "Build it"}
          </button>
          <small>
            {offline ? "The offline helper (no AI) reads your words and drafts numbers" : "The AI drafts numbers"}, then the rules cap them for {power ? stageName(power.masteryStage, rules) : "this stage"}.
            They decide how strong, never what kind of thing.{offline ? " If the draft misses something, use Adjust numbers." : ""}
          </small>
        </div>
      )}

      {proposal && (
        <div className="stack">
          {proposal.questionsForPlayer.length > 0 && (
            <Banner kind="info"><strong>Questions for you</strong><ul className="issues">{proposal.questionsForPlayer.map((q, i) => <li key={i}>{q}</li>)}</ul></Banner>
          )}
          <AdjustmentList adjustments={proposal.adjustments} title="The rules changed some numbers to fit this stage:" />
          {view.isDm && proposal.notesForDm.length > 0 && (
            <Banner kind="info"><strong>Notes for the DM</strong><ul className="issues">{proposal.notesForDm.map((q, i) => <li key={i}>{q}</li>)}</ul></Banner>
          )}
          <small className="muted">Proposed by: {proposal.source}</small>
        </div>
      )}

      {ability && (
        <div className="card">
          {editing && view.canEdit
            ? <NumbersEditor ability={ability} rules={rules} check={check} isDm={view.isDm} onChange={setWorking} />
            : <AbilityView ability={ability} rules={rules} check={check} />}
          {!editing && check && <IssueList issues={check.issues} />}
          {!editing && check && <AdjustmentList adjustments={check.adjustments} title="On save, these will be adjusted to fit the rules:" />}
        </div>
      )}

      {ability && view.canEdit && (
        <div className="stack">
          <div className="grid-2">
            <button disabled={busy !== null} onClick={() => setEditing(!editing)}>{editing ? "Done adjusting" : "Adjust numbers"}</button>
            {!isNew && !growing && <button disabled={busy !== null} onClick={() => setDescribeOpen(!describeOpen)}>{describeOpen ? "Hide description" : "Describe again"}</button>}
          </div>
          {dirty && <button className="ghost" disabled={busy !== null} onClick={() => { setWorking(null); setProposal(null); setEditing(false); }}>Undo changes</button>}
        </div>
      )}

      {ability && view.isDm && (
        <div className="card stack">
          <h2>DM review</h2>
          <Field label="Note to the player" hint="optional, saved in History"><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="grid-2">
            <button className="danger" disabled={busy !== null || isNew} onClick={() => review("reject")}>Send back</button>
            <button className="primary" disabled={busy !== null || isNew} onClick={() => review("approve")}>{busy === "approve" ? "Approving…" : dirty ? "Approve with my changes" : "Approve"}</button>
          </div>
          {isNew && <small>Save it first, then approve.</small>}
        </div>
      )}

      {ability && view.canEdit && (
        <>
          <div style={{ height: "4rem" }} />
          <div className="sticky-actions">
            {view.isDm ? (
              <button className="primary" disabled={busy !== null || (!dirty && !isNew)} onClick={() => save(false)}>{busy === "save" ? "Saving…" : "Save"}</button>
            ) : (
              <>
                <button disabled={busy !== null || (!dirty && !isNew)} onClick={() => save(false)}>{busy === "save" ? "Saving…" : "Save draft"}</button>
                <button className="primary" disabled={busy !== null || (!dirty && saved?.status === "pending")} onClick={() => save(true)}>{busy === "submit" ? "Sending…" : "Send to DM"}</button>
              </>
            )}
          </div>
        </>
      )}

      {saved && view.canEdit && <button className="ghost danger" disabled={busy !== null} onClick={remove}>Delete ability</button>}
      {toast.node}
    </div>
  );
}
