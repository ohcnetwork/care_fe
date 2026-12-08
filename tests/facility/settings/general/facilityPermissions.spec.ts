import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import {
  ApiError,
  apiLogin,
  apiRequest,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

// Flows: "Update facility details" and "Delete a facility"
// (flows/facility/facility/), against the real backend. The General page
// shows Configurations (Edit Facility Details, and Delete Facility for a
// superuser only) and the cover photo button only to a user whose role in the
// root department holds "Can Update on Facility": Facility Admin,
// Administrator and Staff. The fixture users hold their roles in the fixture
// facility's Administration. These tests only look at the fixture facility;
// the one that saves uses a facility it creates.

/** The fixture facility's name, as the admin reads it. */
async function fixtureFacilityName(): Promise<string> {
  return (
    await apiRequest<{ name: string }>(`/api/v1/facility/${getFacilityId()}/`)
  ).name;
}

const configurations = (page: Page) =>
  page.getByRole("button", { name: "Configurations", exact: true });

const coverButton = (page: Page) =>
  page.getByRole("button", { name: /^(Add cover photo|Edit Cover Photo)$/ });

async function openGeneral(page: Page, facilityId: string, name: string) {
  await page.goto(`/facility/${facilityId}/settings/general`);
  await expect(
    page.getByRole("heading", { level: 2, name, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Facility details" }),
  ).toBeVisible();
}

/**
 * Configurations offers Edit Facility Details (its form filled with the
 * facility's `name`) but not Delete Facility.
 */
async function expectEditWithoutDelete(page: Page, name: string) {
  await configurations(page).click();
  const menu = page.getByRole("menu", { name: "Configurations" });
  await expect(
    menu.getByRole("menuitem", { name: "Edit Facility Details" }),
  ).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Delete Facility" }),
  ).toHaveCount(0);

  await menu.getByRole("menuitem", { name: "Edit Facility Details" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Facility" });
  await expect(dialog).toContainText(
    "Update the details of the existing facility.",
  );
  await expect(
    dialog.getByRole("textbox", { name: "Facility Name" }),
  ).toHaveValue(name);
  await expect(
    dialog.getByRole("button", { name: "Update Facility" }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
}

for (const [role, storageState] of [
  ["facility admin", "tests/.auth/facilityAdmin.json"],
  ["staff user", "tests/.auth/staff.json"],
] as const) {
  test.describe(`Facility General page as a ${role}`, () => {
    test.use({ storageState });

    test(`a ${role} can edit but not delete the facility`, async ({ page }) => {
      const name = await fixtureFacilityName();
      await openGeneral(page, getFacilityId(), name);
      await expect(coverButton(page)).toBeVisible();
      await expectEditWithoutDelete(page, name);
    });
  });
}

test.describe("Facility General page as a nurse", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse sees the details but cannot change them", async ({ page }) => {
    await openGeneral(page, getFacilityId(), await fixtureFacilityName());
    await expect(configurations(page)).toHaveCount(0);
    await expect(coverButton(page)).toHaveCount(0);
  });
});

test.describe("Facility details saved by a staff member", () => {
  test("a staff member's change is saved", async ({ browser, request }) => {
    const facility = await createFacility(request);
    const staff = await createRoleUser({
      role: "Staff",
      facilityId: facility.id,
    });
    const address = faker.location.streetAddress();
    const { context, page } = await newSignedInPage(browser, staff);
    try {
      await openGeneral(page, facility.id, facility.name);
      await configurations(page).click();
      await page
        .getByRole("menuitem", { name: "Edit Facility Details" })
        .click();
      const dialog = page.getByRole("dialog", { name: "Edit Facility" });
      await dialog.getByRole("textbox", { name: "Address" }).fill(address);
      await dialog.getByRole("button", { name: "Update Facility" }).click();
      await expectToast(page, "Facility updated successfully");
      await expect(dialog).toBeHidden();
      await page.reload();
      await expect(
        page
          .getByRole("region", { name: "Facility details" })
          .getByText(address),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });
});

test.describe("Facility permissions in the backend", () => {
  test("refuses a nurse's update and a facility admin's delete", async ({
    request,
  }) => {
    const facility = await createFacility(request);
    const nurse = await createRoleUser({
      role: "Nurse",
      facilityId: facility.id,
    });
    const facilityAdmin = await createRoleUser({
      role: "Facility Admin",
      facilityId: facility.id,
    });
    const saved = await apiRequest<{
      name: string;
      description: string;
      facility_type: string;
      address: string;
      pincode: number;
      phone_number: string;
      features: number[];
      is_public: boolean;
      geo_organization: { id: string };
    }>(`/api/v1/facility/${facility.id}/`);

    const refusal = async (call: Promise<unknown>) => {
      const error = await call.then(
        () => undefined,
        (reason: unknown) => reason,
      );
      expect(error).toBeInstanceOf(ApiError);
      return error as ApiError;
    };

    // Nurse does not hold "Can Update on Facility".
    const update = await refusal(
      apiRequest(`/api/v1/facility/${facility.id}/`, {
        method: "PUT",
        headers: (await apiLogin(nurse)).headers,
        body: {
          name: saved.name,
          description: "A nurse's change",
          facility_type: saved.facility_type,
          address: saved.address,
          pincode: saved.pincode,
          phone_number: saved.phone_number,
          features: saved.features,
          is_public: saved.is_public,
          geo_organization: saved.geo_organization.id,
        },
      }),
    );
    expect(update.status).toBe(403);

    // Only a superuser may delete a facility.
    const removal = await refusal(
      apiRequest(`/api/v1/facility/${facility.id}/`, {
        method: "DELETE",
        headers: (await apiLogin(facilityAdmin)).headers,
      }),
    );
    expect(removal.status).toBe(403);
    expect(removal.body).toContain("Only Super Admins can delete Facilities");

    const after = await apiRequest<{ description: string }>(
      `/api/v1/facility/${facility.id}/`,
    );
    expect(after.description).toBe(saved.description);
  });
});
