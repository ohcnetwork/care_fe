import { faker } from "@faker-js/faker";
import { createTestEncounter } from "tests/helper/encounter";
import {
  adminDisplayName,
  chooseFilesToUpload,
  expectFileRow,
  FILE_FIXTURES,
  fileLabel,
  fileRow,
  fileRows,
  listDate,
  listDateTime,
  listFilesViaApi,
  openMoreActions,
  seedFile,
  toastRegion,
  waitForFilesList,
} from "tests/helper/files";
import { createTestPatient } from "tests/helper/patient";
import { filterSelectButton } from "tests/helper/searchParams";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test, type Page, type Request } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

/** Records the requests that change a file: create, rename or archive. */
function recordFileWrites(page: Page): Request[] {
  const writes: Request[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (
      pathname.startsWith("/api/v1/files/") &&
      ["POST", "PUT"].includes(request.method())
    ) {
      writes.push(request);
    }
  });
  return writes;
}

test.describe("Patient Files", () => {
  const fileUploadSuccessToast = "File Uploaded Successfully";

  let facilityId: string;
  let patientId: string;

  /** Opens the patient page and its Files tab. */
  const openFilesTab = async (page: Page) => {
    await page.goto(`/facility/${facilityId}/patient/${patientId}`);
    const filesTab = page.getByRole("tab", { name: "Files" });
    await expect(filesTab).toBeVisible();
    await filesTab.click();
    await expect(page.getByRole("button", { name: "Add Files" })).toBeVisible();
    await waitForFilesList(page);
  };

  // Opens the preview for a specific uploaded file and closes it again,
  // confirming the file is accessible to the current user.
  const openFilePreview = async (page: Page, label: string) => {
    const row = fileRow(page, label);
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "View", exact: true }).click();

    const previewDialog = page.getByRole("dialog", { name: "File Preview" });
    await expect(previewDialog).toBeVisible();
    await expect(previewDialog.getByText(label, { exact: true })).toBeVisible();
    await expect(previewDialog.getByRole("img", { name: label })).toBeVisible();

    // Scope to the dialog so page-level toasts named "Close" can't cause a
    // strict-mode match.
    await previewDialog
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await expect(previewDialog).toBeHidden();
  };

  /** Sets the Status filter and waits for the list it requests. */
  const setStatus = async (page: Page, status: "Active" | "Archived") => {
    const isArchived = status === "Archived" ? "true" : "false";
    const listResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/v1/files/" &&
        response.request().method() === "GET" &&
        url.searchParams.get("is_archived") === isArchived
      );
    });
    await filterSelectButton(page, "Status").click();
    await page
      .getByRole("menuitemradio", { name: status, exact: true })
      .click();
    expect((await listResponse).status()).toBe(200);
    await expect(filterSelectButton(page, "Status")).toContainText(status);
  };

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    // Each test gets its own patient, so its Files list holds only the files
    // the test adds.
    patientId = await createTestPatient("Patient Files");
  });

  test("combines two images into one PDF before uploading", async ({
    page,
  }) => {
    await openFilesTab(page);
    const fileId = faker.string.uuid();
    const uploadUrl = new URL("/combined.pdf", page.url()).href;
    await page.route("**/api/v1/files/", (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      return route.fulfill({
        json: {
          id: fileId,
          internal_name: "combined.pdf",
          signed_url: uploadUrl,
        },
      });
    });
    await page.route(uploadUrl, (route) => route.fulfill({ status: 200 }));
    await page.route(`**/files/${fileId}/mark_upload_completed/`, (route) =>
      route.fulfill({ json: { id: fileId, associating_id: patientId } }),
    );

    await page.getByRole("button", { name: "Add Files" }).click();
    await page
      .locator('input[type="file"]')
      .setInputFiles([
        "tests/fixtures/images/sample_img1.png",
        "tests/fixtures/images/sample_img2.png",
      ]);
    await page.getByText("Combine Files To PDF").click();
    await page.getByRole("textbox", { name: "File Name" }).fill("Scans");
    const upload = page.waitForRequest(uploadUrl);
    await page.getByRole("button", { name: "Upload", exact: true }).click();
    const request = await upload;
    expect(request.headers()["content-type"]).toBe("application/pdf");
    const pdf = request.postDataBuffer()?.toString("latin1");
    expect(pdf).toMatch(/^%PDF-/);
    expect(pdf?.match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
    await expect(page.getByText(fileUploadSuccessToast)).toBeVisible();
  });

  test("Add multiple patient files", async ({ page }) => {
    const suffix = faker.string.alphanumeric(8);
    const uploads = [
      { name: `First image ${suffix}`, extension: ".png", type: "Image" },
      { name: `Second image ${suffix}`, extension: ".png", type: "Image" },
      { name: `Spreadsheet ${suffix}`, extension: ".xlsx", type: "Other" },
    ];
    const sharedBy = await adminDisplayName();
    await openFilesTab(page);
    const writes = recordFileWrites(page);

    const dialog = await chooseFilesToUpload(page, [
      FILE_FIXTURES.png,
      FILE_FIXTURES.png2,
      FILE_FIXTURES.xlsx,
    ]);
    const nameFields = dialog.getByRole("textbox", { name: "File Name" });

    await test.step("Each file has an empty File Name field; images show a preview", async () => {
      await expect(nameFields).toHaveCount(3);
      for (let i = 0; i < 3; i++) {
        await expect(nameFields.nth(i)).toHaveValue("");
      }
      await expect(
        dialog.getByRole("img", { name: "Preview of sample_img1.png" }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("img", { name: "Preview of sample_img2.png" }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("img", { name: "Preview of sample_file.xlsx" }),
      ).toHaveCount(0);
      await expect(dialog.getByText("Combine Files To PDF")).toBeVisible();
    });

    await test.step("Uploading without names is refused", async () => {
      await dialog.getByRole("button", { name: "Upload" }).click();
      await expect(dialog.getByRole("alert")).toHaveText(
        "Please give a name for the file",
      );
      expect(writes).toHaveLength(0);
    });

    await test.step("Name the files and upload them", async () => {
      for (const [i, upload] of uploads.entries()) {
        await nameFields.nth(i).fill(upload.name);
      }
      await expect(dialog.getByRole("alert")).toHaveCount(0);
      await dialog.getByRole("button", { name: "Upload" }).click();
      await expect(dialog).toBeHidden();
      await expect(
        toastRegion(page).getByText(fileUploadSuccessToast).first(),
      ).toBeVisible();
    });

    await test.step("All three files are listed, newest first", async () => {
      const saved = await listFilesViaApi("patient", patientId);
      expect(saved.map(fileLabel)).toEqual(
        [...uploads].reverse().map(fileLabel),
      );
      await expect(fileRows(page)).toHaveCount(3);
      // Care uploads the files one after the other, so the last one is newest.
      for (const [i, upload] of [...uploads].reverse().entries()) {
        const row = fileRows(page).nth(i);
        await expect(
          row.getByText(fileLabel(upload), { exact: true }),
        ).toBeVisible();
        await expectFileRow(row, {
          type: upload.type,
          sharedBy,
          date: listDate(saved[i].created_date),
        });
      }
      await expect(page.getByText("Showing 1–3 of 3 files")).toBeVisible();
    });
  });

  test("File Uploaded by one user is accessible to another user", async ({
    page,
    browser,
  }) => {
    // The nurse reaches the patient through an open encounter in the facility.
    await createTestEncounter(facilityId, patientId);
    const uploadedFileName = `access-${faker.string.alphanumeric(10)}`;
    const label = `${uploadedFileName}.png`;

    // Capture the stable Files-tab URL to reopen as a different user.
    const filesUrl = await test.step("The admin uploads a file", async () => {
      await openFilesTab(page);
      const dialog = await chooseFilesToUpload(page, FILE_FIXTURES.png);
      await dialog
        .getByRole("textbox", { name: "File Name" })
        .fill(uploadedFileName);
      await dialog.getByRole("button", { name: "Upload" }).click();
      await expectToast(page, fileUploadSuccessToast);
      return page.url();
    });

    await test.step("The uploader can preview the file", async () => {
      await openFilePreview(page, label);
    });

    await test.step("A nurse can preview the same file", async () => {
      const nurseContext = await browser.newContext({
        storageState: "tests/.auth/nurse.json",
      });
      const nursePage = await nurseContext.newPage();
      try {
        await nursePage.goto(filesUrl);
        await openFilePreview(nursePage, label);
      } finally {
        await nurseContext.close();
      }
    });
  });

  test("Add a new patient file and rename it", async ({ page }) => {
    const file = await seedFile({
      type: "patient",
      associatingId: patientId,
      name: `Before rename ${faker.string.alphanumeric(8)}`,
      fixture: FILE_FIXTURES.png,
      withContent: false,
    });
    const newName = `After rename ${faker.string.alphanumeric(8)}`;
    await openFilesTab(page);

    const renameDialog = page.getByRole("dialog", { name: "Rename File" });
    const nameField = renameDialog.getByRole("textbox");
    const proceed = renameDialog.getByRole("button", { name: "Proceed" });

    await test.step("Rename shows the name without its extension", async () => {
      const menu = await openMoreActions(fileRow(page, fileLabel(file)));
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Download",
        "Rename",
        "Archive",
      ]);
      await menu.getByRole("menuitem", { name: "Rename" }).click();
      await expect(renameDialog).toBeVisible();
      await expect(renameDialog.getByText("Enter the file name")).toBeVisible();
      await expect(nameField).toHaveValue(file.name);
    });

    await test.step("A blank name is refused", async () => {
      const writes = recordFileWrites(page);

      await nameField.fill("");
      await expect(proceed).toBeDisabled();

      await nameField.fill("   ");
      await proceed.click();
      await expect(
        renameDialog.getByText("Please enter a name!"),
      ).toBeVisible();
      await expect(renameDialog).toBeVisible();
      expect(writes).toHaveLength(0);
    });

    await test.step("The list shows the new name with its extension", async () => {
      await nameField.fill(newName);
      const renameResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === `/api/v1/files/${file.id}/` &&
          response.request().method() === "PUT",
      );
      await proceed.click();
      expect((await renameResponse).status()).toBe(200);
      await expectToast(page, "File name changed successfully");
      await expect(renameDialog).toBeHidden();

      await expect(fileRow(page, `${newName}.png`)).toBeVisible();
      await expect(fileRow(page, fileLabel(file))).toHaveCount(0);
    });

    await test.step("The new name stays after a reload", async () => {
      await page.reload();
      await waitForFilesList(page);
      await expect(fileRows(page)).toHaveCount(1);
      await expect(fileRow(page, `${newName}.png`)).toBeVisible();
    });
  });

  test("Add a new patient file and archive it", async ({ page }) => {
    const suffix = faker.string.alphanumeric(8);
    const toArchive = await seedFile({
      type: "patient",
      associatingId: patientId,
      name: `To archive ${suffix}`,
      fixture: FILE_FIXTURES.png,
      withContent: false,
    });
    const toKeep = await seedFile({
      type: "patient",
      associatingId: patientId,
      name: `To keep ${suffix}`,
      fixture: FILE_FIXTURES.pdf,
      withContent: false,
    });
    const archiveReason = faker.lorem.sentence();
    const archivedBy = await adminDisplayName();
    await openFilesTab(page);

    await setStatus(page, "Active");
    await expect(fileRows(page)).toHaveCount(2);

    const archiveDialog = page.getByRole("dialog", { name: /Archive File/ });
    const reasonField = archiveDialog.getByRole("textbox");
    const proceed = archiveDialog.getByRole("button", { name: "Proceed" });

    await test.step("Archive warns that it cannot be undone", async () => {
      const menu = await openMoreActions(fileRow(page, fileLabel(toArchive)));
      await menu.getByRole("menuitem", { name: "Archive" }).click();
      await expect(archiveDialog).toBeVisible();
      await expect(
        archiveDialog.getByText(
          "This action is irreversible. Once a file is archived it cannot be unarchived.",
        ),
      ).toBeVisible();
      await expect(
        archiveDialog.getByText(
          `State reason for archiving ${toArchive.name} file?`,
        ),
      ).toBeVisible();
      await expect(reasonField).toHaveAttribute(
        "placeholder",
        "Type the reason...",
      );
    });

    await test.step("A blank reason is refused", async () => {
      const writes = recordFileWrites(page);
      await reasonField.fill("   ");
      await proceed.click();
      await expect(
        archiveDialog.getByText("Please enter a valid reason!"),
      ).toBeVisible();
      expect(writes).toHaveLength(0);
    });

    let archivedAt = "";

    await test.step("Archive the file: it leaves the Active list", async () => {
      await reasonField.fill(archiveReason);
      const archiveResponse = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            `/api/v1/files/${toArchive.id}/archive/` &&
          response.request().method() === "POST",
      );
      await proceed.click();
      const response = await archiveResponse;
      expect(response.status()).toBe(200);
      archivedAt = ((await response.json()) as { archived_datetime: string })
        .archived_datetime;
      await expectToast(page, "File archived successfully");
      await expect(archiveDialog).toBeHidden();

      await expect(fileRow(page, fileLabel(toArchive))).toHaveCount(0);
      await expect(fileRows(page)).toHaveCount(1);
      await expect(fileRow(page, fileLabel(toKeep))).toBeVisible();
    });

    const archivedRow = fileRow(page, fileLabel(toArchive));

    await test.step("The Archived list shows it with a badge and no More Actions", async () => {
      await setStatus(page, "Archived");
      await expect(fileRows(page)).toHaveCount(1);
      await expect(
        archivedRow.getByRole("button", { name: "Archived" }),
      ).toBeVisible();
      await expect(
        archivedRow.getByRole("button", { name: "More Actions" }),
      ).toHaveCount(0);
    });

    await test.step("View opens the Archived file dialog", async () => {
      await archivedRow
        .getByRole("button", { name: "View", exact: true })
        .click();
      const dialog = page.getByRole("dialog", { name: "Archived file" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(fileLabel(toArchive))).toBeVisible();
      await expect(dialog.getByText(archiveReason)).toBeVisible();
      await expect(
        dialog.getByText(`Archived by: ${archivedBy}`),
      ).toBeVisible();
      await expect(
        dialog.getByText(`Archived at: ${listDateTime(archivedAt)}`),
      ).toBeVisible();
      await dialog
        .locator('[data-slot="dialog-footer"]')
        .getByRole("button", { name: "Close" })
        .click();
      await expect(dialog).toBeHidden();
    });

    await test.step("The file stays archived after a reload", async () => {
      await page.reload();
      await waitForFilesList(page);
      await expect(filterSelectButton(page, "Status")).toContainText(
        "Archived",
      );
      await expect(
        archivedRow.getByRole("button", { name: "Archived" }),
      ).toBeVisible();
    });
  });

  test("Show error toast when marking file upload as complete fails", async ({
    page,
  }) => {
    const inputFileName = faker.system.fileName();
    let markCompleteCalls = 0;

    await page.route(
      "**/api/v1/files/*/mark_upload_completed/",
      async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        markCompleteCalls += 1;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Internal Server Error" }),
        });
      },
    );

    await openFilesTab(page);
    const dialog = await chooseFilesToUpload(page, FILE_FIXTURES.png);
    await dialog
      .getByRole("textbox", { name: "File Name" })
      .fill(inputFileName);

    const markCompletePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/mark_upload_completed/") &&
        response.request().method() === "POST",
    );

    const uploadButton = dialog.getByRole("button", { name: "Upload" });
    await uploadButton.click();
    const response = await markCompletePromise;
    expect(response.status()).toBe(500);
    expect(markCompleteCalls).toBe(1);

    const errorToast = toastRegion(page).getByText(
      "Error while marking file upload as complete",
    );
    await expect(errorToast).toHaveCount(1);
    await expect(errorToast).toBeVisible();
    await expect(uploadButton).toBeEnabled();
  });
});
