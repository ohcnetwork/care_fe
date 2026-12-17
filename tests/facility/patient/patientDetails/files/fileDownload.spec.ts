import { faker } from "@faker-js/faker";
import { type Download, expect, type Page, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createTestEncounter } from "tests/helper/encounter";
import {
  FILE_FIXTURES,
  fileLabel,
  type FileRecord,
  fileRow,
  openMoreActions,
  seedFile,
  waitForFilesList,
} from "tests/helper/files";
import { createTestPatient } from "tests/helper/patient";
import {
  createRoleUser,
  newSignedInPage,
  rolePermissionSlugs,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Expects the downloaded bytes to be those of the fixture that was uploaded. */
async function expectDownloadedFixture(download: Download, fixture: string) {
  expect(readFileSync(await download.path())).toEqual(readFileSync(fixture));
}

/** Selects More Actions → Download in the file's row and returns the download. */
async function downloadFromList(page: Page, file: FileRecord) {
  const menu = await openMoreActions(fileRow(page, fileLabel(file)));
  const download = page.waitForEvent("download");
  await menu.getByRole("menuitem", { name: "Download" }).click();
  return download;
}

test.describe("Download a file", () => {
  let facilityId: string;
  let patientId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Download Files");
  });

  test("downloads from the list and from the preview", async ({ page }) => {
    const name = `Chest scan ${faker.string.alphanumeric(6)}`;
    const file = await seedFile({
      type: "patient",
      associatingId: patientId,
      name,
      fixture: FILE_FIXTURES.png,
    });
    await page.goto(`/facility/${facilityId}/patient/${patientId}/files`);
    await waitForFilesList(page);

    await test.step("Download from More Actions", async () => {
      const download = await downloadFromList(page, file);
      await expectToast(page, "Downloading file...");
      await expectToast(page, "File download completed");
      // Care names the download after the file without its extension; the
      // browser may add the extension from the file's type.
      expect(download.suggestedFilename()).toMatch(
        new RegExp(`^${escapeRegExp(name)}(\\.png)?$`),
      );
      await expectDownloadedFixture(download, FILE_FIXTURES.png);
    });

    await test.step("Download from the preview keeps the extension", async () => {
      await fileRow(page, fileLabel(file))
        .getByRole("button", { name: "View", exact: true })
        .click();
      const preview = page.getByRole("dialog", { name: "File Preview" });
      await expect(
        preview.getByRole("img", { name: fileLabel(file) }),
      ).toBeVisible();
      const downloadEvent = page.waitForEvent("download");
      await preview.getByRole("button", { name: "Download" }).click();
      const download = await downloadEvent;
      expect(download.suggestedFilename()).toBe(`${name}.png`);
      await expectDownloadedFixture(download, FILE_FIXTURES.png);
    });
  });

  test("a file without a preview downloads from More Actions", async ({
    page,
  }) => {
    const name = `Fluid chart ${faker.string.alphanumeric(6)}`;
    const file = await seedFile({
      type: "patient",
      associatingId: patientId,
      name,
      fixture: FILE_FIXTURES.xlsx,
    });
    await page.goto(`/facility/${facilityId}/patient/${patientId}/files`);
    await waitForFilesList(page);
    await expect(
      fileRow(page, fileLabel(file)).getByRole("button", { name: "View" }),
    ).toHaveCount(0);

    const download = await downloadFromList(page, file);
    await expectToast(page, "File download completed");
    expect(download.suggestedFilename()).toMatch(
      new RegExp(`^${escapeRegExp(name)}(\\.xlsx)?$`),
    );
    await expectDownloadedFixture(download, FILE_FIXTURES.xlsx);
  });

  test("a user who cannot change files still has Download only", async ({
    browser,
  }) => {
    const suffix = faker.string.alphanumeric(6);
    // An open encounter in the facility gives the user, a member of the
    // facility, a role on the patient.
    const encounterId = await createTestEncounter(facilityId, patientId);
    const patientFile = await seedFile({
      type: "patient",
      associatingId: patientId,
      name: `Patient scan ${suffix}`,
      fixture: FILE_FIXTURES.png,
    });
    const encounterFile = await seedFile({
      type: "encounter",
      associatingId: encounterId,
      name: `Visit scan ${suffix}`,
      fixture: FILE_FIXTURES.png,
    });
    // The Doctor role's read, list and view permissions: the user can see
    // the patient's and the encounter's files, but cannot change them.
    const permissions = (
      await rolePermissionSlugs("Doctor", "FACILITY")
    ).filter((slug) => /^can_(read|list|view)_/.test(slug));
    expect(permissions).toContain("can_view_clinical_data");
    expect(permissions).not.toContain("can_write_patient");
    const reader = await createRoleUser({
      permissions,
      customRoleName: `Files Read Only ${suffix}`,
    });
    const { context, page } = await newSignedInPage(browser, reader);

    try {
      await test.step("The patient's files: Download only", async () => {
        await page.goto(`/facility/${facilityId}/patient/${patientId}/files`);
        await waitForFilesList(page);
        const row = fileRow(page, fileLabel(patientFile));
        await expect(row).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Add Files" }),
        ).toHaveCount(0);
        const menu = await openMoreActions(row);
        await expect(menu.getByRole("menuitem")).toHaveText(["Download"]);

        const downloadEvent = page.waitForEvent("download");
        await menu.getByRole("menuitem", { name: "Download" }).click();
        await expectDownloadedFixture(await downloadEvent, FILE_FIXTURES.png);
        await expectToast(page, "File download completed");
      });

      await test.step("The encounter's files: Download only", async () => {
        await page.goto(
          `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/files`,
        );
        await waitForFilesList(page);
        const row = fileRow(page, fileLabel(encounterFile));
        await expect(row).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Add Files" }),
        ).toHaveCount(0);
        const menu = await openMoreActions(row);
        await expect(menu.getByRole("menuitem")).toHaveText(["Download"]);
      });
    } finally {
      await context.close();
    }
  });
});
