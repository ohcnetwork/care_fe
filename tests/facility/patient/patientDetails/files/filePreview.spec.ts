import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  archiveFileViaApi,
  FILE_FIXTURES,
  fileLabel,
  type FileRecord,
  fileRow,
  fileViewer,
  listDateTime,
  openMoreActions,
  seedFile,
  waitForFilesList,
} from "tests/helper/files";
import { createTestPatient } from "tests/helper/patient";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** The zoom the image tools show: 100 for "100%". */
const zoomPercent = async (viewer: Locator) =>
  Number(
    (
      await viewer
        .getByRole("toolbar", { name: "Image tools" })
        .getByText(/^\d+%$/)
        .textContent()
    )?.replace("%", ""),
  );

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

  /** Opens the file from its row and returns the viewer, named after it. */
  const viewFile = async (page: Page, file: FileRecord) => {
    await fileRow(page, fileLabel(file))
      .getByRole("button", { name: `Open ${fileLabel(file)}`, exact: true })
      .click();
    const viewer = fileViewer(page, fileLabel(file));
    await expect(viewer).toBeVisible();
    return viewer;
  };

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Preview Files");
  });

  test("opens every file from its row, and offers Download there", async ({
    page,
  }) => {
    const suffix = faker.string.alphanumeric(6);
    const image = await addFile(`Photo ${suffix}`, FILE_FIXTURES.png, false);
    const pdf = await addFile(`Report ${suffix}`, FILE_FIXTURES.pdf, false);
    const audio = await addFile(`Voice ${suffix}`, FILE_FIXTURES.wav, false);
    const sheet = await addFile(`Chart ${suffix}`, FILE_FIXTURES.xlsx, false);

    await test.step("Each row opens its file and offers Download and More Actions", async () => {
      await openFiles(page);
      for (const file of [image, pdf, audio, sheet]) {
        const row = fileRow(page, fileLabel(file));
        await expect(
          row.getByRole("button", { name: `Open ${fileLabel(file)}` }),
        ).toBeVisible();
        await expect(
          row.getByRole("button", { name: `Download ${fileLabel(file)}` }),
        ).toBeVisible();
        await expect(
          row.getByRole("button", { name: "More Actions" }),
        ).toBeVisible();
      }
    });

    await test.step("More Actions offers Download too", async () => {
      const menu = await openMoreActions(fileRow(page, fileLabel(sheet)));
      await expect(
        menu.getByRole("menuitem", { name: "Download" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("A file without a preview opens with Download", async () => {
      const viewer = await viewFile(page, sheet);
      await expect(
        viewer.getByRole("heading", {
          name: "Preview isn't available for XLSX files",
        }),
      ).toBeVisible();
      await expect(
        viewer.getByRole("button", {
          name: `Download ${fileLabel(sheet)}`,
        }),
      ).toBeVisible();
    });
  });

  test("previews an image with zoom and rotate", async ({ page }) => {
    const file = await addFile(
      `Photo ${faker.string.alphanumeric(6)}`,
      FILE_FIXTURES.png,
    );
    await openFiles(page);
    const viewer = await viewFile(page, file);
    const image = viewer.getByRole("img", { name: fileLabel(file) });
    const tools = viewer.getByRole("toolbar", { name: "Image tools" });
    let fitted = 0;

    await test.step("The viewer shows the image and when it was uploaded", async () => {
      await expect(viewer).toContainText(
        `Uploaded On${listDateTime(file.created_date)}`,
      );
      await expect(image).toBeVisible();
      // The image's bytes were read back from the storage.
      await expect
        .poll(() =>
          image.evaluate((element: HTMLImageElement) => element.naturalWidth),
        )
        .toBe(1080);
      await expect.poll(() => zoomPercent(viewer)).toBeGreaterThan(0);
      fitted = await zoomPercent(viewer);
      await expect(image).toHaveAttribute("style", /rotate\(0deg\)/);
    });

    await test.step("Zoom In and Zoom Out change the size; Fit to screen restores it", async () => {
      await tools.getByRole("button", { name: "Zoom In" }).click();
      await expect.poll(() => zoomPercent(viewer)).toBeGreaterThan(fitted);
      // The zoom label turns into Fit to screen too; use the tool's own button.
      await tools.getByRole("button", { name: "Fit to screen" }).last().click();
      await expect.poll(() => zoomPercent(viewer)).toBe(fitted);
      await tools.getByRole("button", { name: "Zoom Out" }).click();
      await expect.poll(() => zoomPercent(viewer)).toBeLessThan(fitted);
    });

    await test.step("Rotate Right and Rotate Left turn the image", async () => {
      await tools.getByRole("button", { name: "Rotate Right" }).click();
      await expect(image).toHaveAttribute("style", /rotate\(90deg\)/);
      await tools.getByRole("button", { name: "Rotate Left" }).click();
      await tools.getByRole("button", { name: "Rotate Left" }).click();
      await expect(image).toHaveAttribute("style", /rotate\(-90deg\)/);
    });

    await viewer.getByRole("button", { name: "Close", exact: true }).click();
    await expect(viewer).toBeHidden();
  });

  test("previews a PDF page by page", async ({ page, context }) => {
    const file = await addFile(
      `Discharge ${faker.string.alphanumeric(6)}`,
      FILE_FIXTURES.twoPagePdf,
    );
    await openFiles(page);
    const viewer = await viewFile(page, file);
    const tools = viewer.getByRole("toolbar", { name: "Document tools" });
    const numberField = tools.getByRole("textbox", { name: "Page number" });

    await test.step("The first page shows with the page count", async () => {
      await expect(viewer).toContainText(
        `Uploaded On${listDateTime(file.created_date)}`,
      );
      await expect(viewer.getByText("First page of the sample")).toBeVisible();
      await expect(tools.getByText("of 2")).toBeVisible();
      await expect(numberField).toHaveValue("1");
      // Print turns on once pdf.js has read the file.
      await expect(
        viewer.getByRole("button", { name: "Print", exact: true }),
      ).toBeEnabled();
    });

    await test.step("The page list and the page number move between the pages", async () => {
      await viewer.getByRole("button", { name: "Go to page 2" }).click();
      await expect(viewer.getByText("Second page of the sample")).toBeVisible();
      await expect(numberField).toHaveValue("2");

      await numberField.fill("1");
      await numberField.press("Enter");
      await expect(viewer.getByText("First page of the sample")).toBeVisible();
      await expect(numberField).toHaveValue("1");
    });

    await test.step("Open in new tab opens the file in a new tab", async () => {
      const newTab = context.waitForEvent("page");
      // The tab loads the file's signed URL from the storage. Headless
      // Chromium has no PDF viewer, so the tab itself stays blank.
      const tabNavigation = context.waitForEvent(
        "request",
        (request) =>
          request.isNavigationRequest() && /\.pdf\?/.test(request.url()),
      );
      await viewer.getByRole("button", { name: "Open in new tab" }).click();
      const tab = await newTab;
      expect((await tabNavigation).frame().page()).toBe(tab);
      await tab.close();
    });
  });

  test("the arrows move through the listed files, archived ones read-only", async ({
    page,
  }) => {
    const suffix = faker.string.alphanumeric(6);
    // Oldest to newest; the list shows the newest first.
    const sheet = await addFile(`Sheet ${suffix}`, FILE_FIXTURES.xlsx, false);
    const older = await addFile(`Older ${suffix}`, FILE_FIXTURES.png);
    const newer = await addFile(`Newer ${suffix}`, FILE_FIXTURES.png2);
    const archived = await addFile(`Gone ${suffix}`, FILE_FIXTURES.png);
    await archiveFileViaApi(archived.id, "Duplicate");
    await openFiles(page);

    const viewer = await viewFile(page, newer);
    // The header's arrows; an image also has a pair beside it on the stage.
    const previousFile = page
      .getByRole("button", { name: "Previous file" })
      .first();
    const nextFile = page.getByRole("button", { name: "Next file" }).first();

    await test.step("The viewer follows the list: the newer image is second of four", async () => {
      await expect(viewer.getByText("2 of 4", { exact: true })).toBeVisible();
      await expect(previousFile).toBeEnabled();
      await expect(nextFile).toBeEnabled();
    });

    await test.step("Previous file moves to the archived file, shown read-only", async () => {
      await previousFile.click();
      const archivedViewer = fileViewer(page, fileLabel(archived));
      await expect(archivedViewer).toBeVisible();
      await expect(
        archivedViewer.getByText(
          "Read-only. Archived files stay in the record.",
        ),
      ).toBeVisible();
      await expect(previousFile).toBeDisabled();
    });

    await test.step("Next file moves back down the list to the older image", async () => {
      await nextFile.click();
      await expect(fileViewer(page, fileLabel(newer))).toBeVisible();
      await nextFile.click();
      const olderViewer = fileViewer(page, fileLabel(older));
      await expect(
        olderViewer.getByRole("img", { name: fileLabel(older) }),
      ).toBeVisible();
    });

    await test.step("The last file has no preview and offers Download", async () => {
      await nextFile.click();
      const sheetViewer = fileViewer(page, fileLabel(sheet));
      await expect(
        sheetViewer.getByRole("heading", {
          name: "Preview isn't available for XLSX files",
        }),
      ).toBeVisible();
      await expect(
        sheetViewer.getByRole("button", {
          name: `Download ${fileLabel(sheet)}`,
        }),
      ).toBeVisible();
      await expect(nextFile).toBeDisabled();
      await expect(previousFile).toBeEnabled();
    });
  });

  test("plays an audio file in the viewer", async ({ page }) => {
    const file = await addFile(
      `Voice ${faker.string.alphanumeric(6)}`,
      FILE_FIXTURES.wav,
    );

    await test.step("Opening the audio file shows its player", async () => {
      await openFiles(page);
      await expect(fileRow(page, fileLabel(file))).toContainText("Audio");
      const viewer = await viewFile(page, file);
      await expect(
        viewer.getByRole("button", { name: "Play", exact: true }),
      ).toBeVisible();
      // The total time comes from the recording itself: two seconds.
      await expect(
        viewer.getByRole("slider", { name: "Seek" }),
      ).toHaveAttribute("aria-valuetext", /\/ 0:02$/);
    });

    await test.step("Close closes the viewer", async () => {
      const viewer = fileViewer(page, fileLabel(file));
      await viewer.getByRole("button", { name: "Close", exact: true }).click();
      await expect(viewer).toBeHidden();
    });
  });
});
