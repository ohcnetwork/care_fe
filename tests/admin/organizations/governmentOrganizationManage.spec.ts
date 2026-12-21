import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createOrganization } from "tests/helper/governanceApi";
import {
  createArea,
  deleteOrganizationIfPresent,
  FIXTURE_STATE,
  testDistrict,
} from "tests/helper/governmentOrganization";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Flows: "Create a government organization" and "Update a government
// organization", on the admin Governance page. Test organizations are created
// below a test district of the fixture state.

const governanceTree = (page: Page) =>
  page.locator("aside").filter({ has: page.getByRole("combobox") });

const breadcrumb = (page: Page) => page.locator('[data-slot="breadcrumb"]');

/** A sub-organization card on the page of its parent. */
const organizationCard = (page: Page, name: string) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name, exact: true }) });

/**
 * On an organization's page there are two Add Organization buttons: the
 * first, next to the Governance heading, creates a top-level organization;
 * the second, next to the search box, creates a sub-organization.
 */
async function addOrganizationButtons(page: Page) {
  const buttons = page.getByRole("button", { name: "Add Organization" });
  await expect(buttons).toHaveCount(2);
  return { topLevel: buttons.first(), subOrganization: buttons.nth(1) };
}

async function openOrganization(page: Page, id: string, name: string) {
  await page.goto(`/admin/organizations/govt/${id}`);
  await expect(
    page.getByRole("heading", { name, exact: true, level: 2 }),
  ).toBeVisible();
}

/** The organization create request with this name. */
const createRequest = (page: Page, name: string) =>
  page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/organization/" &&
      response.request().method() === "POST" &&
      response.request().postDataJSON()?.name === name,
  );

