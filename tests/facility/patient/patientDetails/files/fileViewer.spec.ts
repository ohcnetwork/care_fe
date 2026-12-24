import { faker } from "@faker-js/faker";
import {
  FILE_FIXTURES,
  fileListItem,
  fileViewer,
  openPatientFilesTab,
  uploadPatientFile,
} from "tests/helper/files";
import { filterSelectButton } from "tests/helper/searchParams";
import { expectToast } from "tests/helper/ui";
import { expect, test, type Page } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

/** A unique, extension-free display name for a file uploaded by a test. */
function uniqueName(prefix: string) {
  return `${prefix}-${faker.string.alphanumeric(8)}`;
}

/** Opens a listed file in the viewer and waits for the viewer to show it. */
async function openInViewer(page: Page, displayName: string, ext: string) {
  await fileListItem(page, displayName)
    .getByRole("button", { name: `Open ${displayName}.${ext}`, exact: true })
    .click();
  const viewer = fileViewer(page, `${displayName}.${ext}`);
  await expect(viewer).toBeVisible();
  return viewer;
}

test.describe("File viewer", () => {
  test.beforeEach(async ({ page }) => {
    await openPatientFilesTab(page);
  });

  test("opens an uploaded image with who added it and its type", async ({
    page,
  }) => {
    const name = uniqueName("viewer-image");

    await test.step("Upload an image", async () => {
      await uploadPatientFile(page, FILE_FIXTURES.png, name);
      await expect(fileListItem(page, name)).toBeVisible();
    });

    const viewer = await test.step("Open it from the list", async () =>
      openInViewer(page, name, "png"));

    await test.step("Verify the image loads", async () => {
      const image = viewer.getByRole("img", { name: `${name}.png` });
      await expect(image).toBeVisible();
      await expect
        .poll(() =>
          image.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
        )
        .toBe(true);
    });

    await test.step("Verify the details panel", async () => {
      const details = viewer.getByRole("complementary", { name: "Details" });
      await expect(details).toBeVisible();
      await expect(details.getByText("Image · PNG")).toBeVisible();
      await expect(details.getByText("Uploaded By")).toBeVisible();
      await expect(details.getByText("Uploaded On")).toBeVisible();
    });

    await test.step("Close the viewer", async () => {
      await viewer.getByRole("button", { name: "Close", exact: true }).click();
      await expect(viewer).toBeHidden();
    });
  });

  test("moves between files with the arrow keys and the filmstrip, in list order", async ({
    page,
  }) => {
    await test.step("Upload two images", async () => {
      await uploadPatientFile(page, FILE_FIXTURES.png, uniqueName("viewer-a"));
      await uploadPatientFile(page, FILE_FIXTURES.png2, uniqueName("viewer-b"));
    });

    // The viewer browses the list in the order it shows: read the first two.
    const openButtons = page.getByRole("button", { name: /^Open .+\.\w+$/ });
    await expect(openButtons.nth(1)).toBeVisible();
    const [first, second] = await Promise.all(
      [0, 1].map(async (index) =>
        (await openButtons.nth(index).getAttribute("aria-label"))!.replace(
          /^Open /,
          "",
        ),
      ),
    );

    await test.step("Open the first file in the list", async () => {
      await openButtons.first().click();
      const viewer = fileViewer(page, first);
      await expect(viewer).toBeVisible();
      await expect(viewer.getByText(/^1 of \d+$/)).toBeVisible();
    });

    await test.step("Press → to show the second file", async () => {
      await page.keyboard.press("ArrowRight");
      const viewer = fileViewer(page, second);
      await expect(viewer).toBeVisible();
      await expect(viewer.getByText(/^2 of \d+$/)).toBeVisible();
    });

    await test.step("Press ← to go back", async () => {
      await page.keyboard.press("ArrowLeft");
      await expect(fileViewer(page, first)).toBeVisible();
    });

    await test.step("Pick the second file in the filmstrip", async () => {
      await fileViewer(page, first)
        .getByRole("button", { name: second, exact: true })
        .click();
      await expect(fileViewer(page, second)).toBeVisible();
    });
  });

  test("renames a file from the details panel", async ({ page }) => {
    const name = uniqueName("viewer-rename");
    const newName = uniqueName("viewer-renamed");

    await test.step("Upload an image and open it", async () => {
      await uploadPatientFile(page, FILE_FIXTURES.png, name);
      await openInViewer(page, name, "png");
    });

    await test.step("Rename it in the details panel", async () => {
      const viewer = fileViewer(page, `${name}.png`);
      await viewer.getByRole("button", { name: "Rename File" }).click();
      const nameField = viewer.getByRole("textbox", { name: "File Name" });
      await expect(nameField).toHaveValue(name);
      await nameField.fill(newName);

      const renamePromise = page.waitForResponse(
        (response) =>
          response.url().includes("/api/v1/files/") &&
          response.request().method() === "PUT",
      );
      await viewer.getByRole("button", { name: "Save", exact: true }).click();
      expect((await renamePromise).status()).toBe(200);
      await expectToast(page, "File name changed successfully");
    });

    await test.step("Verify the viewer and the list show the new name", async () => {
      const viewer = fileViewer(page, `${newName}.png`);
      await expect(viewer).toBeVisible();
      await viewer.getByRole("button", { name: "Close", exact: true }).click();
      await expect(fileListItem(page, newName)).toBeVisible();
      await expect(fileListItem(page, name)).toHaveCount(0);
    });
  });

  test("archives a file from the viewer with a suggested reason", async ({
    page,
  }) => {
    const name = uniqueName("viewer-archive");

    await test.step("Upload an image and open it", async () => {
      await uploadPatientFile(page, FILE_FIXTURES.png, name);
      await openInViewer(page, name, "png");
    });

    const viewer = fileViewer(page, `${name}.png`);

    await test.step("Archive it with a suggested reason", async () => {
      await viewer.getByRole("button", { name: "More Actions" }).click();
      await page.getByRole("menuitem", { name: "Archive" }).click();
      const panel = viewer.getByRole("complementary", { name: "Archive File" });
      await panel.getByRole("button", { name: "Duplicate upload" }).click();
      await expect(panel.getByRole("textbox", { name: /reason/i })).toHaveValue(
        "Duplicate upload",
      );

      const archivePromise = page.waitForResponse(
        (response) =>
          response.url().includes("/archive/") &&
          response.request().method() === "POST",
      );
      await panel
        .getByRole("button", { name: "Archive File", exact: true })
        .click();
      expect((await archivePromise).status()).toBe(200);
      await expectToast(page, "File archived successfully");
    });

    await test.step("Verify the viewer shows it as archived", async () => {
      await expect(viewer.getByText(/^Archived by /)).toBeVisible();
      await expect(viewer.getByText("Duplicate upload").first()).toBeVisible();
      await expect(
        viewer.getByRole("button", { name: "Rename File" }),
      ).toHaveCount(0);
    });

    await test.step("Verify it leaves the active files", async () => {
      await viewer.getByRole("button", { name: "Close", exact: true }).click();
      await filterSelectButton(page, "Status").click();
      await page
        .getByRole("menuitemradio", { name: "Active", exact: true })
        .click();
      await expect(fileListItem(page, name)).toHaveCount(0);
    });
  });

  test("won't archive without a reason, and cancel keeps the file", async ({
    page,
  }) => {
    const name = uniqueName("viewer-keep");

    await test.step("Upload an image and open it", async () => {
      await uploadPatientFile(page, FILE_FIXTURES.png, name);
      await openInViewer(page, name, "png");
    });

    const viewer = fileViewer(page, `${name}.png`);

    await test.step("Start archiving without a reason", async () => {
      await viewer
        .getByRole("button", { name: "Archive", exact: true })
        .click();
      const panel = viewer.getByRole("complementary", { name: "Archive File" });
      await expect(
        panel.getByRole("button", { name: "Archive File", exact: true }),
      ).toBeDisabled();
      await panel.getByRole("button", { name: "Cancel", exact: true }).click();
    });

    await test.step("Verify the file isn't archived", async () => {
      await expect(
        viewer.getByRole("complementary", { name: "Details" }),
      ).toBeVisible();
      await expect(viewer.getByText(/^Archived by /)).toHaveCount(0);
      await viewer.getByRole("button", { name: "Close", exact: true }).click();
      await expect(
        fileListItem(page, name).getByRole("button", { name: /Archived/ }),
      ).toHaveCount(0);
    });
  });

  test("offers a download for a file it can't preview", async ({ page }) => {
    const name = uniqueName("viewer-sheet");

    await test.step("Upload a spreadsheet and open it", async () => {
      await uploadPatientFile(page, FILE_FIXTURES.xlsx, name);
      await openInViewer(page, name, "xlsx");
    });

    await test.step("Verify the no-preview state", async () => {
      const viewer = fileViewer(page, `${name}.xlsx`);
      await expect(
        viewer.getByRole("heading", {
          name: "Preview isn't available for XLSX files",
        }),
      ).toBeVisible();
      await expect(
        viewer.getByRole("button", { name: `Download ${name}.xlsx` }),
      ).toBeVisible();
    });
  });

  test("shows a retry, not a broken page, when a PDF can't be loaded", async ({
    page,
  }) => {
    const name = uniqueName("viewer-broken");

    await test.step("Upload a PDF, then make storage fail", async () => {
      await uploadPatientFile(page, FILE_FIXTURES.pdf, name);
      // Signed storage reads carry an S3 signature; fail every one of them.
      await page.route(/X-Amz-Signature/, (route) =>
        route.request().method() === "GET"
          ? route.fulfill({ status: 500, body: "" })
          : route.fallback(),
      );
      await openInViewer(page, name, "pdf");
    });

    await test.step("Verify the viewer offers a retry", async () => {
      const viewer = fileViewer(page, `${name}.pdf`);
      await expect(
        viewer.getByRole("heading", { name: "Couldn't load this file" }),
      ).toBeVisible();
      await expect(
        viewer.getByRole("button", { name: "Try Again" }),
      ).toBeVisible();
      // Only a PDF that pdf.js has parsed can be printed.
      await expect(
        viewer.getByRole("button", { name: "Print", exact: true }),
      ).toBeDisabled();
    });
  });

  test("won't print a PDF that fails to load when shown again", async ({
    page,
  }) => {
    const name = uniqueName("viewer-reprint");

    await test.step("Upload an image, then a PDF, and open the PDF", async () => {
      // The list shows the newest first, so the image follows the PDF.
      await uploadPatientFile(page, FILE_FIXTURES.png, uniqueName("viewer"));
      await uploadPatientFile(page, FILE_FIXTURES.pdf, name);
      const viewer = await openInViewer(page, name, "pdf");
      await expect(
        viewer.getByRole("button", { name: "Print", exact: true }),
      ).toBeEnabled();
    });

    await test.step("Pick the open PDF in the filmstrip again", async () => {
      const viewer = fileViewer(page, `${name}.pdf`);
      await viewer
        .getByRole("button", { name: `${name}.pdf`, exact: true })
        .click();
      // The same view stays, so it can still be printed.
      await expect(
        viewer.getByRole("button", { name: "Print", exact: true }),
      ).toBeEnabled();
    });

    await test.step("Make storage fail, move on and come back", async () => {
      await page.route(/X-Amz-Signature/, (route) =>
        route.request().method() === "GET"
          ? route.fulfill({ status: 500, body: "" })
          : route.fallback(),
      );
      await page.keyboard.press("ArrowRight");
      await expect(fileViewer(page, `${name}.pdf`)).toBeHidden();
      await page.keyboard.press("ArrowLeft");
    });

    await test.step("Verify Print is off for the PDF that failed", async () => {
      const viewer = fileViewer(page, `${name}.pdf`);
      await expect(
        viewer.getByRole("heading", { name: "Couldn't load this file" }),
      ).toBeVisible();
      await expect(
        viewer.getByRole("button", { name: "Print", exact: true }),
      ).toBeDisabled();
    });
  });

  test("previews a CSV file as a read-only table", async ({ page }) => {
    const name = uniqueName("viewer-csv");

    await test.step("Upload a CSV file and open it", async () => {
      await uploadPatientFile(page, FILE_FIXTURES.csv, name);
      await openInViewer(page, name, "csv");
    });

    await test.step("Verify its rows show as a table", async () => {
      const viewer = fileViewer(page, `${name}.csv`);
      await expect(viewer.getByText("3 rows · 4 columns")).toBeVisible();
      await expect(viewer.getByText("Read-only preview")).toBeVisible();
      const table = viewer.getByRole("table");
      await expect(table.getByRole("columnheader")).toHaveText([
        "Time",
        "Pulse",
        "SpO2",
        "Note",
      ]);
      // A quoted comma stays inside its cell.
      await expect(table.getByRole("row").nth(1).getByRole("cell")).toHaveText([
        "08:00",
        "72",
        "98",
        "Resting, calm",
      ]);
    });
  });

  test("shows files as a grid, with thumbnails for images", async ({
    page,
  }) => {
    const image = uniqueName("viewer-grid-image");
    const pdf = uniqueName("viewer-grid-pdf");

    await test.step("Upload an image and a PDF", async () => {
      await uploadPatientFile(page, FILE_FIXTURES.png, image);
      await uploadPatientFile(page, FILE_FIXTURES.pdf, pdf);
    });

    const gridView = page.getByRole("button", { name: "Grid view" });

    await test.step("Switch to the grid view", async () => {
      await gridView.click();
      await expect(gridView).toHaveAttribute("aria-pressed", "true");
    });

    await test.step("Verify the image shows its thumbnail and the PDF its icon", async () => {
      const thumbnail = fileListItem(page, image).locator("img");
      await expect(thumbnail).toBeVisible();
      // The thumbnail's bytes were read back from the storage.
      await expect
        .poll(() =>
          thumbnail.evaluate(
            (element: HTMLImageElement) => element.naturalWidth,
          ),
        )
        .toBeGreaterThan(0);
      await expect(fileListItem(page, pdf).locator("img")).toHaveCount(0);
    });

    await test.step("A card opens its file in the viewer", async () => {
      await fileListItem(page, image)
        .getByRole("button", { name: `Open ${image}.png`, exact: true })
        .click();
      const viewer = fileViewer(page, `${image}.png`);
      await expect(viewer).toBeVisible();
      await viewer.getByRole("button", { name: "Close", exact: true }).click();
      await expect(viewer).toBeHidden();
    });

    await test.step("The grid view stays after a reload", async () => {
      await page.reload();
      await expect(gridView).toHaveAttribute("aria-pressed", "true");
      await expect(fileListItem(page, image).locator("img")).toBeVisible();
    });
  });

  test("shows a PDF with its page count and zoom tools", async ({ page }) => {
    const name = uniqueName("viewer-pdf");

    await test.step("Upload a PDF and open it", async () => {
      await uploadPatientFile(page, FILE_FIXTURES.pdf, name);
      await openInViewer(page, name, "pdf");
    });

    await test.step("Verify the document tools", async () => {
      const tools = fileViewer(page, `${name}.pdf`).getByRole("toolbar", {
        name: "Document tools",
      });
      await expect(tools).toBeVisible();
      await expect(tools.getByText("of 1")).toBeVisible();
      await expect(
        tools.getByRole("textbox", { name: "Page number" }),
      ).toHaveValue("1");
      await expect(
        tools.getByRole("button", { name: "Zoom In", exact: true }),
      ).toBeEnabled();
      await expect(
        fileViewer(page, `${name}.pdf`).getByRole("button", {
          name: "Print",
          exact: true,
        }),
      ).toBeEnabled();
    });
  });
});
