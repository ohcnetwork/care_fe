import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { getFieldErrorMessage } from "tests/helper/error";
import { archiveTagConfig } from "tests/helper/patientSeed";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast, getCardByTitle } from "tests/helper/ui";

/**
 * Admin Dashboard > Tag Config: deployment-wide tags (no facility). They are
 * offered in every facility, so each test archives the tags it made.
 */

test.use({ storageState: "tests/.auth/user.json" });

interface InstanceTag {
  id: string;
  display: string;
}

/** Creates an active deployment-wide patient tag through the API. */
function createInstanceTag(
  display: string,
  { parent }: { parent?: string } = {},
): Promise<InstanceTag> {
  return apiRequest<InstanceTag>("/api/v1/tag_config/", {
    body: {
      display,
      description: "",
      category: "admin",
      status: "active",
      resource: "patient",
      ...(parent && { parent }),
    },
  });
}

/** The deployment-wide tags whose name contains `display`, children included. */
async function findInstanceTags(display: string): Promise<InstanceTag[]> {
  const { results } = await apiRequest<{ results: InstanceTag[] }>(
    `/api/v1/tag_config/?display=${encodeURIComponent(display)}`,
  );
  return results;
}

/** Archives every deployment-wide tag whose name contains `display`. */
async function archiveInstanceTags(display: string) {
  for (const tag of await findInstanceTags(display)) {
    await archiveTagConfig(tag);
  }
}

const tagSheet = (page: Page, title: string) =>
  page.getByRole("dialog", { name: title, exact: true });

const displayNameField = (scope: Page | Locator) =>
  scope.getByRole("textbox", { name: /^Display name/ });

const tagRow = (scope: Page | Locator, display: string) =>
  scope.getByRole("row").filter({ hasText: display });

/** The value under a label of the Tag details card. */
const detailValue = (page: Page, label: string) =>
  getCardByTitle(page, "Tag details")
    .getByText(label, { exact: true })
    .locator("xpath=following-sibling::*[1]");

async function searchList(page: Page, display: string) {
  await page.getByRole("textbox", { name: "Search tag configs" }).fill(display);
}

/** Fills and creates a root tag managed by the "Administrator" organization. */
async function createTagThroughForm(
  page: Page,
  display: string,
  description: string,
) {
  await page.getByRole("button", { name: "Add tag config" }).click();
  const sheet = tagSheet(page, "Add tag config");
  await displayNameField(sheet).fill(display);
  await sheet.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Admin", exact: true }).click();
  await sheet.getByRole("textbox", { name: "Description" }).fill(description);
  await sheet
    .getByRole("combobox")
    .filter({ hasText: "Select Organization" })
    .click();
  await page.getByRole("option", { name: "Administrator" }).click();
  await sheet.getByRole("button", { name: "Create tag config" }).click();
  await expectToast(page, "Tag Config created successfully");
  await expect(sheet).toBeHidden();
}

