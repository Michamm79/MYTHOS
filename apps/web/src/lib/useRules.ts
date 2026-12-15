import { api } from "../api";
import { useLoad } from "../components/ui";
import type { Ruleset } from "../types";

/** The campaign's rules (built-in plus anything the DM changed). */
export function useCampaignRules(campaignId: string | undefined) {
  return useLoad(
    () => (campaignId ? api.get<{ ruleset: Ruleset; custom: boolean }>(`/api/campaigns/${campaignId}/rules`) : Promise.resolve(null)),
    [campaignId],
  );
}
