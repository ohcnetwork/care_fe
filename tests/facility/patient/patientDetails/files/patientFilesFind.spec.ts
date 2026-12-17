import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  adminDisplayName,
  archiveFileViaApi,
  expectFileRow,
  FILE_FIXTURES,
  fileLabel,
  fileRow,
  fileRows,
  listDate,
  listDateTime,
  seedFile,
  waitForFilesList,
  type FileRecord,
} from "tests/helper/files";
import { createTestPatient } from "tests/helper/patient";
import { filterSelectButton } from "tests/helper/searchParams";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Find a patient file", () => {
  let facilityId: string;
  let patientId: string;

  const filesUrl = () => `/facility/${facilityId}/patient/${patientId}/files`;
  const searchBox = (page: Page) =>
    page.getByRole("textbox", { name: "Search files" });
  /** A sub-tab of the Files tab ("Files" or "Reports"). */
  const subTab = (page: Page, name: "Files" | "Reports") =>
    page
      .getByRole("tablist")
      .filter({ has: page.getByRole("tab", { name: "Reports" }) })
      .getByRole("tab", { name, exact: true });

  /** Adds a file record (no content) to the test's patient. */
  const addFile = (name: string, fixture: string) =>
    seedFile({
      type: "patient",
      associatingId: patientId,
      name,
      fixture,
      withContent: false,
    });

  /** Types in Search files and waits for the list request with that name. */
  const search = async (page: Page, text: string) => {
    const listResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/v1/files/" &&
        url.searchParams.get("name") === text
      );
    });
    await searchBox(page).fill(text);
    expect((await listResponse).status()).toBe(200);
  };

  /** Expects exactly these files in the list, in this order. */
  const expectListed = async (page: Page, files: FileRecord[]) => {
    await expect(fileRows(page)).toHaveCount(files.length);
    for (const [i, file] of files.entries()) {
      await expect(
        fileRows(page).nth(i).getByText(fileLabel(file), { exact: true }),
      ).toBeVisible();
    }
  };

  /** The open tooltip (Base UI's popup has no tooltip role). */
  const tooltip = (page: Page) => page.locator('[data-slot="tooltip-content"]');

  const expectEmpty = async (page: Page, description: string) => {
    await expect(
      page.getByText("No files found", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(description, { exact: true })).toBeVisible();
    await expect(fileRows(page)).toHaveCount(0);
  };

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Find Files");
  });

  test("lists each file with its type, uploader and date, newest first", async ({
    page,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    // Created one after the other, so each is newer than the one before.
    const image = await addFile(`Wound photo ${suffix}`, FILE_FIXTURES.png);
    const pdf = await addFile(`Lab report ${suffix}`, FILE_FIXTURES.pdf);
    const audio = await addFile(`Voice note ${suffix}`, FILE_FIXTURES.wav);
    const sheet = await addFile(`Fluid chart ${suffix}`, FILE_FIXTURES.xlsx);
    const sharedBy = await adminDisplayName();

    await test.step("The Files sub-tab lists the files newest first", async () => {
      await page.goto(filesUrl());
      await waitForFilesList(page);
      await expect(subTab(page, "Files")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expectListed(page, [sheet, audio, pdf, image]);
    });

    await test.step("Each row shows its type, uploader and date", async () => {
      for (const [file, type] of [
        [image, "Image"],
        [pdf, "Document"],
        [audio, "Audio"],
        [sheet, "Other"],
      ] as const) {
        await expectFileRow(fileRow(page, fileLabel(file)), {
          type,
          sharedBy,
          date: listDate(file.created_date),
        });
      }
      await expect(page.getByText("Showing 1–4 of 4 files")).toBeVisible();
    });

    await test.step("The date shows the full date and time on hover", async () => {
      await fileRow(page, fileLabel(image))
        .getByText(listDate(image.created_date), { exact: true })
        .hover();
      await expect(tooltip(page)).toHaveText(listDateTime(image.created_date));
    });
  });

  test("searches by part of the name in any case", async ({ page }) => {
    const suffix = faker.string.alphanumeric(8);
    const xray = await addFile(`Chest X-ray ${suffix}`, FILE_FIXTURES.png);
    const blood = await addFile(`Blood report ${suffix}`, FILE_FIXTURES.pdf);
    const ct = await addFile(`chest CT ${suffix}`, FILE_FIXTURES.png);

    await page.goto(filesUrl());
    await waitForFilesList(page);
    await expectListed(page, [ct, blood, xray]);

    await test.step("Part of the name, in another case, finds both chest files", async () => {
      await search(page, "CHEST");
      await expectListed(page, [ct, xray]);
      await expect(page.getByText("Showing 1–2 of 2 files")).toBeVisible();
      await expect(page).toHaveURL(/[?&]name=CHEST(&|$)/);
    });

    await test.step("A more precise search finds one file", async () => {
      await search(page, "x-RAY");
      await expectListed(page, [xray]);
    });

    await test.step("A search that matches nothing explains the empty list", async () => {
      await search(page, `no match ${suffix}`);
      await expectEmpty(page, "Try adjusting your filters or search");
    });

    await test.step("Changing sub-tabs clears the search", async () => {
      await subTab(page, "Reports").click();
      await expect(subTab(page, "Reports")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(searchBox(page)).toBeHidden();
      await subTab(page, "Files").click();
      await waitForFilesList(page);
      await expect(searchBox(page)).toHaveValue("");
      await expectListed(page, [ct, blood, xray]);
    });
  });

  test("explains an empty list", async ({ page }) => {
    await test.step("A patient without files is asked to upload one", async () => {
      await page.goto(filesUrl());
      await waitForFilesList(page);
      await expectEmpty(
        page,
        "Upload a file to keep it alongside this record.",
      );
      await expect(page.getByText(/^Showing /)).toHaveCount(0);
    });

    await test.step("With a status filter, Care suggests changing the filter instead", async () => {
      await filterSelectButton(page, "Status").click();
      await page
        .getByRole("menuitemradio", { name: "Archived", exact: true })
        .click();
      await expect(filterSelectButton(page, "Status")).toContainText(
        "Archived",
      );
      await expectEmpty(page, "Try adjusting your filters or search");
    });
  });

  test("an archived file shows why it was archived", async ({ page }) => {
    const suffix = faker.string.alphanumeric(8);
    const reason = `Uploaded to the wrong patient ${suffix}`;
    const seeded = await addFile(`Old referral ${suffix}`, FILE_FIXTURES.pdf);
    const archived = await archiveFileViaApi(seeded.id, reason);
    const archivedBy = await adminDisplayName();
    const archivedAt = listDateTime(archived.archived_datetime ?? "");

    await page.goto(filesUrl());
    await waitForFilesList(page);
    const row = fileRow(page, fileLabel(seeded));

    await test.step("The row has an Archived badge and no More Actions", async () => {
      await expect(row.getByRole("button", { name: "Archived" })).toBeVisible();
      await expect(
        row.getByRole("button", { name: "More Actions" }),
      ).toHaveCount(0);
    });

    await test.step("The badge shows the reason, who archived it and when", async () => {
      await row.getByRole("button", { name: "Archived" }).hover();
      await expect(tooltip(page)).toContainText("Archived reason");
      await expect(tooltip(page)).toContainText(reason);
      await expect(tooltip(page)).toContainText(
        `Archived by ${archivedBy} · ${archivedAt}`,
      );
    });

    await test.step("View opens the Archived file dialog", async () => {
      await row.getByRole("button", { name: "View", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Archived file" });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(fileLabel(seeded))).toBeVisible();
      await expect(dialog.getByText("Archived reason:")).toBeVisible();
      await expect(dialog.getByText(reason)).toBeVisible();
      await expect(
        dialog.getByText(`Archived by: ${archivedBy}`),
      ).toBeVisible();
      await expect(
        dialog.getByText(`Archived at: ${archivedAt}`),
      ).toBeVisible();
      // The dialog does not show the file itself.
      await expect(dialog.getByRole("img")).toHaveCount(0);
      await expect(
        dialog.getByRole("button", { name: "Download" }),
      ).toHaveCount(0);

      await dialog
        .locator('[data-slot="dialog-footer"]')
        .getByRole("button", { name: "Close" })
        .click();
      await expect(dialog).toBeHidden();
    });
  });
});
