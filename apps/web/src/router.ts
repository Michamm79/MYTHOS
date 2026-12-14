// A tiny hash router: #/campaigns, #/campaign/<id>, #/campaign/<id>/new, #/character/<id>.
import { useEffect, useState } from "react";

export type Route =
  | { page: "campaigns" }
  | { page: "campaign"; id: string }
  | { page: "new-character"; campaignId: string }
  | { page: "character"; id: string; tab?: string };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "campaign" && parts[1] && parts[2] === "new") return { page: "new-character", campaignId: parts[1] };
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
