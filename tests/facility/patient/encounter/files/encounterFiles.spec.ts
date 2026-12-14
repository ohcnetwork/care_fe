import { faker } from "@faker-js/faker";
import { expect, test, type Page, type Request } from "@playwright/test";
import { truncateSync, writeFileSync } from "node:fs";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import {
  adminDisplayName,
  chooseFilesToUpload,
  expectFileRow,
  FILE_FIXTURES,
  fileLabel,
  fileRow,
  fileRows,
  listDate,
  listFilesViaApi,
  openMoreActions,
  seedFile,
  waitForFilesList,
} from "tests/helper/files";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** The extensions the Files tab accepts, as its "Invalid file type" message lists them. */
const ALLOWED_EXTENSIONS =
  "jpg, jpeg, png, gif, bmp, tiff, mp4, mov, avi, wmv, mp3, wav, ogg, txt, csv, rtf, doc, odt, pdf, xls, xlsx, ods";

/** Records the file create requests the page sends. */
function recordFileCreates(page: Page): Request[] {
  const creates: Request[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/v1/files/"
    ) {
      creates.push(request);
    }
  });
  return creates;
}

test.describe("Encounter Files", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  const encounterFilesUrl = () =>
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/files`;

  /** Expects the list to be empty and says why. */
  const expectNoFiles = async (page: Page, description: string) => {
    await expect(
      page.getByText("No files found", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(description, { exact: true })).toBeVisible();
    await expect(fileRows(page)).toHaveCount(0);
  };

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    // A patient of its own: the backend caps a patient's open encounters.
    patientId = await createTestPatient("Encounter Files");
    encounterId = await createTestEncounter(facilityId, patientId);
  });

  test("uploads to an encounter and keeps it off the patient's list", async ({
    page,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    const patientFile = await seedFile({
      type: "patient",
      associatingId: patientId,
      name: `Patient file ${suffix}`,
      fixture: FILE_FIXTURES.pdf,
      withContent: false,
    });
    const name = `Encounter photo ${suffix}`;
    const sharedBy = await adminDisplayName();

    await test.step("The encounter's list does not show the patient's file", async () => {
      await page.goto(encounterFilesUrl());
      await waitForFilesList(page);
      await expectNoFiles(
        page,
        "Upload a file to keep it alongside this record.",
      );
    });

    await test.step("Upload an image to the encounter", async () => {
      const dialog = await chooseFilesToUpload(page, FILE_FIXTURES.png);
      await expect(
        dialog.getByRole("img", { name: "Preview of sample_img1.png" }),
      ).toBeVisible();
      const nameField = dialog.getByRole("textbox", { name: "File Name" });
      await expect(nameField).toHaveValue("");
      await nameField.fill(name);
      await dialog.getByRole("button", { name: "Upload" }).click();
      await expectToast(page, "File Uploaded Successfully");
      await expect(dialog).toBeHidden();
    });

    await test.step("The encounter's list shows the file with its details", async () => {
      const [saved] = await listFilesViaApi("encounter", encounterId);
      await expect(fileRows(page)).toHaveCount(1);
      await expectFileRow(fileRow(page, `${name}.png`), {
        type: "Image",
        sharedBy,
        date: listDate(saved.created_date),
      });
      await expect(page.getByText("Showing 1–1 of 1 files")).toBeVisible();
    });

    await test.step("The patient's list shows only the patient's file", async () => {
      await page.goto(`/facility/${facilityId}/patient/${patientId}/files`);
      await waitForFilesList(page);
      await expect(fileRow(page, fileLabel(patientFile))).toBeVisible();
      await expect(fileRows(page)).toHaveCount(1);
      await expect(fileRow(page, `${name}.png`)).toHaveCount(0);
    });
  });

  test("combines two images into one PDF", async ({ page }) => {
    const name = `Combined scan ${faker.string.alphanumeric(8)}`;
    await page.goto(encounterFilesUrl());
    await waitForFilesList(page);

    const dialog = await chooseFilesToUpload(page, [
      FILE_FIXTURES.png,
      FILE_FIXTURES.png2,
    ]);
    const nameFields = dialog.getByRole("textbox", { name: "File Name" });
    await expect(nameFields).toHaveCount(2);

    await test.step("Combining asks for one name", async () => {
      await dialog.getByText("Combine Files To PDF").click();
      await expect(
        dialog.getByRole("checkbox", { name: "Combine Files To PDF" }),
      ).toBeChecked();
      await expect(nameFields).toHaveCount(1);
      await nameFields.fill(name);
    });

    await test.step("Care converts the images and uploads one PDF", async () => {
      await dialog.getByRole("button", { name: "Upload" }).click();
      await expectToast(page, "File conversion in progress");
      await expectToast(page, "File conversion successful");
      await expectToast(page, "File Uploaded Successfully");
      await expect(dialog).toBeHidden();

      await expect(fileRows(page)).toHaveCount(1);
      await expect(
        fileRow(page, `${name}.pdf`).getByRole("cell").nth(1),
      ).toHaveText("Document");
      const saved = await listFilesViaApi("encounter", encounterId);
      expect(saved.map(fileLabel)).toEqual([`${name}.pdf`]);
    });
  });

  test("refuses files that Care does not accept", async ({ page }) => {
    await page.goto(encounterFilesUrl());
    await waitForFilesList(page);
    const creates = recordFileCreates(page);

    await test.step("Only images can be combined into a PDF", async () => {
      const dialog = await chooseFilesToUpload(page, [
        FILE_FIXTURES.png,
        FILE_FIXTURES.xlsx,
      ]);
      await dialog.getByText("Combine Files To PDF").click();
      await dialog
        .getByRole("textbox", { name: "File Name" })
        .fill("Not an image");
      await dialog.getByRole("button", { name: "Upload" }).click();
      await expect(dialog.getByRole("alert")).toHaveText(
        'Invalid file type ".xlsx" Allowed types: jpg, png, jpeg',
      );

      // Discard removes the chosen files and closes the dialog.
      await dialog.getByRole("button", { name: "Discard" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("A file type outside the accepted list is refused", async () => {
      const notes = test.info().outputPath("notes.json");
      writeFileSync(notes, JSON.stringify({ note: "not accepted" }));
      const dialog = await chooseFilesToUpload(page, notes);
      await dialog.getByRole("textbox", { name: "File Name" }).fill("Notes");
      await dialog.getByRole("button", { name: "Upload" }).click();
      await expect(dialog.getByRole("alert")).toHaveText(
        `Invalid file type ".json" Allowed types: ${ALLOWED_EXTENSIONS}`,
      );
      await dialog.getByRole("button", { name: "Discard" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("A file larger than 100 MB is refused", async () => {
      // A sparse file: its size is just over the limit, without the bytes.
      const large = test.info().outputPath("large-scan.png");
      writeFileSync(large, "");
      truncateSync(large, 100_000_001);
      const dialog = await chooseFilesToUpload(page, large);
      await dialog.getByRole("textbox", { name: "File Name" }).fill("Large");
      await dialog.getByRole("button", { name: "Upload" }).click();
      await expect(dialog.getByRole("alert")).toHaveText(
        "Maximum size of files is 100 MB",
      );
      await dialog.getByRole("button", { name: "Discard" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("Nothing was uploaded", async () => {
      expect(creates).toHaveLength(0);
      await expectNoFiles(
        page,
        "Upload a file to keep it alongside this record.",
      );
    });
  });

  test("a completed encounter has no Add Files", async ({ page }) => {
    const file = await seedFile({
      type: "encounter",
      associatingId: encounterId,
      name: `Before completion ${faker.string.alphanumeric(8)}`,
      fixture: FILE_FIXTURES.png,
      withContent: false,
    });
    await setEncounterStatus(encounterId, "completed");

    await test.step("Open the completed encounter's files", async () => {
      await page.goto(encounterFilesUrl());
      await waitForFilesList(page);
    });

    await test.step("The file stays listed, with Download only and no Add Files", async () => {
      // The files stay listed and can still be downloaded, but not changed.
      const row = fileRow(page, fileLabel(file));
      await expect(row).toBeVisible();
      await expect(page.getByRole("button", { name: "Add Files" })).toHaveCount(
        0,
      );
      const menu = await openMoreActions(row);
      await expect(menu.getByRole("menuitem")).toHaveText(["Download"]);
    });
  });
});