test.describe("Tag Configuration Management", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/admin/tag_config");
    await expect(
      page.getByRole("heading", { name: "Tag config", exact: true }),
    ).toBeVisible();
  });

  test("creates a tag config, lists it with its columns and shows its details", async ({
    page,
  }) => {
    const tagName = `Test Tag ${faker.string.alphanumeric(8)}`;
    const description = `Automated test tag ${faker.string.alphanumeric(6)}`;
    try {
      await createTagThroughForm(page, tagName, description);

      await searchList(page, tagName);
      const row = tagRow(page, tagName);
      const cells = row.getByRole("cell");
      await expect(cells.nth(0)).toContainText(tagName);
      await expect(cells.nth(0)).toContainText(description);
      await expect(cells.nth(1)).toHaveText("Admin");
      await expect(cells.nth(2)).toHaveText("Patient");
      await expect(cells.nth(3)).toHaveText("100");
      await expect(cells.nth(4)).toHaveText("Active");
      await expect(cells.nth(5)).toHaveText("");

      await row.getByRole("button", { name: "View" }).click();
      await expect(
        page.getByRole("heading", { name: tagName, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Category")).toHaveText("Admin");
      await expect(detailValue(page, "Managing Organization")).toHaveText(
        "Administrator",
      );
      await expect(detailValue(page, "Description")).toHaveText(description);
      await expect(detailValue(page, "Has children")).toHaveText("No");
    } finally {
      await archiveInstanceTags(tagName);
    }
  });

  test("refuses a tag config without a display name", async ({ page }) => {
    const description = `No name ${faker.string.alphanumeric(8)}`;
    const posts: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/v1/tag_config/"
      ) {
        posts.push(request.url());
      }
    });
    await page.getByRole("button", { name: "Add tag config" }).click();
    const sheet = tagSheet(page, "Add tag config");
    await sheet.getByRole("textbox", { name: "Description" }).fill(description);
    await sheet.getByRole("button", { name: "Create tag config" }).click();

    const nameField = displayNameField(sheet);
    await expect(getFieldErrorMessage(nameField)).toHaveText(
      "This field is required",
    );
    await expect(nameField).toBeFocused();
    await expect(sheet).toBeVisible();
    expect(posts).toEqual([]);
    expect(await findInstanceTags(description)).toEqual([]);
  });

  test("creates a child tag under a parent", async ({ page }) => {
    const stamp = faker.string.alphanumeric(8);
    const parent = await createInstanceTag(`Parent ${stamp}`);
    const childTagName = `Child ${stamp}`;
    try {
      await searchList(page, parent.display);
      await tagRow(page, parent.display)
        .getByRole("button", { name: "View" })
        .click();
      await page.getByRole("button", { name: "Add child tag" }).click();
      const sheet = tagSheet(page, "Add child tag");
      await expect(sheet).toContainText(
        `Creating child tag for ${parent.display}`,
      );
      await displayNameField(sheet).fill(childTagName);
      await sheet.getByRole("button", { name: "Create tag config" }).click();
      await expectToast(page, "Tag Config created successfully");

      const childRow = tagRow(getCardByTitle(page, "Child tags"), childTagName);
      await expect(childRow.getByRole("cell").nth(4)).toHaveText("Active");
      await childRow.getByRole("button", { name: "View" }).click();
      await expect(
        page.getByRole("heading", { name: childTagName, exact: true }),
      ).toBeVisible();
      await expect(
        detailValue(page, "Parent Tag").getByRole("button", {
          name: parent.display,
          exact: true,
        }),
      ).toBeVisible();
    } finally {
      await archiveInstanceTags(stamp);
    }
  });

  test("edits a child tag with prefilled values", async ({ page }) => {
    const stamp = faker.string.alphanumeric(8);
    const parent = await createInstanceTag(`Edit Parent ${stamp}`);
    const child = await createInstanceTag(`Edit Child ${stamp}`, {
      parent: parent.id,
    });
    const updatedChildTagName = `Updated Child ${stamp}`;
    try {
      await page.goto(`/admin/tag_config/${child.id}`);
      await page.getByRole("button", { name: "Edit tag" }).click();
      const sheet = tagSheet(page, "Edit tag config");
      const nameField = displayNameField(sheet);
      await expect(nameField).toHaveValue(child.display);
      const updateButton = sheet.getByRole("button", {
        name: "Update tag config",
      });
      await expect(updateButton).toBeDisabled();
      await nameField.fill(updatedChildTagName);
      await expect(updateButton).toBeEnabled();
      await updateButton.click();
      await expectToast(page, "Tag Config updated successfully");
      await expect(
        page.getByRole("heading", { name: updatedChildTagName, exact: true }),
      ).toBeVisible();

      await detailValue(page, "Parent Tag")
        .getByRole("button", { name: parent.display, exact: true })
        .click();
      await expect(
        tagRow(getCardByTitle(page, "Child tags"), updatedChildTagName),
      ).toBeVisible();
      await expect(
        tagRow(getCardByTitle(page, "Child tags"), child.display),
      ).toHaveCount(0);
    } finally {
      await archiveInstanceTags(stamp);
    }
  });

  test("a parent lists its child, and the child links back to the parent", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const parent = await createInstanceTag(`Hierarchy Parent ${stamp}`);
    const child = await createInstanceTag(`Hierarchy Child ${stamp}`, {
      parent: parent.id,
    });
    try {
      await test.step("The list shows only the parent, marked as having children", async () => {
        await searchList(page, stamp);
        await expect(
          tagRow(page, parent.display).getByRole("cell").nth(5),
        ).toHaveText("Yes");
        await expect(tagRow(page, child.display)).toHaveCount(0);
      });

      await test.step("The parent's details list the child", async () => {
        await tagRow(page, parent.display)
          .getByRole("button", { name: "View" })
          .click();
        await expect(
          page.getByRole("heading", { name: parent.display, exact: true }),
        ).toBeVisible();
        await expect(detailValue(page, "Has children")).toHaveText("Yes");
        await expect(
          tagRow(getCardByTitle(page, "Child tags"), child.display),
        ).toBeVisible();
      });

      await test.step("The child's details link back to the parent", async () => {
        await tagRow(getCardByTitle(page, "Child tags"), child.display)
          .getByRole("button", { name: "View" })
          .click();
        await expect(
          page.getByRole("heading", { name: child.display, exact: true }),
        ).toBeVisible();
        await expect(getCardByTitle(page, "Child tags")).toHaveCount(0);
        await detailValue(page, "Parent Tag")
          .getByRole("button", { name: parent.display, exact: true })
          .click();
        await expect(page).toHaveURL(
          new RegExp(`/admin/tag_config/${parent.id}$`),
        );
        await expect(
          page.getByRole("heading", { name: parent.display, exact: true }),
        ).toBeVisible();
      });
    } finally {
      await archiveInstanceTags(stamp);
    }
  });
});
