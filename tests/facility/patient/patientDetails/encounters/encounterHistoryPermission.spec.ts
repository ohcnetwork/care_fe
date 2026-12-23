import { type Browser, expect, test } from "@playwright/test";
import { createPatient } from "tests/helper/patient";
import {
  apiRequest,
  createRoleUser,
  newSignedInPage,
  type RoleUser,
  setOrganizationRole,
} from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

/**
 * The empty-state "Create Encounter" button must follow the
 * "can_create_encounter" permission.
 *
 * The Nurse role has the permission. The Staff role does not.
 * Both roles have "can_list_patients", so both see the encounters tab.
 *
 * The test creates a patient with no encounter, and a Nurse and a Staff of
 * its own (like care-nurse and care-staff, members of the facility's
 * Administration), each also holding the role on the geo organization of the
 * patient. This grants real object-level permissions, so no request stub is
 * necessary.
 */

/** The first government organization, where new test patients also go. */
async function getGeoOrganizationId(): Promise<string> {
  const { results } = await apiRequest<{ results: { id: string }[] }>(
    "/api/v1/organization/?org_type=govt&limit=1",
  );
  const id = results[0]?.id;
  if (!id) throw new Error("No govt organization found");
  return id;
}

/**
 * A user of its own with the role in the facility's Administration and on
 * the organization, so object permissions apply.
 */
async function createOrganizationUser(organizationId: string, role: string) {
  const user = await createRoleUser({ role });
  await setOrganizationRole({ userId: user.id, role, organizationId });
  return user;
}

test.describe("Encounter history create button permission", () => {
  // Serial mode keeps both tests in one worker, so the shared setup runs once.
  test.describe.configure({ mode: "serial" });

  const facilityId = getFacilityId();
  let patientId: string;
  let nurse: RoleUser;
  let staff: RoleUser;

  test.beforeAll(async () => {
    const geoOrganizationId = await getGeoOrganizationId();
    nurse = await createOrganizationUser(geoOrganizationId, "Nurse");
    staff = await createOrganizationUser(geoOrganizationId, "Staff");
    // A new patient has no encounter, so the empty state renders.
    patientId = await createPatient("Encounter Permission", geoOrganizationId);
  });

  /** Open the patient encounters tab as the given user. */
  async function openEncountersTab(browser: Browser, user: RoleUser) {
    const { context, page } = await newSignedInPage(browser, user);
    await page.goto(`/facility/${facilityId}/patient/${patientId}/encounters`);
    return { context, page };
  }

  test("shows the create encounter button for a nurse", async ({ browser }) => {
    const { context, page } = await openEncountersTab(browser, nurse);

    await expect(page.getByText("No active encounters found")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create Encounter" }),
    ).toBeVisible();

    await context.close();
  });

  test("hides the create encounter button for staff", async ({ browser }) => {
    const { context, page } = await openEncountersTab(browser, staff);

    await expect(page.getByText("No active encounters found")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create Encounter" }),
    ).toHaveCount(0);

    await context.close();
  });
});
