import { expect, type Page, test } from "@playwright/test";
import {
  createArea,
  governmentOrganizationIdByName,
  testDistrict,
} from "tests/helper/governmentOrganization";
import { createTestPatient } from "tests/helper/patient";
import { getPatient } from "tests/helper/patientSeed";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";

// A district's Staff member, with no facility role, works with the patients
// of the district (and its areas) from the organization's Patients tab.

const nameSearch = (page: Page) =>
  page.getByRole("textbox", { name: "Search by patient name" });
const patientRows = (page: Page) =>
  page.getByRole("row").filter({ has: page.getByRole("cell") });

test.describe("A district Staff member's Patients tab", () => {
  test("lists the district's and its areas' patients, not another district's, and opens a profile without Edit", async ({
    browser,
  }) => {
    const district = await testDistrict();
    const area = await createArea({ parent: district.id });
    const [inDistrict, inArea, elsewhere] = await Promise.all([
      createTestPatient("District Patient", district.id).then(getPatient),
      createTestPatient("Area Patient", area.id).then(getPatient),
      createTestPatient(
        "Other District Patient",
        await governmentOrganizationIdByName("Ernakulam"),
      ).then(getPatient),
    ]);
    const staff = await createRoleUser({
      role: "Staff",
      governmentOrganizationId: district.id,
    });
    const { context, page } = await newSignedInPage(browser, staff);

    try {
      await test.step("The district's Patients tab opens", async () => {
        await page.goto(`/organization/${district.id}/patients`);
        await expect(
          page.getByRole("heading", { name: "Patients", exact: true }),
        ).toBeVisible();
      });

      for (const [where, patient] of [
        ["in the district", inDistrict],
        ["in an area of the district", inArea],
      ] as const) {
        await test.step(`A patient ${where} is found by name`, async () => {
          await nameSearch(page).fill(patient.name);
          const rows = patientRows(page);
          await expect(rows).toHaveCount(1);
          await expect(rows).toContainText(patient.name);
        });
      }

      await test.step("A patient of another district is not found", async () => {
        await nameSearch(page).fill(elsewhere.name);
        await expect(
          page.getByRole("cell", { name: "No Patients Found", exact: true }),
        ).toBeVisible();
        await expect(page.getByText(elsewhere.name)).toHaveCount(0);
      });

      await test.step("Open shows the profile at /patient/<id> without Edit", async () => {
        await nameSearch(page).fill(inArea.name);
        await page
          .getByRole("link", { name: `Open ${inArea.name}`, exact: true })
          .click();
        await expect(page).toHaveURL(`/patient/${inArea.id}`);
        const generalInfo = page.locator("#general-info");
        await expect(generalInfo).toContainText(inArea.name);
        await expect(
          generalInfo.getByRole("button", { name: "Edit" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("link", { name: "Edit", exact: true }),
        ).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });
});
