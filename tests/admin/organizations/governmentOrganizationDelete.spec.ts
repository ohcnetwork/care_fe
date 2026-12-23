import { expect, type Page, test } from "@playwright/test";
import {
  createUserViaApi,
  linkUserToOrganization,
} from "tests/helper/governanceApi";
import {
  createArea,
  deleteOrganizationIfPresent,
} from "tests/helper/governmentOrganization";
import { findMembership } from "tests/helper/responsibility";
import { ApiError, apiRequest, newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Flow: "Delete a government organization". On the admin Governance page a
// sub-organization is deleted from its card on the page of its parent.

const governanceTree = (page: Page) =>
  page.locator("aside").filter({ has: page.getByRole("combobox") });

/** The tree arrow that shows (or hides) the sub-organizations of `name`. */
const treeArrow = (page: Page, name: string) =>
  governanceTree(page).getByRole("button", {
    name: new RegExp(`^(Expand|Collapse) ${name}$`),
  });

const organizationCard = (page: Page, name: string) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name, exact: true }) });

async function openOrganization(page: Page, id: string, name: string) {
  await page.goto(`/admin/organizations/govt/${id}`);
  await expect(
    page.getByRole("heading", { name, exact: true, level: 2 }),
  ).toBeVisible();
}

/** Opens More options > Delete on a card and returns the confirmation. */
async function startDelete(page: Page, name: string) {
  await organizationCard(page, name)
    .getByRole("button", { name: "More options" })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete Organization" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectOrganizationGone(id: string) {
  const error = await apiRequest(`/api/v1/organization/${id}/`).catch(
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(404);
}

test.describe("Delete a government organization", () => {
  test("deletes a sub-organization after confirmation", async ({ page }) => {
    const parent = await createArea();
    const child = await createArea({ parent: parent.id });
    try {
      await openOrganization(page, parent.id, parent.name);
      await expect(organizationCard(page, child.name)).toBeVisible();
      await expect(treeArrow(page, parent.name)).toBeVisible();

      await test.step("Cancel keeps the organization", async () => {
        const dialog = await startDelete(page, child.name);
        await expect(dialog).toContainText(
          `Are you sure you want to delete ${child.name}?`,
        );
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await expect(dialog).toBeHidden();
        await expect(organizationCard(page, child.name)).toBeVisible();
      });

      await test.step("Delete removes it from the list", async () => {
        const dialog = await startDelete(page, child.name);
        await dialog.getByRole("button", { name: "Delete" }).click();
        await expectToast(page, "Organization deleted successfully");
        await expect(organizationCard(page, child.name)).toHaveCount(0);
        await expect(page.getByText("No Organizations Found")).toBeVisible();
        await expectOrganizationGone(child.id);
        // The tree updates the parent's arrow only after a reload.
        await expect(treeArrow(page, parent.name)).toBeVisible();
      });

      await test.step("After a reload the parent has no arrow", async () => {
        await page.reload();
        await expect(
          page.getByRole("heading", { name: parent.name, level: 2 }),
        ).toBeVisible();
        await expect(page.getByText("No Organizations Found")).toBeVisible();
        await expect(treeArrow(page, parent.name)).toHaveCount(0);
      });
    } finally {
      await deleteOrganizationIfPresent(child.id);
      await deleteOrganizationIfPresent(parent.id);
    }
  });

  test("refuses to delete a sub-organization that has sub-organizations", async ({
    page,
  }) => {
    const parent = await createArea();
    const child = await createArea({ parent: parent.id });
    const grandchild = await createArea({ parent: child.id });
    try {
      await openOrganization(page, parent.id, parent.name);
      const dialog = await startDelete(page, child.name);
      await dialog.getByRole("button", { name: "Delete" }).click();
      await expectToast(page, "Cannot delete organization with children");
      await expect(
        page.getByText("Organization deleted successfully"),
      ).toHaveCount(0);

      await page.reload();
      await expect(organizationCard(page, child.name)).toBeVisible();
      await organizationCard(page, child.name)
        .getByRole("link", { name: "See Details" })
        .click();
      await expect(organizationCard(page, grandchild.name)).toBeVisible();
    } finally {
      await deleteOrganizationIfPresent(grandchild.id);
      await deleteOrganizationIfPresent(child.id);
      await deleteOrganizationIfPresent(parent.id);
    }
  });

  test("removes the memberships of a deleted organization", async ({
    page,
    browser,
  }) => {
    const parent = await createArea();
    const child = await createArea({ parent: parent.id });
    const member = await createUserViaApi();
    await linkUserToOrganization(child.id, member.id, "Staff");
    const { context, page: memberPage } = await newSignedInPage(
      browser,
      member,
    );
    try {
      await test.step("The member sees the organization on their dashboard", async () => {
        await memberPage.goto("/");
        await memberPage.getByRole("tab", { name: "Governance" }).click();
        await expect(
          memberPage.getByRole("link").filter({ hasText: child.name }),
        ).toBeVisible();
        expect(await findMembership(child.id, member.username)).toBeDefined();
      });

      await test.step("The admin deletes the organization", async () => {
        await openOrganization(page, parent.id, parent.name);
        const dialog = await startDelete(page, child.name);
        await dialog.getByRole("button", { name: "Delete" }).click();
        await expectToast(page, "Organization deleted successfully");
      });

      await test.step("The member no longer belongs to it", async () => {
        await memberPage.reload();
        // The dashboard greets the member by name once it has loaded.
        await expect(
          memberPage.getByRole("heading", { level: 1, name: member.firstName }),
        ).toBeVisible();
        await expect(
          memberPage.getByRole("tab", { name: "Governance" }),
        ).toHaveCount(0);
        await expect(
          memberPage.getByRole("link").filter({ hasText: child.name }),
        ).toHaveCount(0);

        const error = await apiRequest(
          `/api/v1/organization/${child.id}/users/`,
        ).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(ApiError);
        expect((error as ApiError).status).toBe(404);
      });
    } finally {
      await context.close();
      await deleteOrganizationIfPresent(child.id);
      await deleteOrganizationIfPresent(parent.id);
    }
  });
});