test.describe("Create a government organization", () => {
  test("creates a sub-organization and refuses a name already used at that level", async ({
    page,
  }) => {
    const district = await testDistrict();
    const parent = await createArea();
    const otherParent = await createArea();
    const childName = `E2E Ward ${faker.string.alphanumeric(8)}`;
    const description = `E2E: ${faker.lorem.words(5)}`;
    let childId: string | undefined;
    const sheet = page.getByRole("dialog", { name: "Add Organization" });
    try {
      await openOrganization(page, parent.id, parent.name);
      const { subOrganization } = await addOrganizationButtons(page);

      await test.step("An empty or blank name is refused", async () => {
        await subOrganization.click();
        const create = sheet.getByRole("button", {
          name: "Create Organization",
        });
        await expect(create).toBeDisabled();
        await sheet.getByRole("textbox", { name: "Name" }).fill("   ");
        await expect(create).toBeEnabled();
        await create.click();
        await expect(sheet.getByText("This field is required")).toBeVisible();
        await expect(sheet).toBeVisible();
      });

      await test.step("Create the sub-organization", async () => {
        await sheet.getByRole("textbox", { name: "Name" }).fill(childName);
        await sheet
          .getByRole("textbox", { name: "Description" })
          .fill(description);
        const response = createRequest(page, childName);
        await sheet
          .getByRole("button", { name: "Create Organization" })
          .click();
        const created = await response;
        expect(created.request().postDataJSON()).toMatchObject({
          parent: parent.id,
        });
        childId = ((await created.json()) as { id: string }).id;
        await expectAndDismissToast(page, "Organization created successfully");
        await expect(sheet).toBeHidden();
        const card = organizationCard(page, childName);
        await expect(card).toBeVisible();
        await expect(card.getByText(description)).toBeVisible();
      });

      await test.step("A sibling with the same name is refused", async () => {
        await subOrganization.click();
        await sheet.getByRole("textbox", { name: "Name" }).fill(childName);
        await sheet
          .getByRole("button", { name: "Create Organization" })
          .click();
        await expectAndDismissToast(
          page,
          "Organization already exists with same name",
        );
        await expect(sheet).toBeVisible();
        await sheet.getByRole("button", { name: "Close" }).click();
        await expect(sheet).toBeHidden();
        await page
          .getByRole("textbox", { name: "Search by department/team name" })
          .fill(childName);
        await expect(organizationCard(page, childName)).toHaveCount(1);
      });

      await test.step("So is the name at the same level under another parent", async () => {
        await openOrganization(page, otherParent.id, otherParent.name);
        await (await addOrganizationButtons(page)).subOrganization.click();
        await sheet.getByRole("textbox", { name: "Name" }).fill(childName);
        await sheet
          .getByRole("button", { name: "Create Organization" })
          .click();
        await expectToast(page, "Organization already exists with same name");
        await sheet.getByRole("button", { name: "Close" }).click();
        await expect(page.getByText("No Organizations Found")).toBeVisible();
      });

      await test.step("The sub-organization opens below its parents", async () => {
        await openOrganization(page, parent.id, parent.name);
        await expect(
          governanceTree(page).getByRole("button", {
            name: `Expand ${parent.name}`,
            exact: true,
          }),
        ).toBeVisible();
        await organizationCard(page, childName)
          .getByRole("link", { name: "See Details" })
          .click();
        await expect(
          page.getByRole("heading", { name: childName, level: 2 }),
        ).toBeVisible();
        await expect(breadcrumb(page).getByRole("link")).toHaveText([
          "Organizations",
          FIXTURE_STATE,
          district.name,
          parent.name,
        ]);
        await expect(page.getByText(description)).toBeVisible();
      });
    } finally {
      if (childId) await deleteOrganizationIfPresent(childId);
      await deleteOrganizationIfPresent(parent.id);
      await deleteOrganizationIfPresent(otherParent.id);
    }
  });

  test("Add Organization next to the heading always creates a top-level organization", async ({
    page,
  }) => {
    const selected = await createArea();
    const name = `E2E Top ${faker.string.alphanumeric(8)}`;
    let createdId: string | undefined;
    const sheet = page.getByRole("dialog", { name: "Add Organization" });
    try {
      await openOrganization(page, selected.id, selected.name);
      const { topLevel } = await addOrganizationButtons(page);

      await test.step("Another top-level organization's name is refused", async () => {
        await topLevel.click();
        await sheet.getByRole("textbox", { name: "Name" }).fill(FIXTURE_STATE);
        await sheet
          .getByRole("button", { name: "Create Organization" })
          .click();
        await expectAndDismissToast(
          page,
          "Organization already exists with same name",
        );
        await expect(sheet).toBeVisible();
      });

      await test.step("It creates the organization without a parent", async () => {
        // A superuser's Governance tab lists every top-level organization, so
        // this one is deleted as soon as the test has seen it.
        await sheet.getByRole("textbox", { name: "Name" }).fill(name);
        const response = createRequest(page, name);
        await sheet
          .getByRole("button", { name: "Create Organization" })
          .click();
        const created = await response;
        createdId = ((await created.json()) as { id: string }).id;
        expect(created.request().postDataJSON()).not.toHaveProperty("parent");
        await expectToast(page, "Organization created successfully");
        await expect(sheet).toBeHidden();
        await expect(organizationCard(page, name)).toHaveCount(0);
      });

      await test.step("It opens as a top-level organization", async () => {
        await governanceTree(page).getByRole("combobox").click();
        await page.getByRole("combobox", { name: "Search" }).fill(name);
        await page.getByRole("option", { name, exact: true }).click();
        await expect(page).toHaveURL(
          new RegExp(`/admin/organizations/govt/${createdId}$`),
        );
        await expect(
          page.getByRole("heading", { name, level: 2 }),
        ).toBeVisible();
        await expect(breadcrumb(page).getByRole("link")).toHaveText([
          "Organizations",
        ]);
      });
    } finally {
      if (createdId) await deleteOrganizationIfPresent(createdId);
      await deleteOrganizationIfPresent(selected.id);
    }
  });

  test("refuses a sub-organization below the deepest level", async ({
    page,
  }) => {
    test.slow();
    // The district is level 1, and the default deepest level is 10: create
    // levels 2 to 10 below it.
    const chain: { id: string; name: string }[] = [];
    let parent = (await testDistrict()).id;
    try {
      for (let level = 2; level <= 10; level += 1) {
        const area = await createOrganization({
          parent,
          name: `E2E Level ${level} ${faker.string.alphanumeric(6)}`,
        });
        chain.push(area);
        parent = area.id;
      }
      const deepest = chain[chain.length - 1];
      await openOrganization(page, deepest.id, deepest.name);
      // "Organizations", then its ten parents (levels 0 to 9).
      await expect(breadcrumb(page).getByRole("link")).toHaveCount(11);

      const sheet = page.getByRole("dialog", { name: "Add Organization" });
      await (await addOrganizationButtons(page)).subOrganization.click();
      await sheet
        .getByRole("textbox", { name: "Name" })
        .fill(`E2E Level 11 ${faker.string.alphanumeric(6)}`);
      await sheet.getByRole("button", { name: "Create Organization" }).click();
      await expectToast(page, "Max depth reached (10)");
      await expect(sheet).toBeVisible();
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(page.getByText("No Organizations Found")).toBeVisible();
    } finally {
      for (const area of [...chain].reverse()) {
        await deleteOrganizationIfPresent(area.id);
      }
    }
  });
});

