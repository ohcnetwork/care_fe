import {
  HISTORY_PAGE_KEYS,
  hasHistoryPages,
} from "@/types/workspace/encounterWorkspace";
import type { WorkspaceRead } from "@/types/workspace/workspace";

import { parseEncounterWorkspace } from "./parseEncounterWorkspace";
import { useEncounterWorkspaces } from "./useEncounterWorkspaces";

/** The workspace's first history tab, else the standard Responses tab. */
export function historyEntryTab(workspace?: WorkspaceRead | null) {
  if (!workspace || !hasHistoryPages(workspace.template)) return "responses";
  const { pages } = parseEncounterWorkspace(
    workspace.template,
    HISTORY_PAGE_KEYS,
    "patient_history",
  );
  return pages.find((page) => !page.hidden)?.key ?? "responses";
}

export function useClinicalHistoryEntryTab() {
  // Clinical history resolves its layout without the encounter class.
  const { defaults, list, workspace } = useEncounterWorkspaces();
  return {
    tab: historyEntryTab(workspace),
    isLoading: defaults.isLoading || list.isLoading,
  };
}
