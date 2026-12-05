import { type Browser, expect, test } from "@playwright/test";
import { createPatient } from "tests/helper/patient";
import {
  apiRequest,
  setOrganizationRole,
  userIdByUsername,
} from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

/**
 * The empty-state "Create Encounter" button must follow the
 * "can_create_encounter" permission.
 *
 * The Nurse role has the permission. The Staff role does not.
 * Both roles have "can_list_patients", so both see the encounters tab.
 *
 * The test creates a patient with no encounter, and gives both users a role
 * on the geo organization of the patient. This grants real object-level
 * permissions, so no request stub is necessary.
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
 * Give the user a role on the organization, so object permissions apply.
 * The helper is idempotent, because a test run can repeat on the same
 * database.
 */
async function assignOrganizationRole(
  organizationId: string,
  username: string,
  role: string,
) {
  await setOrganizationRole({
    userId: await userIdByUsername(username),
    role,
    organizationId,
  });
}

test.describe("Encounter history create button permission", () => {
  // Serial mode keeps both tests in one worker, so the shared setup runs once.
  test.describe.configure({ mode: "serial" });

  const facilityId = getFacilityId();
  let patientId: string;

  test.beforeAll(async () => {
    const geoOrganizationId = await getGeoOrganizationId();
    await assignOrganizationRole(geoOrganizationId, "care-nurse", "Nurse");
    await assignOrganizationRole(geoOrganizationId, "care-staff", "Staff");
    // A new patient has no encounter, so the empty state renders.
    patientId = await createPatient("Encounter Permission", geoOrganizationId);
  });

  /** Open the patient encounters tab as the given user. */
  async function openEncountersTab(browser: Browser, storageState: string) {
    const context = await browser.newContext({ storageState });
    const page = await context.newPage();
    await page.goto(`/facility/${facilityId}/patient/${patientId}/encounters`);
    return { context, page };
  }

  test("shows the create encounter button for a nurse", async ({ browser }) => {
    const { context, page } = await openEncountersTab(
      browser,
      "tests/.auth/nurse.json",
    );

    await expect(page.getByText("No active encounters found")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create Encounter" }),
    ).toBeVisible();

    await context.close();
  });

  test("hides the create encounter button for staff", async ({ browser }) => {
    const { context, page } = await openEncountersTab(
      browser,
      "tests/.auth/staff.json",
    );

    await expect(page.getByText("No active encounters found")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create Encounter" }),
    ).toHaveCount(0);

    await context.close();
  });
});
