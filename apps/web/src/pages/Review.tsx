// The DM's queue: abilities waiting for approval, abilities ready to grow after an evolution,
// and affinities players proposed.
import { useState } from "react";
import type { AffinityDef, Ability } from "@mythos/rules-data";
import type { Adjustment, Issue } from "@mythos/engine";
import { api } from "../api";
import { href } from "../router";
import { Banner, ErrorBanner, IssueList, Loading, useLoad, useToast } from "../components/ui";
import { costText } from "../lib/abilityText";

interface QueueItem {
  characterId: string;
  characterName: string;
  ability: Ability;
  powerName: string | null;
  stage: string | null;
  reason: "submitted" | "ready-to-grow";
  issues: Issue[];
  adjustments: Adjustment[];
}

export function ReviewPage({ campaignId }: { campaignId: string }) {
  const { data, error, reload } = useLoad(
    () => api.get<{ abilities: QueueItem[]; affinities: AffinityDef[] }>(`/api/campaigns/${campaignId}/review`),
    [campaignId],
  );
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!data) return error ? <ErrorBanner error={error} /> : <Loading />;

  const affinity = async (a: AffinityDef, approve: boolean) => {
    if (!approve && !confirm(`Remove the proposed ${a.name} affinity?`)) return;
    setBusy(true);
    try {
      if (approve) await api.post(`/api/campaigns/${campaignId}/affinities/${a.id}/approve`);
      else await api.del(`/api/campaigns/${campaignId}/affinities/${a.id}`);
      toast.show("good", approve ? `${a.name} approved.` : `${a.name} removed.`);
      await reload();
    } catch (e) {
      toast.show("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submitted = data.abilities.filter((i) => i.reason === "submitted");
  const growing = data.abilities.filter((i) => i.reason === "ready-to-grow");
  const empty = !data.abilities.length && !data.affinities.length;

  return (
    <div className="stack">
      <div>
        <a href={href({ page: "campaign", id: campaignId })}>‹ Campaign</a>
        <h1>Review</h1>
      </div>
      {empty && <Banner kind="good">Nothing waiting. All caught up.</Banner>}

      {submitted.length > 0 && <h2>Abilities to approve ({submitted.length})</h2>}
      {submitted.map((i) => <QueueCard key={i.characterId + i.ability.id} item={i} />)}

      {growing.length > 0 && <h2>Ready to grow ({growing.length})</h2>}
      {growing.length > 0 && <p className="muted">These powers evolved. The player re-describes each ability; until then it keeps working as it was.</p>}
      {growing.map((i) => <QueueCard key={i.characterId + i.ability.id} item={i} />)}

      {data.affinities.length > 0 && <h2>Proposed affinities</h2>}
      {data.affinities.map((a) => (
        <div key={a.id} className="card stack">
          <div className="row spread"><strong>{a.name}</strong><small>by {a.proposedBy ?? "a player"}</small></div>
          {a.description && <p>{a.description}</p>}
          <div className="grid-2">
            <button className="danger" disabled={busy} onClick={() => affinity(a, false)}>Remove</button>
            <button className="primary" disabled={busy} onClick={() => affinity(a, true)}>Approve</button>
          </div>
        </div>
      ))}
      {toast.node}
    </div>
  );
}

function QueueCard({ item }: { item: QueueItem }) {
  const errors = item.issues.filter((i) => i.severity === "error").length;
  return (
    <a className="card stack" style={{ textDecoration: "none", color: "inherit" }}
      href={href({ page: "ability", characterId: item.characterId, abilityId: item.ability.id })}>
      <div className="row spread">
        <strong>{item.ability.name}</strong>
        <span className={`badge ${errors ? "rejected" : item.reason === "submitted" ? "pending" : "approved"}`}>
          {errors ? `${errors} problem${errors === 1 ? "" : "s"}` : item.reason === "submitted" ? "waiting" : "can grow"}
        </span>
      </div>
      <small>{item.characterName} · {item.powerName ?? "?"}{item.stage ? ` · ${item.stage}` : ""} · {costText(item.ability)}</small>
      {item.ability.description && <p className="muted" style={{ margin: 0 }}>“{item.ability.description.slice(0, 160)}{item.ability.description.length > 160 ? "…" : ""}”</p>}
      {item.adjustments.length > 0 && <small>{item.adjustments.length} number{item.adjustments.length === 1 ? "" : "s"} will be capped to fit the rules.</small>}
      <IssueList issues={item.issues.filter((i) => i.severity === "error")} />
    </a>
  );
}
