import { useState, type FormEvent } from "react";
import { api } from "../api";
import { href } from "../router";
import type { CampaignDetail, User } from "../types";
import { Banner, ErrorBanner, Field, Loading, useLoad, useToast } from "../components/ui";

export function Campaign({ id, user }: { id: string; user: User }) {
  const { data, error, loading, reload, setData } = useLoad(() => api.get<CampaignDetail>(`/api/campaigns/${id}`), [id]);
  const toast = useToast();
  const [affinity, setAffinity] = useState({ name: "", description: "" });

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBanner error={error} />;
  const { campaign, members, characters } = data;
  const isDm = campaign.role === "dm";
  const mine = characters.filter((c) => c.mine);
  const others = characters.filter((c) => !c.mine);
  const ownerName = (uid: string) => members.find((m) => m.userId === uid)?.username ?? "someone";

  const newCode = async () => {
    try {
      const r = await api.post<{ joinCode: string }>(`/api/campaigns/${id}/join-code`);
      setData({ ...data, campaign: { ...campaign, joinCode: r.joinCode } });
      toast.show("good", "New join code made. The old one no longer works.");
    } catch (e) { toast.show("error", (e as Error).message); }
  };
  const proposeAffinity = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post(`/api/campaigns/${id}/affinities`, affinity);
      setAffinity({ name: "", description: "" });
      toast.show("good", isDm ? "Affinity added." : "Sent to the DM for approval. You can already pick it while you build your character.");
      void reload();
    } catch (err) { toast.show("error", (err as Error).message); }
  };

  const CharacterList = ({ list, showOwner }: { list: CampaignDetail["characters"]; showOwner?: boolean }) => (
    <ul className="list">
      {list.map((c) => (
        <li key={c.id}>
          <a className="list-link chev" href={href({ page: "character", id: c.id })}>
            <span className="grow">
              <strong>{c.name}</strong> <span className="muted">· level {c.level}</span>
              <br />
              <small>
                {showOwner ? `${ownerName(c.ownerId)} · ` : ""}
                {c.powers.map((p) => `${p.name} (${p.stage})`).join(", ") || "No powers yet"}
              </small>
            </span>
            {c.errors > 0 && <span className="badge rejected">{c.errors} to fix</span>}
            {c.pendingAbilities > 0 && <span className="badge pending">{c.pendingAbilities} pending</span>}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="stack">
      <div>
        <a href={href({ page: "campaigns" })}>‹ Campaigns</a>
        <h1>{campaign.name}</h1>
        <span className={`badge ${isDm ? "dm" : ""}`}>{isDm ? "You're the DM" : "Player"}</span>
      </div>

      {isDm && campaign.joinCode && (
        <div className="card">
          <div className="row spread">
            <div>
              <small>Join code for players</small>
              <div style={{ fontSize: "1.6rem", fontWeight: 700, letterSpacing: "0.15em" }}>{campaign.joinCode}</div>
            </div>
            <button className="small" onClick={newCode}>New code</button>
          </div>
        </div>
      )}

      <div className="card tight">
        <div className="row spread"><h2>{isDm ? "Your characters" : "My characters"}</h2></div>
        {mine.length ? <CharacterList list={mine} /> : <p className="muted">No characters yet.</p>}
        <a className="button primary block" href={href({ page: "new-character", campaignId: id })}>+ New character</a>
      </div>

      {others.length > 0 && (
        <div className="card tight">
          <h2>{isDm ? "Players' characters" : "Others in the campaign"}</h2>
          <CharacterList list={others} showOwner />
        </div>
      )}

      {isDm && (
        <div className="card stack">
          <h2>DM tools</h2>
          {characters.some((c) => c.pendingAbilities > 0) && <Banner kind="info">Some abilities are waiting for your review.</Banner>}
          <div className="grid-2">
            <a className="button" href={href({ page: "review", campaignId: id })}>
              Review queue{characters.reduce((n, c) => n + c.pendingAbilities, 0) ? ` (${characters.reduce((n, c) => n + c.pendingAbilities, 0)})` : ""}
            </a>
            <a className="button" href={href({ page: "rules", campaignId: id })}>Rules{campaign.customRules ? " (edited)" : ""}</a>
          </div>
        </div>
      )}

      <div className="card">
        <h2>Members</h2>
        <ul className="list">
          {members.map((m) => (
            <li key={m.userId} className="row spread" style={{ padding: "0.5rem 0" }}>
              <span>{m.username}{m.userId === user.id ? " (you)" : ""}</span>
              <span className={`badge ${m.role === "dm" ? "dm" : ""}`}>{m.role === "dm" ? "DM" : "Player"}</span>
            </li>
          ))}
        </ul>
      </div>

      <details className="card">
        <summary>{isDm ? "Add an affinity" : "Propose a new affinity"}</summary>
        <form className="stack" onSubmit={proposeAffinity}>
          <p className="muted">{isDm ? "Adds a new kind of magic to this campaign." : "Suggest a kind of magic that isn't on the list. The DM approves it."}</p>
          <Field label="Name"><input value={affinity.name} onChange={(e) => setAffinity({ ...affinity, name: e.target.value })} placeholder="e.g. Insects" /></Field>
          <Field label="What it covers"><textarea value={affinity.description} onChange={(e) => setAffinity({ ...affinity, description: e.target.value })} /></Field>
          <button className="block" disabled={affinity.name.trim().length < 2}>{isDm ? "Add" : "Send to the DM"}</button>
        </form>
      </details>
      {toast.node}
    </div>
  );
}
