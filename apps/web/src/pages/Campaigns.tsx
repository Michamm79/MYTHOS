import { useState, type FormEvent } from "react";
import { api } from "../api";
import { go, href } from "../router";
import type { CampaignSummary } from "../types";
import { ErrorBanner, Field, Loading, useLoad } from "../components/ui";

export function Campaigns() {
  const { data, error, loading } = useLoad(() => api.get<{ campaigns: CampaignSummary[] }>("/api/campaigns"), []);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [actionError, setActionError] = useState<unknown>(null);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    try {
      const r = await api.post<{ campaign: CampaignSummary }>("/api/campaigns", { name });
      go({ page: "campaign", id: r.campaign.id });
    } catch (err) { setActionError(err); }
  };
  const join = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    try {
      const r = await api.post<{ campaign: CampaignSummary }>("/api/campaigns/join", { code });
      go({ page: "campaign", id: r.campaign.id });
    } catch (err) { setActionError(err); }
  };

  return (
    <div className="stack">
      <h1>Your campaigns</h1>
      <ErrorBanner error={error} />
      {loading && !data ? <Loading /> : (
        <div className="card tight">
          {data?.campaigns.length ? (
            <ul className="list">
              {data.campaigns.map((c) => (
                <li key={c.id}>
                  <a className="list-link chev" href={href({ page: "campaign", id: c.id })}>
                    <span className="grow"><strong>{c.name}</strong></span>
                    <span className={`badge ${c.role === "dm" ? "dm" : ""}`}>{c.role === "dm" ? "DM" : "Player"}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : <p className="muted">You're not in any campaign yet. Join one with the code from your DM, or start your own.</p>}
        </div>
      )}
      <ErrorBanner error={actionError} />
      <form className="card stack" onSubmit={join}>
        <h2>Join a campaign</h2>
        <Field label="Join code" hint="from your DM">
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" placeholder="e.g. QBDACHP6" />
        </Field>
        <button className="primary block" disabled={code.trim().length < 4}>Join</button>
      </form>
      <form className="card stack" onSubmit={create}>
        <h2>Start a campaign</h2>
        <p className="muted">You'll be its DM.</p>
        <Field label="Campaign name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Enchala" /></Field>
        <button className="block" disabled={!name.trim()}>Create campaign</button>
      </form>
    </div>
  );
}
