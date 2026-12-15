// A tiny hash router: #/campaigns, #/campaign/<id>[/new|/review|/rules], #/character/<id>[/<tab>],
// #/character/<id>/ability/<abilityId> and #/character/<id>/ability/new/<powerId>.
import { useEffect, useState } from "react";

export type Route =
  | { page: "campaigns" }
  | { page: "campaign"; id: string }
  | { page: "new-character"; campaignId: string }
  | { page: "character"; id: string; tab?: string }
  | { page: "ability"; characterId: string; abilityId: string; powerId?: string }
  | { page: "review"; campaignId: string }
  | { page: "rules"; campaignId: string };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "campaign" && parts[1] && parts[2] === "new") return { page: "new-character", campaignId: parts[1] };
  if (parts[0] === "campaign" && parts[1] && parts[2] === "review") return { page: "review", campaignId: parts[1] };
  if (parts[0] === "campaign" && parts[1] && parts[2] === "rules") return { page: "rules", campaignId: parts[1] };
  if (parts[0] === "character" && parts[1] && parts[2] === "ability" && parts[3])
    return { page: "ability", characterId: parts[1], abilityId: parts[3], powerId: parts[4] };
  if (parts[0] === "campaign" && parts[1]) return { page: "campaign", id: parts[1] };
  if (parts[0] === "character" && parts[1]) return { page: "character", id: parts[1], tab: parts[2] };
  return { page: "campaigns" };
}

export function href(route: Route): string {
  switch (route.page) {
    case "campaigns": return "#/campaigns";
    case "campaign": return `#/campaign/${encodeURIComponent(route.id)}`;
    case "new-character": return `#/campaign/${encodeURIComponent(route.campaignId)}/new`;
    case "character": return `#/character/${encodeURIComponent(route.id)}${route.tab ? `/${route.tab}` : ""}`;
    case "ability":
      return `#/character/${encodeURIComponent(route.characterId)}/ability/${encodeURIComponent(route.abilityId)}${route.powerId ? `/${encodeURIComponent(route.powerId)}` : ""}`;
    case "review": return `#/campaign/${encodeURIComponent(route.campaignId)}/review`;
    case "rules": return `#/campaign/${encodeURIComponent(route.campaignId)}/rules`;
  }
}

export const go = (route: Route) => { window.location.hash = href(route); };

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const on = () => { setRoute(parseRoute(window.location.hash)); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}
