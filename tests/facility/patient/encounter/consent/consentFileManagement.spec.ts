import { faker } from "@faker-js/faker";
import { format } from "date-fns";
import fs from "node:fs";
import {
  chooseConsentSheetFiles,
  consentCards,
  createConsentEncounter,
  createConsentWithFiles,
  createTestConsent,
  goToConsentsTab,
  openConsentDetail,
  type ConsentEncounter,
} from "tests/helper/consent";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { expect, Locator, Page, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

const PNG = "tests/fixtures/images/sample_img1.png";
const PNG2 = "tests/fixtures/images/sample_img2.png";
const JPG = "tests/fixtures/images/test-image.jpg";
const PDF = "tests/fixtures/sample.pdf";

const FILE_UPLOADED = "File Uploaded Successfully";

/** A file as Playwright's file chooser takes it: a path or an in-memory file. */
type FileToChoose = string | { name: string; mimeType: string; buffer: Buffer };

/** A unique, extension-free display name so a specific file row is locatable. */
function uniqueName(prefix: string) {
  return `${prefix}-${faker.string.alphanumeric(8)}`;
}

let encounter: ConsentEncounter;

/** The upload dialog shown after picking a file on the detail page. */
function uploadDialog(page: Page) {
  return page.getByRole("dialog", { name: "Upload File" });
}

/**
 * Pick a file on the detail page the way a user does (Add Files → Upload
 * From Device) and wait for the upload dialog.
 */
async function pickFileOnDetail(page: Page, file: FileToChoose) {
  await page.getByRole("button", { name: "Add Files" }).click();
  const fileChooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Upload From Device" }).click();
  await (await fileChooser).setFiles(file);
  await expect(uploadDialog(page)).toBeVisible();
}

/** Upload a file from the consent detail page with the given display name. */
async function uploadFileFromDetail(
  page: Page,
  filePath: string,
  displayName: string,
) {
  await pickFileOnDetail(page, filePath);
  const dialog = uploadDialog(page);
  await dialog.getByLabel("File Name").fill(displayName);

  const uploadResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/api/v1/files/") &&
      response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: "Upload" }).click();
  expect((await uploadResponse).ok()).toBe(true);
  await expect(dialog).toBeHidden();
  await expect(
    page.locator(".toaster.group").getByText(FILE_UPLOADED).first(),
  ).toBeVisible();
}

/** Attachment rows on the detail page's Supporting Documents card. */
function detailFileRows(page: Page): Locator {
  return page.locator("div.py-2").filter({
    has: page.getByRole("button", { name: "Download" }),
  });
}

/** A file's row on the detail page, scoped by its display name. */
function detailFileRow(page: Page, displayName: string): Locator {
  return detailFileRows(page).filter({
    has: page.getByText(displayName, { exact: true }),
  });
}

/** Assert a detail-page row carries the green "Uploaded" badge. */
async function expectUploadedBadge(page: Page, displayName: string) {
  const badge = detailFileRow(page, displayName).locator(
    '[data-slot="badge"]',
    { hasText: "Uploaded" },
  );
  await expect(badge).toBeVisible();
  await expect(badge).toHaveAttribute("data-variant", "green");
}

/** Record the POSTs to the files API, to prove a refused upload sent none. */
function recordFileUploads(page: Page): string[] {
  const posts: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/v1/files/"
    ) {
      posts.push(request.url());
    }
  });
  return posts;
}

/**
 * Choose a file in Upload File, name it, select Upload, and expect Care to
 * refuse it with `message`: no upload is sent and the dialog stays open.
 * Then discard it and expect the consent to still have no files.
 */
