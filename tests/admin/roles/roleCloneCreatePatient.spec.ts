import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createDepartment, createFacility } from "tests/helper/facilitySeed";
import {
  fillAdditionalDetails,
  fillBasicInfo,
  fillDateOfBirth,
  generatePatientData,
  submitRegistration,
} from "tests/helper/patientForm";
import { deleteRolesNamed } from "tests/helper/rbac";
import {
  createRoleUser,
  newSignedInPage,
  rolePermissionSlugs,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// A Volunteer can only look patients up. A clone of Volunteer with Can
// Create Patient registers them. The users hold their roles in a department
// of a facility of the spec's own.

/** The card of the role with exactly this name. */
function roleCard(page: Page, name: string) {
  return page
    .locator("div")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .filter({ hasText: / permissions$/ })
    .last();
}

const addNewPatient = (page: Page) =>
  page.getByRole("link", { name: /Add New Patient/ });

async function openPatientSearch(page: Page, facilityId: string) {
  await page.goto(`/facility/${facilityId}/patients`);
  await expect(
    page.getByRole("heading", { name: "Search patients", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Search patients", exact: true }),
  ).toBeEditable();
}

test.describe("A Volunteer clone that can create patients", () => {
  test("registers patients, while the built-in Volunteer gets no Add New Patient", async ({
    page,
    browser,
    request,
  }) => {
    test.slow();
    const cloneName = `E2E Volunteer Registrar ${faker.string.alphanumeric(8)}`;
    const volunteerPermissions = (await rolePermissionSlugs("Volunteer"))
      .length;
    const facility = await createFacility(request);
    const department = await createDepartment(request, facility.id);

    try {
      await test.step("Clone Volunteer with only the Facility context and Can Create Patient", async () => {
        await page.goto("/admin/rbac/roles");
        await page
          .getByRole("textbox", { name: "Search Roles" })
          .fill("Volunteer");
        await roleCard(page, "Volunteer")
          .getByRole("button", { name: "Actions", exact: true })
          .click();
        await page.getByRole("menuitem", { name: "Clone" }).click();
        const sheet = page.getByRole("dialog", { name: "Add Role" });
        await expect(sheet.getByPlaceholder("Enter role name")).toHaveValue(
          "Volunteer (Copy)",
        );
        await sheet.getByPlaceholder("Enter role name").fill(cloneName);
        for (const context of ["Government Organization", "Responsibility"]) {
          await sheet
            .getByRole("checkbox", { name: context, exact: true })
            .setChecked(false);
        }
        await expect(
          sheet.getByRole("checkbox", { name: "Facility", exact: true }),
        ).toBeChecked();
        await sheet
          .getByPlaceholder("Search permissions")
          .fill("Can Create Patient");
        const createPatient = sheet.getByRole("checkbox", {
          name: "Can Create Patient",
          exact: true,
        });
        await expect(createPatient).not.toBeChecked();
        await createPatient.check();
        await expect(
          sheet.getByText(`${volunteerPermissions + 1} Selected`, {
            exact: true,
          }),
        ).toBeVisible();
        await sheet.getByRole("button", { name: "Create Role" }).click();
        await expectToast(page, "Role created successfully");
        await expect(sheet).toBeHidden();
      });

      await test.step("The clone has Volunteer's permissions and Can Create Patient", async () => {
        const slugs = await rolePermissionSlugs(cloneName, "FACILITY");
        expect(slugs).toContain("can_create_patient");
        expect(slugs).toEqual(
          expect.arrayContaining(await rolePermissionSlugs("Volunteer")),
        );
      });

      await test.step("A user linked to a department with the clone registers a patient", async () => {
        const registrar = await createRoleUser({
          role: cloneName,
          facilityId: facility.id,
          facilityOrganizationId: department.id,
        });
        const signedIn = await newSignedInPage(browser, registrar);
        try {
          const userPage = signedIn.page;
          await openPatientSearch(userPage, facility.id);
          await expect(addNewPatient(userPage)).toBeVisible();
          await addNewPatient(userPage).click();
          await expect(
            userPage.getByRole("heading", { name: "Register New Patient" }),
          ).toBeVisible();
          const data = generatePatientData();
          await fillBasicInfo(userPage, data);
          await fillDateOfBirth(userPage, data.dateOfBirth);
          await fillAdditionalDetails(userPage, data);
          await submitRegistration(userPage);
          await expect(userPage).toHaveURL(/\/patients\/home\?/);
        } finally {
          await signedIn.context.close();
        }
      });

      await test.step("A user with the built-in Volunteer role gets no Add New Patient", async () => {
        const volunteer = await createRoleUser({
          role: "Volunteer",
          facilityId: facility.id,
          facilityOrganizationId: department.id,
        });
        const signedIn = await newSignedInPage(browser, volunteer);
        try {
          await openPatientSearch(signedIn.page, facility.id);
          await expect(
            signedIn.page.getByText(
              "Search for existing patients using their phone number",
              { exact: true },
            ),
          ).toBeVisible();
          await expect(addNewPatient(signedIn.page)).toHaveCount(0);
        } finally {
          await signedIn.context.close();
        }
      });
    } finally {
      await deleteRolesNamed([cloneName]);
    }
  });
});