test.describe("Update a government organization", () => {
  test("edits the name and description from the organization header", async ({
    page,
  }) => {
    const description = `E2E: ${faker.lorem.words(4)}`;
    const district = await testDistrict();
    const area = await createArea({ description });
    const newName = `E2E Renamed ${faker.string.alphanumeric(8)}`;
    const newDescription = `E2E: ${faker.lorem.words(5)}`;
    const sheet = page.getByRole("dialog", { name: "Edit" });
    const nameInput = sheet.getByRole("textbox", { name: "Name" });
    const update = sheet.getByRole("button", { name: "Update Organization" });
    try {
      await openOrganization(page, area.id, area.name);
      await expect(page.getByText(description)).toBeVisible();

      await test.step("The form opens with the current values", async () => {
        await page.getByRole("button", { name: "Edit", exact: true }).click();
        await expect(nameInput).toHaveValue(area.name);
        await expect(
          sheet.getByRole("textbox", { name: "Description" }),
        ).toHaveValue(description);
        await expect(update).toBeDisabled();
      });

      await test.step("A blank name is refused, and X keeps the organization", async () => {
        await nameInput.fill("  ");
        await expect(update).toBeEnabled();
        await update.click();
        await expect(sheet.getByText("This field is required")).toBeVisible();
        await sheet.getByRole("button", { name: "Close" }).click();
        await expect(sheet).toBeHidden();
        await expect(
          page.getByRole("heading", { name: area.name, level: 2 }),
        ).toBeVisible();

        await page.getByRole("button", { name: "Edit", exact: true }).click();
        await expect(nameInput).toHaveValue(area.name);
        await expect(update).toBeDisabled();
      });

      await test.step("Save a new name and description", async () => {
        await nameInput.fill(newName);
        await sheet
          .getByRole("textbox", { name: "Description" })
          .fill(newDescription);
        await update.click();
        await expectToast(page, "Organizations updated successfully");
        await expect(sheet).toBeHidden();
        await expect(
          page.getByRole("heading", { name: newName, level: 2 }),
        ).toBeVisible();
        await expect(page.getByText(newDescription)).toBeVisible();
      });

      await test.step("After a reload it keeps them, under the same parent", async () => {
        await page.reload();
        await expect(
          page.getByRole("heading", { name: newName, level: 2 }),
        ).toBeVisible();
        await expect(page.getByText(newDescription)).toBeVisible();
        await expect(page.getByText(description, { exact: true })).toHaveCount(
          0,
        );
        await expect(breadcrumb(page).getByRole("link")).toHaveText([
          "Organizations",
          FIXTURE_STATE,
          district.name,
        ]);
      });
    } finally {
      await deleteOrganizationIfPresent(area.id);
    }
  });
});
