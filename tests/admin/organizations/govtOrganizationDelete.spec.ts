import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Governance organization cards — and so the Delete action — only render in the
 * detail panel of a selected organization, where they list its *children*.
 * The `/admin/organizations/govt` list itself shows the sidebar tree only, so
 * every delete journey needs a seeded parent plus a child to remove.
 */

function governanceTree(page: Page) {
  return page.locator("aside").filter({ has: page.getByRole("combobox") });
}

function childCards(page: Page) {
  // Only the child organization cards carry a heading, so this keeps the
  // locator off any other card the detail panel may render.
  return page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading") });
}

function childCard(page: Page, orgName: string) {
  return childCards(page).filter({
    has: page.getByRole("heading", { name: orgName, exact: true }),
  });
}

function panelSearch(page: Page) {
  return page.getByRole("textbox", {
    name: "Search by department/team name",
    exact: true,
  });
}

async function gotoGovtList(page: Page) {
  await page.goto("/admin/organizations/govt");
  await expect(governanceTree(page).getByRole("combobox")).toBeVisible();
}

/**
 * Creates an organization through the real "Add Organization" sheet.
 * The detail page renders two such buttons: the header one creates a root,
 * the panel one (last in the DOM) creates a child of the open organization.
 */
async function createGovtOrganization(
  page: Page,
  orgName: string,
  asChild = false,
) {
  const triggers = page.getByRole("button", { name: "Add Organization" });
  await (asChild ? triggers.last() : triggers.first()).click();

  const sheet = page.getByRole("dialog");
  await expect(
    sheet.getByRole("heading", { name: "Add Organization" }),
  ).toBeVisible();

  const submit = sheet.getByRole("button", { name: "Create Organization" });
  await expect(submit).toBeDisabled();
  await sheet.getByRole("textbox", { name: "Name", exact: true }).fill(orgName);
  await expect(submit).toBeEnabled();

  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/organization/" &&
      response.request().method() === "POST" &&
      response.request().postDataJSON()?.name === orgName,
  );
  await submit.click();
  expect((await created).ok()).toBeTruthy();
  await expect(sheet).toBeHidden();
}

/** Opens a root organization's detail page from the sidebar picker. */
async function openRootDetail(page: Page, orgName: string) {
  await governanceTree(page).getByRole("combobox").click();
  await page
    .getByRole("combobox", { name: "Search", exact: true })
    .fill(orgName);
  await page.getByRole("option", { name: orgName, exact: true }).click();

  await expect(page).toHaveURL(/\/admin\/organizations\/govt\/[^/]+$/);
  await expect(
    page.getByRole("heading", { name: orgName, exact: true }),
  ).toBeVisible();
  await expect(panelSearch(page)).toBeVisible();
  return page.url();
}

/** Seeds a root organization with one child and returns the parent detail URL. */
async function seedParentWithChild(
  page: Page,
  parentName: string,
  childName: string,
) {
  await gotoGovtList(page);
  await createGovtOrganization(page, parentName);
  const parentUrl = await openRootDetail(page, parentName);
  await createGovtOrganization(page, childName, true);
  await expect(childCard(page, childName)).toBeVisible();
  return parentUrl;
}

