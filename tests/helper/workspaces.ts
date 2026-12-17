/**
 * Workspaces against the real backend: API seeding as the admin, the user's
 * saved workspace choice, and the encounter header's workspace picker.
 *
 * The workspace choice is saved for the user and applies to every encounter
 * and clinical history screen the user opens. Choose workspaces only as a
 * disposable user (`tests/helper/roleUser.ts`) and clear the choice in
 * `finally` with {@link clearWorkspaceChoice}.
 */
import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import { ApiError, apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

export type WorkspaceStatus = "active" | "draft" | "archived";

export interface SeededWorkspace {
  id: string;
  name: string;
  description: string;
  status: WorkspaceStatus;
  template: Record<string, unknown>;
}

/** A one-tab encounter layout (plus Medications) with a unique tab title and key. */
export function customTabTemplate(
  title = `Rounds ${faker.string.alphanumeric(6)}`,
  key = `rounds_${faker.string.alphanumeric(6).toLowerCase()}`,
) {
  return {
    title,
    key,
    template: {
      schema_version: 2,
      pages: [
        {
          key,
          kind: "custom",
          title,
          icon: "stethoscope",
          columns: [
            { span: 8, widgets: [{ type: "symptoms" }, { type: "diagnosis" }] },
            { span: 4, widgets: [{ type: "allergies" }] },
          ],
        },
        { key: "medicines", kind: "system" },
      ],
    },
  };
}

/** Creates a facility workspace through the API, as the admin. */
export async function createFacilityWorkspace({
  name = `E2E workspace ${faker.string.alphanumeric(8)}`,
  description = "",
  status = "active",
  template = {},
  facilityId = getFacilityId(),
}: {
  name?: string;
  description?: string;
  status?: WorkspaceStatus;
  template?: Record<string, unknown>;
  facilityId?: string;
} = {}): Promise<SeededWorkspace> {
  return apiRequest<SeededWorkspace>("/api/v1/workspace/", {
    body: {
      name,
      description,
      status,
      template,
      auth_context: "facility",
      facility: facilityId,
      inherited: false,
    },
  });
}

/** Replaces the departments a facility workspace is shared with, as the admin. */
export async function setWorkspaceDepartments(
  workspaceId: string,
  departmentIds: string[],
): Promise<void> {
  await apiRequest(
    `/api/v1/workspace/${workspaceId}/set_facility_organizations/`,
    { body: { facility_organizations: departmentIds } },
  );
}

/** The ids of the departments a facility workspace is shared with. */
export async function workspaceDepartmentIds(
  workspaceId: string,
): Promise<string[]> {
  const { results } = await apiRequest<{ results: { id: string }[] }>(
    `/api/v1/workspace/${workspaceId}/get_facility_organizations/`,
  );
  return results.map(({ id }) => id);
}

/** Reads a workspace as the admin; `undefined` once it is deleted. */
export async function findWorkspace(
  workspaceId: string,
): Promise<SeededWorkspace | undefined> {
  try {
    return await apiRequest<SeededWorkspace>(
      `/api/v1/workspace/${workspaceId}/`,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
}

/** The facility's workspaces whose name contains `name`, read as the admin. */
export async function facilityWorkspacesNamed(
  name: string,
  facilityId = getFacilityId(),
): Promise<SeededWorkspace[]> {
  const { results } = await apiRequest<{ results: SeededWorkspace[] }>(
    `/api/v1/workspace/?facility=${facilityId}&name=${encodeURIComponent(name)}&limit=100`,
  );
  return results;
}

/** Deletes a workspace as the admin; does nothing if it is already gone. */
export async function deleteWorkspace(workspaceId: string): Promise<void> {
  try {
    await apiRequest(`/api/v1/workspace/${workspaceId}/`, {
      method: "DELETE",
    });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
}

export interface WorkspaceDefault {
  attribute: string | null;
  value: string | null;
  workspace: { id: string; name: string };
}

/** The saved workspace choices of the user whose API headers are given. */
export async function workspaceDefaults(
  headers: Record<string, string>,
): Promise<WorkspaceDefault[]> {
  const { results } = await apiRequest<{ results: WorkspaceDefault[] }>(
    "/api/v1/workspace/get_user_default_attributes/",
    { headers },
  );
  return results;
}

/**
 * Clears the user's choice of this workspace, as the picker's reset does
 * (the API cannot delete a choice; an empty value makes it inactive). Does
 * nothing if the workspace is gone or no longer visible to the user.
 */
export async function clearWorkspaceChoice(
  headers: Record<string, string>,
  workspaceId: string,
): Promise<void> {
  try {
    await apiRequest(
      `/api/v1/workspace/${workspaceId}/set_default_attributes/`,
      { body: { attribute: "scope", value: "" }, headers },
    );
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
}

export function encounterUpdatesPath(
  patientId: string,
  encounterId: string,
  facilityId = getFacilityId(),
) {
  return `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`;
}

/** The encounter header's workspace button: "Workspace: <current name>". */
export function workspaceHeader(page: Page): Locator {
  return page.getByRole("button", { name: /^Workspace: / });
}

/** Opens the encounter header's workspace picker and returns it. */
export async function openWorkspacePicker(page: Page): Promise<Locator> {
  const header = workspaceHeader(page);
  await expect(header).not.toHaveAttribute("aria-busy", "true");
  await header.click();
  const picker = page.getByRole("dialog", { name: "Workspace", exact: true });
  await expect(picker).toBeVisible();
  return picker;
}

/** Narrows the open picker to `name` and returns the matching options. */
export async function searchWorkspacePicker(
  picker: Locator,
  name: string,
): Promise<Locator> {
  await picker
    .getByRole("combobox", { name: "Search workspaces by name", exact: true })
    .fill(name);
  return picker.getByRole("option").filter({ hasText: name });
}