async function expectUploadRefused(
  page: Page,
  file: FileToChoose,
  name: string,
  message: string,
) {
  const posts = recordFileUploads(page);
  const dialog = uploadDialog(page);

  await pickFileOnDetail(page, file);
  if (name) {
    await dialog.getByLabel("File Name").fill(name);
  }
  await dialog.getByRole("button", { name: "Upload" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(message);
  await expect(dialog).toBeVisible();
  expect(posts).toEqual([]);

  await dialog.getByRole("button", { name: "Discard" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "No files attached" }),
  ).toBeVisible();
  expect(posts).toEqual([]);
}

test.describe("Consent file management", () => {
  test.beforeEach(async ({ page }) => {
    // Own patient + encounter per test, so its consent is the only one listed.
    encounter = await createConsentEncounter("Consent Files");
    await goToConsentsTab(page, encounter.consentsUrl);
  });

  test("create consent with a file attached → card shows the file name", async ({
    page,
  }) => {
    const fileName = uniqueName("single");

    await test.step("Create a consent with one attached file", async () => {
      await createConsentWithFiles(page, [{ path: PNG, name: fileName }]);
    });

    await test.step("Verify the card shows the file name", async () => {
      await expect(consentCards(page).getByText(fileName)).toBeVisible();
    });
  });

  test('create consent with multiple files → card shows primary name + "+N more"', async ({
    page,
  }) => {
    const first = uniqueName("multi-a");
    const second = uniqueName("multi-b");

    await test.step("Create a consent with two attached files", async () => {
      await createConsentWithFiles(page, [
        { path: PNG, name: first },
        { path: PNG2, name: second },
      ]);
    });

    await test.step('Care confirms each upload with "File Uploaded Successfully"', async () => {
      await expect(
        page.locator(".toaster.group").getByText(FILE_UPLOADED, {
          exact: true,
        }),
      ).toHaveCount(2);
    });

    await test.step('Verify the card shows the first file and "+1 more file"', async () => {
      const card = consentCards(page);
      await expect(card.getByText(first)).toBeVisible();
      await expect(
        card.getByText("+1 more file", { exact: true }),
      ).toBeVisible();
      await expect(card.getByText(second)).toHaveCount(0);
    });
  });

  test("create consent with file renamed before save → custom name on card and detail", async ({
    page,
  }) => {
    // Custom name deliberately unrelated to the fixture's real filename.
    const customName = uniqueName("renamed");

    await test.step("Create a consent with a renamed file", async () => {
      await createConsentWithFiles(page, [{ path: PNG, name: customName }]);
    });

    await test.step("Verify the card shows the custom name", async () => {
      const card = consentCards(page);
      await expect(card.getByText(customName)).toBeVisible();
      await expect(card.getByText(/sample_img1/)).toHaveCount(0);
    });

    await test.step("Verify the detail page shows the custom name", async () => {
      await openConsentDetail(page);
      await expect(detailFileRow(page, customName)).toBeVisible();
      await expect(page.getByText(/sample_img1/)).toHaveCount(0);
    });
  });

  test('a file without a name blocks Save with "Enter File Name"', async ({
    page,
  }) => {
    const sheet = page.getByRole("dialog", { name: "Add Consent" });
    const consentPosts: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        request.url().includes(`/patient/${encounter.patientId}/consent/`)
      ) {
        consentPosts.push(request.url());
      }
    });

    await test.step("Attach a file and leave its File Name empty", async () => {
      await page.getByRole("button", { name: "Add Consent" }).click();
      await expect(sheet).toBeVisible();
      await chooseConsentSheetFiles(page, [PNG]);
      await expect(
        sheet.getByPlaceholder("File Name", { exact: true }),
      ).toHaveValue("");
    });

    await test.step("Save shows the error and saves nothing", async () => {
      await sheet.getByRole("button", { name: "Save" }).click();
      await expect(
        sheet.getByText("Enter File Name", { exact: true }),
      ).toBeVisible();
      await expect(sheet).toBeVisible();
      expect(consentPosts).toEqual([]);
    });

    await test.step("After Cancel, no consent was added", async () => {
      await sheet.getByRole("button", { name: "Cancel" }).click();
      await expect(sheet).toBeHidden();
      await page.reload();
      await expect(page.getByText("No Consents found")).toBeVisible();
      expect(consentPosts).toEqual([]);
    });
  });

  test("while a consent saves, files can't be added, and the next consent starts empty", async ({
    page,
  }) => {
    const sheet = page.getByRole("dialog", { name: "Add Consent" });
    const selectFiles = sheet.getByRole("button", { name: "Select Files" });
    // Hold the save, so the form can be checked while it runs.
    let releaseSave!: () => void;
    const saveHeld = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    await page.route(
      `**/api/v1/patient/${encounter.patientId}/consent/`,
      async (route) => {
        if (route.request().method() === "POST") await saveHeld;
        await route.continue();
      },
    );

    try {
      await test.step("Save a consent: Select Files is disabled while it saves", async () => {
        await page.getByRole("button", { name: "Add Consent" }).click();
        await expect(selectFiles).toBeEnabled();
        await sheet.getByRole("button", { name: "Save", exact: true }).click();
        await expect(selectFiles).toBeDisabled();
      });

      await test.step("Once saved, the next consent starts empty with Select Files enabled", async () => {
        releaseSave();
        await expectToast(page, "Consent created successfully");
        await expect(sheet).toBeHidden();
        await page.getByRole("button", { name: "Add Consent" }).click();
        await expect(selectFiles).toBeEnabled();
        await expect(
          sheet.getByPlaceholder("File Name", { exact: true }),
        ).toHaveCount(0);
      });
    } finally {
      releaseSave();
      await page.unrouteAll({ behavior: "wait" });
    }
  });

  test("a file removed before saving is not attached", async ({ page }) => {
    const sheet = page.getByRole("dialog", { name: "Add Consent" });
    const kept = uniqueName("kept");
    const removed = uniqueName("removed");
    const nameFields = sheet.getByPlaceholder("File Name", { exact: true });

    await test.step("Attach two files and name them", async () => {
      await page.getByRole("button", { name: "Add Consent" }).click();
      await expect(sheet).toBeVisible();
      await chooseConsentSheetFiles(page, [PNG, PNG2]);
      await expect(nameFields).toHaveCount(2);
      await nameFields.nth(0).fill(removed);
      await nameFields.nth(1).fill(kept);
    });

    await test.step("Remove the first file", async () => {
      // The delete button has no accessible name: find it beside the file's
      // original name.
      await sheet
        .getByText("sample_img1.png", { exact: true })
        .locator("xpath=ancestor::div[1]/following-sibling::button")
        .click();
      await expect(nameFields).toHaveCount(1);
      await expect(nameFields).toHaveValue(kept);
      await expect(sheet.getByText("sample_img1.png")).toHaveCount(0);
    });

    await test.step("Save attaches only the kept file", async () => {
      await sheet.getByRole("button", { name: "Save" }).click();
      await expectToast(page, FILE_UPLOADED);
      await expectToast(page, "Consent created successfully");
      await expect(sheet).toBeHidden();
      await goToConsentsTab(page, encounter.consentsUrl);
      const card = consentCards(page);
      await expect(card.getByText(kept)).toBeVisible();
      await expect(card.getByText(/more file/)).toHaveCount(0);
      await expect(card.getByText(removed)).toHaveCount(0);
    });

    await test.step("The details list one file", async () => {
      await openConsentDetail(page);
      await expect(detailFileRows(page)).toHaveCount(1);
      await expectUploadedBadge(page, kept);
    });
  });

  test('create consent with file → See Details → file shows green "Uploaded" badge', async ({
    page,
  }) => {
    const fileName = uniqueName("badge");

    await test.step("Create a consent with one attached file", async () => {
      await createConsentWithFiles(page, [{ path: PNG, name: fileName }]);
    });

    await test.step('Verify the detail page shows a green "Uploaded" badge', async () => {
      await openConsentDetail(page);
      await expectUploadedBadge(page, fileName);
    });
  });

  test("create consent → See Details → upload file from detail page → file appears with number, badge and time", async ({
    page,
  }) => {
    const fileName = uniqueName("detail-upload");
    let uploadTimes: string[] = [];

    await test.step("Create a consent without files and open it", async () => {
      await createConsentWithFiles(page, []);
      await openConsentDetail(page);
      await expect(
        page.getByRole("heading", { name: "No files attached" }),
      ).toBeVisible();
      await expect(
        page.getByText("Attach supporting documents to the consent."),
      ).toBeVisible();
    });

    await test.step("Upload a file from the detail page", async () => {
      // The row shows the upload time to the minute; allow a minute change.
      const before = new Date();
      await uploadFileFromDetail(page, PNG, fileName);
      const after = new Date();
      uploadTimes = [before, after].map((time) =>
        format(time, "hh:mm a; dd/MM/yyyy"),
      );
    });

    await test.step('Verify the file is listed as number 1, "Uploaded", with its time', async () => {
      await expectUploadedBadge(page, fileName);
      const row = detailFileRow(page, fileName);
      await expect(row.getByText("1", { exact: true })).toBeVisible();
      await expect(
        row.getByText(new RegExp(`^(${uploadTimes.join("|")})$`)),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "No files attached" }),
      ).toHaveCount(0);
    });
  });

  test("upload two files sequentially on the detail page → both listed", async ({
    page,
  }) => {
    const first = uniqueName("seq-a");
    const second = uniqueName("seq-b");

    await test.step("Create a consent without files and open it", async () => {
      await createConsentWithFiles(page, []);
      await openConsentDetail(page);
    });

    await test.step("Upload the first file", async () => {
      await uploadFileFromDetail(page, PNG, first);
      await expect(detailFileRow(page, first)).toBeVisible();
    });

    await test.step("Upload the second file", async () => {
      await uploadFileFromDetail(page, JPG, second);
    });

    await test.step("Verify both files are listed", async () => {
      await expect(detailFileRows(page)).toHaveCount(2);
      await expectUploadedBadge(page, first);
      await expectUploadedBadge(page, second);
    });
  });

  test("start file upload on the detail page → discard → list unchanged", async ({
    page,
  }) => {
    await test.step("Create a consent without files and open it", async () => {
      await createConsentWithFiles(page, []);
      await openConsentDetail(page);
      await expect(page.getByText("No files attached")).toBeVisible();
    });

    await test.step("Pick a file and discard the upload", async () => {
      await pickFileOnDetail(page, PNG);
      const dialog = uploadDialog(page);
      await dialog.getByRole("button", { name: "Discard" }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("Verify no file was added", async () => {
      await expect(page.getByText("No files attached")).toBeVisible();
      await expect(detailFileRows(page)).toHaveCount(0);
    });
  });

  test('an empty File Name is refused with "Please give a name for the file"', async ({
    page,
  }) => {
    await createConsentWithFiles(page, []);
    await openConsentDetail(page);
    await expectUploadRefused(page, PNG, "", "Please give a name for the file");
  });

  test("a file type other than jpg, jpeg, png or pdf is refused", async ({
    page,
  }) => {
    await createConsentWithFiles(page, []);
    await openConsentDetail(page);
    await expectUploadRefused(
      page,
      {
        name: "consent-notes.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Signed consent, typed notes"),
      },
      uniqueName("notes"),
      'Invalid file type ".txt" Allowed types: jpg, jpeg, png, pdf',
    );
  });

  test("a file larger than 100 MB is refused", async ({ page }, testInfo) => {
    // 100 MB is 10e7 bytes in useFileUpload. A sparse file of one byte more
    // costs no disk space; Care checks only its size.
    const oversized = testInfo.outputPath("oversized-scan.pdf");
    fs.writeFileSync(oversized, "");
    fs.truncateSync(oversized, 100_000_001);

    await createConsentWithFiles(page, []);
    await openConsentDetail(page);
    await expectUploadRefused(
      page,
      oversized,
      uniqueName("oversized"),
      "Maximum size of files is 100 MB",
    );
  });

  test("upload jpg, png and pdf separately → each accepted and displayed", async ({
    page,
  }) => {
    const files = [
      { type: "jpg", path: JPG, name: uniqueName("type-jpg") },
      { type: "png", path: PNG, name: uniqueName("type-png") },
      { type: "pdf", path: PDF, name: uniqueName("type-pdf") },
    ];

    await test.step("Create a consent without files and open it", async () => {
      await createConsentWithFiles(page, []);
      await openConsentDetail(page);
    });

    for (const file of files) {
      await test.step(`Upload a ${file.type} file and verify it is listed`, async () => {
        await uploadFileFromDetail(page, file.path, file.name);
        await expectUploadedBadge(page, file.name);
      });
    }

    await test.step("Verify all three files are listed", async () => {
      await expect(detailFileRows(page)).toHaveCount(files.length);
    });
  });

  test('an upload that did not complete shows "Error uploading file"', async ({
    page,
  }) => {
    const fileName = uniqueName("incomplete");

    await test.step("Seed a consent with a file record whose upload never completed", async () => {
      const consentId = await createTestConsent(encounter);
      // The files API creates the record and returns a signed URL; Care
      // marks it complete only after the upload, which never happens here.
      const file = await apiRequest<{ upload_completed: boolean }>(
        "/api/v1/files/",
        {
          body: {
            original_name: "unfinished.png",
            name: fileName,
            file_type: "consent",
            file_category: "consent_attachment",
            associating_id: consentId,
            mime_type: "image/png",
          },
        },
      );
      expect(file.upload_completed).toBe(false);
    });

    await test.step("The details show the file with the Error uploading file badge", async () => {
      await goToConsentsTab(page, encounter.consentsUrl);
      await expect(consentCards(page).getByText(fileName)).toBeVisible();
      await openConsentDetail(page);
      const badge = detailFileRow(page, fileName).locator(
        '[data-slot="badge"]',
      );
      await expect(badge).toHaveText("Error uploading file");
      await expect(badge).toHaveAttribute("data-variant", "yellow");
    });
  });

  test("click View on an image attachment → preview opens", async ({
    page,
  }) => {
    const fileName = uniqueName("view");

    await test.step("Create a consent with an image and open it", async () => {
      await createConsentWithFiles(page, [{ path: PNG, name: fileName }]);
      await openConsentDetail(page);
    });

    await test.step("Click View on the image", async () => {
      await detailFileRow(page, fileName)
        .getByRole("button", { name: "View" })
        .click();
    });

    await test.step("Verify the preview shows the loaded image", async () => {
      const preview = page.getByRole("dialog", { name: "File Preview" });
      await expect(preview).toBeVisible();
      const image = preview.locator("img");
      await expect(image).toBeVisible();
      await expect(image).toHaveAttribute("src", /.+/);
      // Visibility and src don't prove the image decoded; a broken image
      // reports naturalWidth 0.
      await expect
        .poll(() =>
          image.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
        )
        .toBe(true);
    });
  });

  test("click Download on an attachment → download completes with its messages", async ({
    page,
  }) => {
    const fileName = uniqueName("download");

    await test.step("Create a consent with a file and open it", async () => {
      await createConsentWithFiles(page, [{ path: PNG, name: fileName }]);
      await openConsentDetail(page);
    });

    await test.step("Click Download and verify the download and its messages", async () => {
      const downloadPromise = page.waitForEvent("download");
      await detailFileRow(page, fileName)
        .getByRole("button", { name: "Download" })
        .click();
      await expectToast(page, "Downloading file...");
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toContain(fileName);
      await expectToast(page, "File download completed");
    });
  });

  test('create consent without files → card shows "No files attached"', async ({
    page,
  }) => {
    await test.step("Create a consent without files", async () => {
      await createConsentWithFiles(page, []);
    });

    await test.step('Verify the card shows "No files attached"', async () => {
      await expect(
        consentCards(page).getByText("No files attached"),
      ).toBeVisible();
    });
  });

  test("file uploaded from the detail page is reflected on the consent card", async ({
    page,
  }) => {
    const fileName = uniqueName("card-sync");

    await test.step("Create a consent without files and open it", async () => {
      await createConsentWithFiles(page, []);
      await openConsentDetail(page);
    });

    await test.step("Upload a file from the detail page", async () => {
      await uploadFileFromDetail(page, PNG, fileName);
      await expect(detailFileRow(page, fileName)).toBeVisible();
    });

    await test.step("Verify the consent card shows the file", async () => {
      await goToConsentsTab(page, encounter.consentsUrl);
      await expect(consentCards(page).getByText(fileName)).toBeVisible();
    });
  });

  test("consent files are not listed on the encounter Files tab", async ({
    page,
  }) => {
    const fileName = uniqueName("not-on-files-tab");

    await test.step("Create a consent with a file", async () => {
      await createConsentWithFiles(page, [{ path: PNG, name: fileName }]);
      await expect(consentCards(page).getByText(fileName)).toBeVisible();
    });

    await test.step("The encounter Files tab does not list it", async () => {
      await page.goto(encounter.consentsUrl.replace(/\/consents$/, "/files"));
      await expect(
        page.getByText("No files found", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText(fileName)).toHaveCount(0);
    });
  });
});
