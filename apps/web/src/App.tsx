import { useEffect, useState } from "react";
import { api } from "./api";
import { href, useRoute } from "./router";
import type { User } from "./types";
import { Loading } from "./components/ui";
import { Login } from "./pages/Login";
import { Campaigns } from "./pages/Campaigns";
import { Campaign } from "./pages/Campaign";
import { NewCharacter } from "./pages/NewCharacter";
import { CharacterPage } from "./pages/Character";
import { AbilityPage } from "./pages/Ability";
import { ReviewPage } from "./pages/Review";
import { RulesPage } from "./pages/Rules";

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const route = useRoute();

  useEffect(() => {
    api.get<{ user: User | null }>("/api/auth/me").then((r) => setUser(r.user), () => setUser(null));
  }, []);

  const signOut = async () => {
    await api.post("/api/auth/logout").catch(() => {});
    setUser(null);
    window.location.hash = "";
  };

  if (user === undefined) return <main className="page"><Loading /></main>;
  if (!user) return <Login onSignedIn={setUser} />;

  return (
    <>
      <header className="topbar">
        <a className="brand" href={href({ page: "campaigns" })}>MYTHOS</a>
        <span className="spacer" />
        <span className="muted">{user.username}</span>
        <button className="small ghost" onClick={signOut}>Sign out</button>
      </header>
      <main className="page">
        {route.page === "campaigns" && <Campaigns />}
        {route.page === "campaign" && <Campaign id={route.id} user={user} />}
        {route.page === "new-character" && <NewCharacter campaignId={route.campaignId} />}
        {route.page === "character" && <CharacterPage id={route.id} tab={route.tab} />}
        {route.page === "ability" && <AbilityPage key={route.abilityId} characterId={route.characterId} abilityId={route.abilityId} powerId={route.powerId} />}
        {route.page === "review" && <ReviewPage campaignId={route.campaignId} />}
        {route.page === "rules" && <RulesPage campaignId={route.campaignId} />}
      </main>
    </>
  );
}
