import { expect, type Page } from "@playwright/test";
import type { Coding } from "tests/helper/clinicalRecords";
import { apiRequest, createUserViaApi } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Shared setup and locators for the care team specs (add, modify, view).
 * Care teams are seeded with the endpoint the care team sheet saves with,
 * which replaces the whole team; the first member is the primary one.
 */

/** A care team member to seed: a user and their clinical role. */
export interface SeededMember {
  id: string;
  /** The name the app shows: first and last name. */
  name: string;
  role: Coding;
}

/**
 * The first `count` clinical roles of the practitioner role value set, each
 * different, in the order its search lists them.
 */
export async function practitionerRoles(count: number): Promise<Coding[]> {
  const { results } = await apiRequest<{ results: Coding[] }>(
    "/api/v1/valueset/expand_slug/",
    {
      body: {
        slug: "system-practitioner-role-code",
        facility: getFacilityId(),
        search: "",
        count,
      },
    },
  );
  expect(results.length, "practitioner roles").toBeGreaterThanOrEqual(count);
  return results
    .slice(0, count)
    .map(({ system, code, display }) => ({ system, code, display }));
}

/**
 * Creates `count` users with unique names, each with a different clinical
 * role, ready to seed with {@link setCareTeam}. They hold no facility role:
 * the care team endpoint takes any user.
 */
export async function careTeamMembers(count: number): Promise<SeededMember[]> {
  const roles = await practitionerRoles(count);
  const members: SeededMember[] = [];
  // One at a time: parallel creates have dropped connections to the backend.
  for (const role of roles) {
    const user = await createUserViaApi({ usernamePrefix: "e2e-care-team" });
    members.push({
      id: user.id,
      name: `${user.firstName} ${user.lastName}`,
      role,
    });
  }
  return members;
}

/** Replaces the encounter's care team, in this order, as the admin. */
export async function setCareTeam(
  encounterId: string,
  members: SeededMember[],
) {
  await apiRequest(`/api/v1/encounter/${encounterId}/set_care_team_members/`, {
    body: {
      members: members.map(({ id, role }) => ({ user_id: id, role })),
    },
  });
}

/** The care team of the encounter, in order, as the API returns it. */
export async function getCareTeam(encounterId: string) {
  const { care_team } = await apiRequest<{
    care_team: { member: { id: string }; role: Coding }[];
  }>(`/api/v1/encounter/${encounterId}/`);
  return care_team;
}

/** The care team sheet. Its title is View Care Team when it is read-only. */
export const careTeamSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Manage Care Team" });

/**
 * The care team card on the Details tab of the side panel: Manage Care Team
 * when the encounter can be changed, else View Care Team.
 */
export const careTeamCard = (
  page: Page,
  name: "Manage Care Team" | "View Care Team" = "Manage Care Team",
) => page.getByRole("region", { name, exact: true });

/** Opens the care team sheet with the pencil of the care team card. */
export async function openCareTeamSheetFromCard(page: Page) {
  await careTeamCard(page)
    .getByRole("button", { name: "Manage Care Team", exact: true })
    .click();
  await expect(careTeamSheet(page)).toBeVisible();
}

/** Escapes the text for a regular expression. */
export const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Matches text that holds these strings in this order. */
export const inOrder = (...parts: string[]) =>
  new RegExp(parts.map(escapeRegExp).join("[\\s\\S]*"));