async function openDeleteDialog(page: Page, orgName: string) {
  await childCard(page, orgName)
    .getByRole("button", { name: "More options", exact: true })
    .click();
  const item = page.getByRole("menuitem", { name: "Delete", exact: true });
  await expect(item).toBeEnabled();
  await item.click();

  const dialog = page.getByRole("alertdialog", { name: "Delete Organization" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText(`Are you sure you want to delete ${orgName}?`, {
      exact: true,
    }),
  ).toBeVisible();
  return dialog;
}

test.describe("Governance organization delete", () => {
  test("deletes a child organization from its parent's panel", async ({
    page,
  }) => {
    const parentName = `Delete parent ${faker.string.uuid()}`;
    const childName = `Delete child ${faker.string.uuid()}`;
    let parentUrl = "";

    await test.step("Seed a parent organization with one child", async () => {
      parentUrl = await seedParentWithChild(page, parentName, childName);
    });

    await test.step("Confirm the delete dialog", async () => {
      const dialog = await openDeleteDialog(page, childName);

      const deleted = page.waitForResponse(
        (response) =>
          response.request().method() === "DELETE" &&
          /^\/api\/v1\/organization\/[^/]+\/$/.test(
            new URL(response.url()).pathname,
          ),
      );
      // The confirm button also holds a keyboard-shortcut badge, so its
      // accessible name is "Delete" plus the shortcut glyphs.
      await dialog.getByRole("button", { name: /^Delete/ }).click();
      expect((await deleted).ok()).toBeTruthy();
      await expect(dialog).toBeHidden();
    });

    await test.step("Verify the toast and that the card is gone", async () => {
      await expectToast(page, "Organization deleted successfully");
      await expect(childCard(page, childName)).toHaveCount(0);
      await expect(page.getByText("No Organizations Found")).toBeVisible();
    });

    await test.step("Verify the deletion survives a reload", async () => {
      await page.goto(parentUrl);
      await expect(
        page.getByRole("heading", { name: parentName, exact: true }),
      ).toBeVisible();
      await expect(panelSearch(page)).toBeVisible();
      await expect(childCard(page, childName)).toHaveCount(0);
      await expect(page.getByText("No Organizations Found")).toBeVisible();
    });
  });

  test("cancelling the dialog keeps the child organization", async ({
    page,
  }) => {
    const parentName = `Cancel parent ${faker.string.uuid()}`;
    const childName = `Cancel child ${faker.string.uuid()}`;
    let parentUrl = "";

    await test.step("Seed a parent organization with one child", async () => {
      parentUrl = await seedParentWithChild(page, parentName, childName);
    });

    await test.step("Dismiss the dialog with Cancel", async () => {
      const dialog = await openDeleteDialog(page, childName);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step("Verify the child is still listed after a reload", async () => {
      await expect(childCard(page, childName)).toBeVisible();
      await page.goto(parentUrl);
      await expect(
        page.getByRole("heading", { name: parentName, exact: true }),
      ).toBeVisible();
      await expect(childCard(page, childName)).toBeVisible();
      await expect(page.getByText("No Organizations Found")).toHaveCount(0);
    });
  });

  test("deletes one child without touching its sibling", async ({ page }) => {
    const parentName = `Sibling parent ${faker.string.uuid()}`;
    const doomedName = `Doomed child ${faker.string.uuid()}`;
    const keptName = `Kept child ${faker.string.uuid()}`;
    let parentUrl = "";

    await test.step("Seed a parent organization with two children", async () => {
      parentUrl = await seedParentWithChild(page, parentName, doomedName);
      await createGovtOrganization(page, keptName, true);
      await expect(childCard(page, keptName)).toBeVisible();
    });

    await test.step("Delete only the first child", async () => {
      const dialog = await openDeleteDialog(page, doomedName);
      const deleted = page.waitForResponse(
        (response) =>
          response.request().method() === "DELETE" &&
          /^\/api\/v1\/organization\/[^/]+\/$/.test(
            new URL(response.url()).pathname,
          ),
      );
      await dialog.getByRole("button", { name: /^Delete/ }).click();
      expect((await deleted).ok()).toBeTruthy();
      await expectToast(page, "Organization deleted successfully");
    });

    await test.step("Verify only the sibling remains after a reload", async () => {
      await page.goto(parentUrl);
      await expect(
        page.getByRole("heading", { name: parentName, exact: true }),
      ).toBeVisible();
      await expect(panelSearch(page)).toBeVisible();
      await expect(childCard(page, keptName)).toBeVisible();
      await expect(childCard(page, doomedName)).toHaveCount(0);
      await expect(childCards(page)).toHaveCount(1);
    });
  });
});
