import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  archiveFileViaApi,
  FILE_FIXTURES,
  fileLabel,
  type FileRecord,
  fileRow,
  openMoreActions,
  seedFile,
  waitForFilesList,
} from "tests/helper/files";
import { createTestPatient } from "tests/helper/patient";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** "Created On" as the preview shows it, without the time. */
const createdOnDate = (file: FileRecord) =>
  new Date(file.created_date).toLocaleDateString("en-US", {
    dateStyle: "long",
  });

/** The zoom of the preview image: the scale of its transform wrapper. */
const imageScale = (image: Locator) =>
  image.evaluate((element) => {
    const transform = element.parentElement?.style.transform ?? "";
    return Number(/scale\(([\d.]+)\)/.exec(transform)?.[1]);
  });

/** The rotation of the preview image, as the browser renders it. */
const imageRotation = (image: Locator) =>
  image.evaluate((element) => getComputedStyle(element).rotate);

test.describe("View or preview a file", () => {
  let facilityId: string;
  let patientId: string;

  /** Adds a file with its content to the test's patient. */
  const addFile = (name: string, fixture: string, withContent = true) =>
    seedFile({
      type: "patient",
      associatingId: patientId,
      name,
      fixture,
      withContent,
    });

  const openFiles = async (page: Page) => {
    await page.goto(`/facility/${facilityId}/patient/${patientId}/files`);
    await waitForFilesList(page);
  };

  /** Selects View in the file's row and returns the File Preview. */
  const viewFile = async (page: Page, file: FileRecord) => {
    await fileRow(page, fileLabel(file))
      .getByRole("button", { name: "View", exact: true })
      .click();
    const preview = page.getByRole("dialog", { name: "File Preview" });
    await expect(preview).toBeVisible();
    await expect(
      preview.getByText(fileLabel(file), { exact: true }),
    ).toBeVisible();
    return preview;
  };

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Preview Files");
  });

  test("offers View, Play or neither by the type of the file", async ({
    page,
  }) => {
    const suffix = faker.string.alphanumeric(6);
    const image = await addFile(`Photo ${suffix}`, FILE_FIXTURES.png, false);
    const pdf = await addFile(`Report ${suffix}`, FILE_FIXTURES.pdf, false);
    const audio = await addFile(`Voice ${suffix}`, FILE_FIXTURES.wav, false);
    const sheet = await addFile(`Chart ${suffix}`, FILE_FIXTURES.xlsx, false);

    await test.step("Each row offers the buttons of its file type", async () => {
      await openFiles(page);
      for (const [file, buttons] of [
        [image, ["View"]],
        [pdf, ["View"]],
        [audio, ["Play"]],
        [sheet, []],
      ] as const) {
        const row = fileRow(page, fileLabel(file));
        await expect(row.getByRole("button")).toHaveText([
          ...buttons,
          "", // More Actions shows only an icon.
        ]);
        await expect(
          row.getByRole("button", { name: "More Actions" }),
        ).toBeVisible();
      }
    });

    await test.step("A file without a preview is downloaded from More Actions", async () => {
      const menu = await openMoreActions(fileRow(page, fileLabel(sheet)));
      await expect(
        menu.getByRole("menuitem", { name: "Download" }),
      ).toBeVisible();
    });
  });

  test("previews an image with zoom, rotate and reset", async ({ page }) => {
    const file = await addFile(
      `Photo ${faker.string.alphanumeric(6)}`,
      FILE_FIXTURES.png,
    );
    await openFiles(page);
    const preview = await viewFile(page, file);
    const image = preview.getByRole("img", { name: fileLabel(file) });

    await test.step("The preview shows the image, its name and Created On", async () => {
      await expect(preview).toContainText(`Created On ${createdOnDate(file)}`);
      await expect(image).toBeVisible();
      // The image's bytes were read back from the storage.
      await expect
        .poll(() =>
          image.evaluate((element: HTMLImageElement) => element.naturalWidth),
        )
        .toBe(1080);
      await expect.poll(() => imageScale(image)).toBe(1);
      await expect.poll(() => imageRotation(image)).toBe("none");
    });

    await test.step("Zoom In and Zoom Out change the size; Reset restores it", async () => {
      await preview.getByRole("button", { name: "Zoom In" }).click();
      await expect.poll(() => imageScale(image)).toBeGreaterThan(1);
      await preview.getByRole("button", { name: "Reset" }).click();
      await expect.poll(() => imageScale(image)).toBe(1);
      await preview.getByRole("button", { name: "Zoom Out" }).click();
      await expect.poll(() => imageScale(image)).toBeLessThan(1);
    });

    await test.step("Rotate Right and Rotate Left turn the image; Reset restores it", async () => {
      await preview.getByRole("button", { name: "Rotate Right" }).click();
      await expect.poll(() => imageRotation(image)).toBe("90deg");
      await preview.getByRole("button", { name: "Rotate Left" }).click();
      await preview.getByRole("button", { name: "Rotate Left" }).click();
      await expect.poll(() => imageRotation(image)).toBe("-90deg");

      await preview.getByRole("button", { name: "Reset" }).click();
      await expect.poll(() => imageRotation(image)).toBe("none");
      await expect.poll(() => imageScale(image)).toBe(1);
    });

    await preview.getByRole("button", { name: "Close", exact: true }).click();
    await expect(preview).toBeHidden();
  });

  test("previews a PDF page by page", async ({ page, context }) => {
    const file = await addFile(
      `Discharge ${faker.string.alphanumeric(6)}`,
      FILE_FIXTURES.twoPagePdf,
    );
    await openFiles(page);
    const preview = await viewFile(page, file);
    const previous = preview.getByRole("button", {
      name: "Previous",
      exact: true,
    });
    const next = preview.getByRole("button", { name: "Next", exact: true });

    await test.step("The first page shows with the page count", async () => {
      await expect(preview).toContainText(`Created On ${createdOnDate(file)}`);
      await expect(preview.getByText("First page of the sample")).toBeVisible();
      await expect(preview.getByRole("button", { name: "1/2" })).toBeVisible();
      await expect(previous).toBeDisabled();
      await expect(next).toBeEnabled();
      // Print shows once pdf.js has read the file.
      await expect(
        preview.getByRole("button", { name: "Print" }),
      ).toBeVisible();
    });

    await test.step("Next and Previous move between the pages", async () => {
      await next.click();
      await expect(
        preview.getByText("Second page of the sample"),
      ).toBeVisible();
      await expect(preview.getByRole("button", { name: "2/2" })).toBeVisible();
      await expect(next).toBeDisabled();

      await previous.click();
      await expect(preview.getByText("First page of the sample")).toBeVisible();
      await expect(preview.getByRole("button", { name: "1/2" })).toBeVisible();
    });

    await test.step("Open in browser opens the file in a new tab", async () => {
      const newTab = context.waitForEvent("page");
      // The tab loads the file's signed URL from the storage. Headless
      // Chromium has no PDF viewer, so the tab itself stays blank.
      const tabNavigation = context.waitForEvent(
        "request",
        (request) =>
          request.isNavigationRequest() && /\.pdf\?/.test(request.url()),
      );
      await preview.getByRole("button", { name: "Open in browser" }).click();
      const tab = await newTab;
      expect((await tabNavigation).frame().page()).toBe(tab);
      await tab.close();
    });
  });

  test("the arrows move through the active files only", async ({ page }) => {
    const suffix = faker.string.alphanumeric(6);
    // Oldest to newest.
    const sheet = await addFile(`Sheet ${suffix}`, FILE_FIXTURES.xlsx, false);
    const older = await addFile(`Older ${suffix}`, FILE_FIXTURES.png);
    const newer = await addFile(`Newer ${suffix}`, FILE_FIXTURES.png2);
    const archived = await addFile(`Gone ${suffix}`, FILE_FIXTURES.png);
    await archiveFileViaApi(archived.id, "Duplicate");
    await openFiles(page);

    const preview = await viewFile(page, newer);
    const previousFile = preview.getByRole("button", { name: "Previous file" });
    const nextFile = preview.getByRole("button", { name: "Next file" });

    await test.step("The newest active file is the last one: the archived file is skipped", async () => {
      await expect(nextFile).toBeDisabled();
      await expect(previousFile).toBeEnabled();
    });

    await test.step("Previous file moves to the older image", async () => {
      await previousFile.click();
      await expect(
        preview.getByText(fileLabel(older), { exact: true }),
      ).toBeVisible();
      await expect(
        preview.getByRole("img", { name: fileLabel(older) }),
      ).toBeVisible();
    });

    await test.step("The first file has no preview and offers Download", async () => {
      await previousFile.click();
      await expect(
        preview.getByText(fileLabel(sheet), { exact: true }),
      ).toBeVisible();
      await expect(
        preview.getByText("Can't preview this file. Try downloading it."),
      ).toBeVisible();
      await expect(
        preview.getByRole("button", { name: "Download" }),
      ).toBeVisible();
      await expect(previousFile).toBeDisabled();
      await expect(nextFile).toBeEnabled();
    });

    await test.step("Next file moves back without the archived file", async () => {
      await nextFile.click();
      await expect(
        preview.getByText(fileLabel(older), { exact: true }),
      ).toBeVisible();
      await expect(preview.getByText(fileLabel(archived))).toHaveCount(0);
    });
  });

  test("plays an audio file in a dialog", async ({ page }) => {
    const file = await addFile(
      `Voice ${faker.string.alphanumeric(6)}`,
      FILE_FIXTURES.wav,
    );
    const dialog = page.getByRole("dialog", { name: "Play Audio" });

    await test.step("Play opens the audio file in a dialog", async () => {
      await openFiles(page);
      const row = fileRow(page, fileLabel(file));
      await expect(row.getByRole("cell").nth(1)).toHaveText("Audio");
      await row.getByRole("button", { name: "Play", exact: true }).click();
      await expect(dialog).toBeVisible();
      // The total time comes from the recording itself: two seconds.
      await expect(dialog.getByText(/\/ 0:02$/)).toBeVisible();
    });

    await test.step("Close closes the dialog", async () => {
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await expect(dialog).toBeHidden();
    });
  });

  test.fixme("the audio player starts at 0:00 before it plays", async ({
    page,
  }) => {
    // Expected "0:00 / 0:02" before playback; the player shows "0:02 / 0:02".
    // On loadedmetadata it seeks to 24 hours (to read a webm duration) after
    // durationchange has already reset the time, so the time played stays at
    // the end: src/components/Common/AudioPlayer.tsx:37-49.
    const file = await addFile(
      `Voice ${faker.string.alphanumeric(6)}`,
      FILE_FIXTURES.wav,
    );
    await openFiles(page);
    await fileRow(page, fileLabel(file))
      .getByRole("button", { name: "Play", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Play Audio" });
    await expect(
      dialog.getByText("0:00 / 0:02", { exact: true }),
    ).toBeVisible();
  });
});
