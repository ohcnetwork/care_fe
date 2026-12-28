import { callApi } from "@/Utils/request/query";
import type { WorkspaceRead } from "@/types/workspace/workspace";
import workspaceApi from "@/types/workspace/workspaceApi";

import {
  LEGACY_ENCOUNTER_CLASS_ATTRIBUTE,
  WORKSPACE_SCOPE_ALL,
  WORKSPACE_SCOPE_ATTRIBUTE,
} from "./workspacePreferences";

/** Saves the user's one workspace choice; null restores the standard screens. */
export async function saveWorkspaceChoice(
  choice: WorkspaceRead | null,
  accessibleIds: ReadonlySet<string>,
) {
  const savedDefaults = await callApi(workspaceApi.getUserDefaultAttributes, {
    silent: true,
  });
  // The API cannot delete a preference; an empty value makes a rule
  // inactive. Legacy per-class rules are retired so they cannot resurface.
  const cleared = new Map<string, string>();
  for (const { attribute, value, workspace } of savedDefaults.results) {
    if (!value || !accessibleIds.has(workspace.id)) continue;
    if (
      attribute === LEGACY_ENCOUNTER_CLASS_ATTRIBUTE ||
      (attribute === WORKSPACE_SCOPE_ATTRIBUTE && workspace.id !== choice?.id)
    )
      cleared.set(`${workspace.id}:${attribute}`, workspace.id);
  }
  for (const [key, id] of cleared) {
    await callApi(workspaceApi.setDefaultAttributes, {
      pathParams: { id },
      body: { attribute: key.slice(id.length + 1), value: "" },
      silent: true,
    });
  }
  if (choice) {
    await callApi(workspaceApi.setDefaultAttributes, {
      pathParams: { id: choice.id },
      body: {
        attribute: WORKSPACE_SCOPE_ATTRIBUTE,
        value: WORKSPACE_SCOPE_ALL,
      },
      silent: true,
    });
  }
}
