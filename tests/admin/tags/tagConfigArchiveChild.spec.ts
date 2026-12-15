import { faker } from "@faker-js/faker";
import { type Page, expect, test } from "@playwright/test";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

const uniqueName = (prefix: string) =>
  `${prefix} ${faker.word.noun()} ${Date.now()}`;

const displayNameField = (page: Page) =>
  page.getByRole("textbox", { name: "Display name *" });

/**
 * Creates a parent tag from the list page and opens its detail view.
 * `TagConfigView` renders the "Child tags" card only for a tag without a
 * parent, so the archive flow is only reachable from a parent's detail page.
 */
async function createParentTagAndOpen(page: Page, parentName: string) {
  await page.goto("/admin/tag_config");

  await page.getByRole("button", { name: "Add tag config" }).click();
  await displayNameField(page).fill(parentName);
  await page.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Admin" }).click();
  await page
    .getByRole("textbox", { name: "Description" })
    .fill(faker.lorem.sentence());
  await page
    .getByRole("combobox")
    .filter({ hasText: "Select Organization" })
    .click();
  await page.getByRole("option", { name: "Administrator" }).click();
  await page.getByRole("button", { name: "Create tag config" }).click();
  await expectToast(page, "Tag Config created successfully");

  await page
    .getByRole("textbox", { name: "Search tag configs" })
    .fill(parentName);
  const parentRow = page.getByRole("row").filter({ hasText: parentName });
  await expect(parentRow).toHaveCount(1);
  await parentRow.getByRole("button", { name: "View" }).click();

  await expect(page.getByRole("heading", { name: parentName })).toBeVisible();
  await expect(page.getByText("Child tags")).toBeVisible();
}

/**
 * Adds a single child tag to the open parent detail page.
 *
 * Exactly one active child is seeded on purpose: every desktop row renders its
 * own `ConfirmActionDialog` bound to one shared `tagConfigToArchive` state, so
 * with two or more active children a single click would open several dialogs
 * at once.
 */
async function createChildTag(page: Page, childName: string) {
  await page.getByRole("button", { name: "Add child tag" }).click();
  // The sheet resets the form once the parent tag resolves, which would wipe a
  // name typed before that, so wait for the parent-derived info box first.
  await expect(page.getByText("Creating child tag for")).toBeVisible();
  await displayNameField(page).fill(childName);
  await page.getByRole("button", { name: "Create tag config" }).click();
  await expectToast(page, "Tag Config created successfully");

  const childRow = page.getByRole("row").filter({ hasText: childName });
  await expect(childRow).toHaveCount(1);
  return childRow;
}

test.describe("Tag config child archive", () => {
  let parentName: string;
  let childName: string;

  test.beforeEach(async ({ page }) => {
    parentName = uniqueName("Archive Parent");
    childName = uniqueName("Archive Child");
    await createParentTagAndOpen(page, parentName);
  });

  test("archives an active child tag and removes its archive action", async ({
    page,
  }) => {
    let childRow = await test.step("Seed one active child tag", async () => {
      const row = await createChildTag(page, childName);
      await expect(row.getByText("Active", { exact: true })).toBeVisible();
      return row;
    });

    await test.step("Open the archive confirmation", async () => {
      await childRow.getByRole("button", { name: "Archive" }).click();

      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toHaveCount(1);
      await expect(
        dialog.getByRole("heading", { name: "Archive Child Tag" }),
      ).toBeVisible();
      await expect(dialog).toContainText(
        `Are you sure you want to archive ${childName} child tag? This action cannot be undone.`,
      );
    });

    await test.step("Confirm and verify the update is persisted", async () => {
      const archiveRequest = page.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          /\/api\/v1\/tag_config\/[^/]+\/$/.test(
            new URL(response.url()).pathname,
          ),
      );

      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: /^Archive/ })
        .click();

      const response = await archiveRequest;
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON()).toMatchObject({
        display: childName,
        status: "archived",
      });

      await expectToast(page, "Child tag archived successfully");
    });

    await test.step("Verify the archive action is no longer offered", async () => {
      // The children query sends no status filter, so whether the backend keeps
      // returning an archived child is a server-side question. Either way the
      // row must no longer offer Archive (`config.status !== "archived"`).
      childRow = page.getByRole("row").filter({ hasText: childName });
      await expect(
        childRow.getByRole("button", { name: "Archive" }),
      ).toHaveCount(0);

      await page.reload();
      await expect(page.getByText("Child tags")).toBeVisible();
      await expect(
        page
          .getByRole("row")
          .filter({ hasText: childName })
          .getByRole("button", { name: "Archive" }),
      ).toHaveCount(0);
    });
  });

  test("keeps the child tag active when the archive dialog is cancelled", async ({
    page,
  }) => {
    const childRow = await test.step("Seed one active child tag", async () => {
      return createChildTag(page, childName);
    });

    await test.step("Cancel the archive confirmation", async () => {
      await childRow.getByRole("button", { name: "Archive" }).click();

      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toHaveCount(1);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    });

    await test.step("Verify the child is still active", async () => {
      await expect(childRow.getByText("Active", { exact: true })).toBeVisible();
      await expect(
        childRow.getByRole("button", { name: "Archive" }),
      ).toBeVisible();

      await page.reload();
      await expect(page.getByText("Child tags")).toBeVisible();
      const reloadedRow = page.getByRole("row").filter({ hasText: childName });
      await expect(
        reloadedRow.getByText("Active", { exact: true }),
      ).toBeVisible();
    });
  });
});
