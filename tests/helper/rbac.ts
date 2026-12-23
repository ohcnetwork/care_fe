import { ApiError, apiRequest } from "tests/helper/roleUser";

/**
 * Helpers for role (RBAC) tests.
 *
 * The role pickers list the newest roles first, and some specs count the
 * roles a context offers. So tests delete the custom roles they create.
 */

interface RoleSummary {
  id: string;
  name: string;
}

/** Deletes custom roles as the admin. Ignores roles that are already gone. */
export async function deleteRoles(ids: string[]): Promise<void> {
  for (const id of ids) {
    try {
      await apiRequest(`/api/v1/role/${id}/`, { method: "DELETE" });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
    }
  }
}

/** Deletes the custom roles with exactly these names (any letter case). */
export async function deleteRolesNamed(names: string[]): Promise<void> {
  for (const name of names) {
    const { results } = await apiRequest<{ results: RoleSummary[] }>(
      `/api/v1/role/?name=${encodeURIComponent(name)}&limit=100`,
    );
    await deleteRoles(
      results
        .filter((role) => role.name.toLowerCase() === name.toLowerCase())
        .map((role) => role.id),
    );
  }
}
