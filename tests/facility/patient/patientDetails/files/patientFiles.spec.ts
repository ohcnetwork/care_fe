import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  fileListItem,
  fileViewer,
  uploadPatientFile,
} from "tests/helper/files";
import { filterSelectButton } from "tests/helper/searchParams";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Patient Files", () => {
  // Constants
  const validationMessage = "Please give a name for the file";
  const fileUploadSuccessToast = "File Uploaded Successfully";
  const fileRenameSuccessToast = "File name changed successfully";
  const fileArchiveSuccessToast = "File archived successfully";

  // Test fixture files
  const fileName = "sample_img1.png";
  const fileNames = ["sample_img1.png", "sample_img2.png", "sample_file.xlsx"];

  // Opens a specific uploaded file in the viewer and closes it again,
  // confirming the file is accessible to the current user.
  const openFilePreview = async (page: Page, displayName: string) => {
    const item = fileListItem(page, displayName);
    await expect(item).toBeVisible();
    await item.getByRole("button", { name: `Open ${displayName}.png` }).click();

    // The viewer is a dialog named after the file it shows.
    const viewer = fileViewer(page, `${displayName}.png`);
    await expect(viewer).toBeVisible();
    await expect(viewer.getByRole("img", { name: displayName })).toBeVisible();

    // Close it, scoping to the viewer so page-level toasts named "Close"
    // can't cause a strict-mode match.
    await viewer.getByRole("button", { name: "Close", exact: true }).click();
    await expect(viewer).toBeHidden();
  };

  let facilityId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    // Open the saved patient fixture; list navigation is covered separately.
    await page.goto(`/facility/${facilityId}/patient/${getPatientId()}`);

    // Wait for Files tab to be visible and click it
    const filesTab = page.getByRole("tab", { name: "Files" });
    await expect(filesTab).toBeVisible({ timeout: 10000 });
    await filesTab.click();

    // Wait for the Files section to load by checking for Add Files button
    await expect(page.getByRole("button", { name: "Add Files" })).toBeVisible({
      timeout: 10000,
    });
  });

  test("Add multiple patient files", async ({ page }) => {
    // Generate unique file names for this test run
    const inputFileNames = [
      faker.system.fileName(),
      faker.system.fileName(),
      faker.system.fileName(),
    ];

    // Click Add Files button and upload multiple files directly
    await page.getByRole("button", { name: "Add Files" }).click();

    // Wait for the file upload dialog to be visible
    await expect(page.locator('input[type="file"]')).toBeAttached({
      timeout: 5000,
    });

    // Upload multiple files directly to the file input (bypassing system dialog)
    await page
      .locator('input[type="file"]')
      .setInputFiles(
        fileNames.map((file) =>
          file.endsWith(".xlsx")
            ? `tests/fixtures/${file}`
            : `tests/fixtures/images/${file}`,
        ),
      );

    // Wait for files to be loaded in the UI
    await expect(
      page.getByRole("textbox", { name: "File Name" }).first(),
    ).toBeVisible({ timeout: 5000 });

    // Try to upload without names - should show validation error
    await page.getByRole("button", { name: "Upload" }).click();

    // Verify validation error is shown
    await expect(page.getByText(validationMessage).first()).toBeVisible({
      timeout: 5000,
    });

    // Fill in file names for all files
    for (let i = 0; i < inputFileNames.length; i++) {
      await page
        .getByRole("textbox", { name: "File Name" })
        .nth(i)
        .fill(inputFileNames[i]);
    }

    // Setup API intercept for file upload
    const uploadPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/files/") &&
        response.request().method() === "POST",
      { timeout: 15000 },
    );

    // Click upload button
    await page.getByRole("button", { name: "Upload" }).click();

    // Wait for API response
    const response = await uploadPromise;
    expect(response.status()).toBe(200);

    // Verify at least one success message is shown
    const successToast = page.locator(`text=${fileUploadSuccessToast}`).first();
    await expect(successToast).toBeVisible({ timeout: 10000 });
  });

  test("File Uploaded by one user is accessible to another user", async ({
    page,
    browser,
  }) => {
    // Unique, extension-free display name so this exact file's row can be
    // located reliably among other files on the shared patient.
    const uploadedFileName = `access-${faker.string.alphanumeric(10)}`;

    // Upload the file as the first user (doctor).
    await uploadPatientFile(
      page,
      `tests/fixtures/images/${fileName}`,
      uploadedFileName,
    );

    // Capture the stable Files-tab URL to reopen as a different user.
    const filesUrl = page.url();

    // The uploader can preview the file they just added.
    await openFilePreview(page, uploadedFileName);

    // The same file must be accessible to a different user (nurse).
    const nurseContext = await browser.newContext({
      storageState: "tests/.auth/nurse.json",
    });
    const nursePage = await nurseContext.newPage();
    try {
      await nursePage.goto(filesUrl);
      await openFilePreview(nursePage, uploadedFileName);
    } finally {
      await nursePage.close();
      await nurseContext.close();
    }
  });

  test("Add a new patient file and rename it", async ({ page }) => {
    const inputFileName1 = faker.system.fileName();
    const newFileName = faker.system.fileName();

    // Filter for active files first
    const filterPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/files/") &&
        response.url().includes("is_archived=false") &&
        response.request().method() === "GET",
      { timeout: 15000 },
    );
    await filterSelectButton(page, "Status").click();
    await page
      .getByRole("menuitemradio", { name: "Active", exact: true })
      .click();

    const filterResponse = await filterPromise;
    expect(filterResponse.status()).toBe(200);

    // Upload a single file using helper
    await uploadPatientFile(
      page,
      `tests/fixtures/images/${fileName}`,
      inputFileName1,
    );

    // Wait for the file to be listed
    await expect(fileListItem(page, inputFileName1)).toBeVisible({
      timeout: 5000,
    });

    await fileListItem(page, inputFileName1)
      .getByRole("button", { name: "More Actions", exact: true })
      .click();

    await page.getByRole("menuitem", { name: /rename/i }).click();

    // Wait for rename dialog to appear
    const renameDialog = page.getByRole("dialog", { name: "Rename File" });
    const nameField = renameDialog.getByRole("textbox", { name: "File Name" });
    await expect(nameField).toBeVisible({ timeout: 5000 });
    await nameField.fill(newFileName);

    const renamePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/files/") &&
        response.request().method() === "PUT",
      { timeout: 15000 },
    );

    await renameDialog
      .getByRole("button", { name: "Save", exact: true })
      .click();

    const renameResponse = await renamePromise;
    expect(renameResponse.status()).toBe(200);

    await expect(page.getByText(fileRenameSuccessToast)).toBeVisible({
      timeout: 10000,
    });
  });

  test("Add a new patient file and archive it", async ({ page }) => {
    const inputFileName1 = faker.system.fileName();
    const archiveReason = faker.lorem.sentence();

    // Filter for active files first
    const filterPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/files/") &&
        response.url().includes("is_archived=false") &&
        response.request().method() === "GET",
      { timeout: 15000 },
    );
    await filterSelectButton(page, "Status").click();
    await page
      .getByRole("menuitemradio", { name: "Active", exact: true })
      .click();

    const filterResponse = await filterPromise;
    expect(filterResponse.status()).toBe(200);

    // Upload a single file using helper
    await uploadPatientFile(
      page,
      `tests/fixtures/images/${fileName}`,
      inputFileName1,
    );

    // Wait for the file to be listed
    await expect(fileListItem(page, inputFileName1)).toBeVisible({
      timeout: 5000,
    });

    await fileListItem(page, inputFileName1)
      .getByRole("button", { name: "More Actions", exact: true })
      .click();

    await page.getByRole("menuitem", { name: /archive/i }).click();

    // Wait for archive dialog to appear
    const archiveDialog = page.getByRole("dialog", { name: "Archive File" });
    const reasonField = archiveDialog.getByRole("textbox", { name: /reason/i });
    await expect(reasonField).toBeVisible({ timeout: 5000 });
    await reasonField.fill(archiveReason);

    const archivePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/files/") &&
        response.request().method() === "POST",
      { timeout: 15000 },
    );

    await archiveDialog
      .getByRole("button", { name: "Archive File", exact: true })
      .click();

    const archiveResponse = await archivePromise;
    expect(archiveResponse.status()).toBe(200);

    await expect(page.getByText(fileArchiveSuccessToast)).toBeVisible({
      timeout: 10000,
    });
  });
});
