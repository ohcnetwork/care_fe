import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { getFieldErrorMessage } from "tests/helper/error";
import {
  createOrganization,
  type OrganizationRead,
} from "tests/helper/governanceApi";
import { setManagingResponsibility } from "tests/helper/responsibility";
import { apiRequest } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

async function gotoResponsibilities(page: Page) {
  await page.goto("/admin/organizations/role");
  await expect(
    page.getByRole("textbox", { name: /search responsibilities/i }),
  ).toBeVisible();
  // On wide screens the page opens the first responsibility once the list
  // loads, moving to its detail route and remounting the directory. Wait for
  // that selection so later searches and sheets are not reset by it, or for
  // the empty state when there is nothing to select.
  await expect(
    page
      .locator('[data-slot="responsibility-list"]')
      .getByRole("button", { pressed: true })
      .or(page.getByText(/no organizations found/i)),
  ).toBeVisible();
}

function searchInput(page: Page) {
  return page.getByRole("textbox", { name: /search responsibilities/i });
}

async function searchResponsibility(page: Page, term: string) {
  const input = searchInput(page);
  await input.fill("");
  await input.fill(term);
}

/** Locates a responsibility row in the directory list by its (unique) name. */
function listRow(page: Page, name: string) {
  return page
    .locator('[data-slot="responsibility-list"]')
    .getByRole("button")
    .filter({ hasText: name });
}

async function createResponsibility(
  page: Page,
  { name, description }: { name: string; description?: string },
) {
  await page.getByRole("button", { name: /new responsibility/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/create responsibility/i)).toBeVisible();
  await expect(page.locator('[data-slot="sheet-content"]')).toBeVisible();

  await dialog.getByRole("textbox", { name: /title/i }).fill(name);
  if (description) {
    await dialog
      .getByRole("textbox", { name: /description/i })
      .fill(description);
  }
  await dialog.getByRole("button", { name: /^create$/i }).click();

  // Tests create more than one responsibility in a row; close this toast so
  // the next create does not match it as well (two toasts, same text).
  await expectAndDismissToast(page, /organization created successfully/i);
  await expect(dialog).toBeHidden();
}

/** Searches for, then selects, a responsibility from the directory list. */
async function selectResponsibility(page: Page, name: string) {
  await searchResponsibility(page, name);
  await listRow(page, name).first().click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

/**
 * The detail panel's description paragraph sits right after the heading, but
 * the sidebar list also renders each item's description text, so a plain
 * `getByText` match is ambiguous. Scope to the sibling of the detail heading.
 */
function detailDescription(page: Page, name: string) {
  return page
    .getByRole("heading", { name, exact: true })
    .locator("xpath=following-sibling::p");
}

/** The "Who can manage <name>?" section of the open responsibility. */
function managedBySection(page: Page) {
  return page.locator("section").filter({
    has: page.getByRole("heading", { name: /^who can manage/i }),
  });
}

/** Opens a link section's responsibility list and searches it. */
async function searchLinkOptions(
  page: Page,
  section: Locator,
  term: string,
): Promise<Locator> {
  await section.getByRole("combobox").click();
  const picker = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("listbox") });
  await picker.getByRole("combobox", { name: "Search" }).fill(term);
  return picker;
}

/** The ids of the responsibilities that manage `id`, from the API. */
async function managingIds(id: string): Promise<string[]> {
  const organization = await apiRequest<{
    managing_organizations: { id: string }[];
  }>(`/api/v1/organization/${id}/`);
  return organization.managing_organizations.map((item) => item.id);
}

test.describe("Admin Responsibilities Page", () => {
  test.beforeEach(async ({ page }) => {
    await gotoResponsibilities(page);
  });

  test("should show the responsibilities directory and support search", async ({
    page,
  }) => {
    const name = faker.word.words(3);

    await expect(
      page.getByRole("heading", { name: "Responsibilities", exact: true }),
    ).toBeVisible();

    await createResponsibility(page, { name });

    await searchResponsibility(page, name);
    await expect(listRow(page, name)).toBeVisible();

    await searchResponsibility(page, faker.string.uuid());
    await expect(page.getByText(/no organizations found/i)).toBeVisible();

    await searchResponsibility(page, name);
    await expect(listRow(page, name)).toBeVisible();
  });

  test("should load responsibilities beyond the first API page", async ({
    page,
  }) => {
    const responsibilities = Array.from({ length: 101 }, (_, index) => ({
      id: faker.string.uuid(),
      name: `Responsibility ${index}`,
      description: "",
    }));
    const requestedOffsets: number[] = [];

    await page.route("**/api/v1/organization/**", async (route) => {
      const url = new URL(route.request().url());
      if (
        url.pathname !== "/api/v1/organization/" ||
        url.searchParams.get("org_type") !== "role"
      ) {
        await route.continue();
        return;
      }

      const search = url.searchParams.get("name")?.toLowerCase();
      const filteredResponsibilities = responsibilities.filter(
        (responsibility) =>
          !search || responsibility.name.toLowerCase().includes(search),
      );
      const offset = Number(url.searchParams.get("offset") || 0);
      requestedOffsets.push(offset);

      await route.fulfill({
        json: {
          count: filteredResponsibilities.length,
          results: filteredResponsibilities.slice(offset, offset + 100),
        },
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();

    await expect(page.locator('[data-slot="responsibility-row"]')).toHaveCount(
      101,
    );
    await expect(listRow(page, "Responsibility 100")).toBeVisible();
    expect(requestedOffsets).toContain(100);
  });

  test("keeps the desktop page from scrolling as a whole", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoResponsibilities(page);

    const pageContent = page.locator("[data-cui-page]");
    await expect
      .poll(() =>
        pageContent.evaluate(
          (element) => element.scrollHeight - element.clientHeight,
        ),
      )
      .toBeLessThanOrEqual(1);
  });

  test("should create a new responsibility and view its details", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const name = faker.word.words(3);
    const description = faker.lorem.sentence();

    await createResponsibility(page, { name, description });
    await selectResponsibility(page, name);

    await expect(listRow(page, name).first()).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(listRow(page, name).first()).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(detailDescription(page, name)).toHaveText(description);
  });

  test("should offer a retry when responsibility details fail to load", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const name = faker.word.words(3);

    await createResponsibility(page, { name });
    await selectResponsibility(page, name);

    let allowDetailLoads = false;
    await page.route(
      /\/api\/v1\/organization\/[^/?]+\/(?:\?.*)?$/,
      async (route) => {
        if (route.request().method() !== "GET" || allowDetailLoads) {
          await route.continue();
          return;
        }

        await route.fulfill({
          status: 503,
          json: { detail: "Temporarily unavailable" },
        });
      },
    );

    await page.reload();
    const detailError = page.locator(
      '[data-slot="responsibility-detail-error"]',
    );
    await expect(detailError).toBeVisible();

    allowDetailLoads = true;
    await detailError.getByRole("button", { name: /retry/i }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  });

  test("should edit an existing responsibility", async ({ page }) => {
    const name = faker.word.words(3);
    const updatedName = `${name} updated`;
    const updatedDescription = faker.lorem.sentence();

    await createResponsibility(page, { name });
    await selectResponsibility(page, name);

    await page.getByRole("button", { name: /^edit$/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/edit responsibility/i)).toBeVisible();

    const titleInput = dialog.getByRole("textbox", { name: /title/i });
    await expect(titleInput).toHaveValue(name);
    await titleInput.fill(updatedName);
    await dialog
      .getByRole("textbox", { name: /description/i })
      .fill(updatedDescription);
    await dialog.getByRole("button", { name: /^update$/i }).click();

    await expectToast(page, /organizations updated successfully/i);
    await expect(dialog).toBeHidden();

    await expect(
      page.getByRole("heading", { name: updatedName, exact: true }),
    ).toBeVisible();
    await expect(detailDescription(page, updatedName)).toHaveText(
      updatedDescription,
    );

    await searchResponsibility(page, updatedName);
    await expect(listRow(page, updatedName)).toBeVisible();
  });

  test("should add and remove a managed responsibility connection", async ({
    page,
  }) => {
    const managerName = faker.word.words(3);
    const managedName = faker.word.words(3);

    await createResponsibility(page, { name: managerName });
    await createResponsibility(page, { name: managedName });

    await selectResponsibility(page, managerName);

    const manageSection = page.locator("section").filter({
      has: page.getByRole("heading", { name: /what responsibilities can/i }),
    });
    await expect(manageSection).toBeVisible();
    await expect(
      manageSection.getByText(`${managerName} doesn't manage anyone yet`, {
        exact: false,
      }),
    ).toBeVisible();

    // Pick the role by its name: the picker lists every role until the
    // search response arrives, so the first option is not always ours.
    await manageSection.getByRole("combobox").click();
    const picker = page
      .getByRole("dialog")
      .filter({ has: page.getByRole("listbox") });
    await picker.getByRole("combobox", { name: "Search" }).fill(managedName);
    await picker
      .getByRole("option", { name: managedName, exact: true })
      .click();

    await expectToast(page, /managed responsibility added successfully/i);
    await expect(manageSection.getByText(managedName)).toBeVisible();

    await manageSection.getByRole("button", { name: /remove/i }).click();
    const confirmationDialog = page.getByRole("alertdialog");
    await expect(confirmationDialog).toBeVisible();
    await confirmationDialog.getByRole("button", { name: /cancel/i }).click();
    await expect(manageSection.getByText(managedName)).toBeVisible();

    await manageSection.getByRole("button", { name: /remove/i }).click();
    await expect(confirmationDialog).toBeVisible();
    await confirmationDialog.getByRole("button", { name: /remove/i }).click();
    await expectToast(page, /managed responsibility removed successfully/i);
    await expect(manageSection.getByText(managedName)).toBeHidden();
  });

  test("refuses a blank or duplicate responsibility title", async ({
    page,
  }) => {
    const existing = await createOrganization({ org_type: "role" });

    await page.getByRole("button", { name: /new responsibility/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByText("You can set who manages it right after creating."),
    ).toBeVisible();
    const title = dialog.getByRole("textbox", { name: /title/i });

    await test.step("A title of only spaces is required", async () => {
      await title.fill("   ");
      await dialog.getByRole("button", { name: /^create$/i }).click();
      await expect(getFieldErrorMessage(title)).toHaveText(
        "This field is required",
      );
      await expect(dialog).toBeVisible();
    });

    await test.step("A title already in use is refused", async () => {
      await title.fill(existing.name);
      await dialog.getByRole("button", { name: /^create$/i }).click();
      await expectToast(page, "Organization already exists with same name");
      await expect(dialog).toBeVisible();
    });

    await test.step("Cancel closes the form without saving", async () => {
      await dialog.getByRole("button", { name: /^cancel$/i }).click();
      await expect(dialog).toBeHidden();
      await searchResponsibility(page, existing.name);
      await expect(listRow(page, existing.name)).toHaveCount(1);
    });
  });

  test("adds and removes a managing responsibility and hides ineligible options", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const managed: OrganizationRead = await createOrganization({
      org_type: "role",
    });
    const manager: OrganizationRead = await createOrganization({
      org_type: "role",
    });
    await gotoResponsibilities(page);
    await selectResponsibility(page, managed.name);
    const section = managedBySection(page);

    await test.step("The section starts empty", async () => {
      await expect(section).toContainText(
        `No one manages ${managed.name} yet - it's a top-level role.`,
      );
    });

    await test.step("The list leaves out the open responsibility", async () => {
      const picker = await searchLinkOptions(page, section, managed.name);
      await expect(
        picker.getByText("No responsibilities available"),
      ).toBeVisible();
      await expect(
        picker.getByRole("button", { name: "New Responsibility" }),
      ).toBeVisible();
      await expect(picker.getByRole("option")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(picker).toBeHidden();
    });

    await test.step("Add a managing responsibility", async () => {
      const picker = await searchLinkOptions(page, section, manager.name);
      await picker
        .getByRole("option", { name: manager.name, exact: true })
        .click();
      await expectAndDismissToast(
        page,
        "Managing organization added successfully",
      );
      await expect(
        section.getByText(manager.name, { exact: true }),
      ).toBeVisible();
      expect(await managingIds(managed.id)).toEqual([manager.id]);
    });

    await test.step("The list leaves out a responsibility already linked", async () => {
      const picker = await searchLinkOptions(page, section, manager.name);
      await expect(
        picker.getByText("No responsibilities available"),
      ).toBeVisible();
      await expect(picker.getByRole("option")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(picker).toBeHidden();
    });

    await test.step("View opens the linked responsibility, which manages this one", async () => {
      await section.getByRole("link", { name: manager.name }).click();
      await expect(page).toHaveURL(
        new RegExp(`/admin/organizations/role/${manager.id}$`),
      );
      await expect(
        page.getByRole("heading", { name: manager.name, exact: true }),
      ).toBeVisible();
      const manages = page.locator("section").filter({
        has: page.getByRole("heading", { name: /^what responsibilities can/i }),
      });
      await expect(
        manages.getByText(managed.name, { exact: true }),
      ).toBeVisible();
      await page.goBack();
      await expect(
        page.getByRole("heading", { name: managed.name, exact: true }),
      ).toBeVisible();
    });

    await test.step("Remove the managing responsibility", async () => {
      await section.getByRole("button", { name: "Remove" }).click();
      const confirm = page.getByRole("alertdialog", {
        name: `Remove ${manager.name}`,
      });
      await expect(confirm).toBeVisible();
      await confirm.getByRole("button", { name: "Remove" }).click();
      await expectToast(page, "Managing organization removed successfully");
      await expect(
        section.getByText(manager.name, { exact: true }),
      ).toHaveCount(0);
      await expect(section).toContainText(`No one manages ${managed.name} yet`);
      expect(await managingIds(managed.id)).toEqual([]);
    });
  });

  test.fixme("the confirmation to remove a link names the responsibility, not a patient", async ({
    page,
  }) => {
    // Expected: the dialog asks to remove the link between responsibilities.
    // Actual: it reuses `are_you_sure_want_to_remove` ("… from the patient?
    // This action cannot be undone"), src/pages/Organization/components/RoleOrganizationConnections.tsx:106.
    const managed = await createOrganization({ org_type: "role" });
    const manager = await createOrganization({ org_type: "role" });
    await setManagingResponsibility(managed.id, manager.id);
    await gotoResponsibilities(page);
    await selectResponsibility(page, managed.name);

    await managedBySection(page)
      .getByRole("button", { name: "Remove" })
      .click();
    const confirm = page.getByRole("alertdialog", {
      name: `Remove ${manager.name}`,
    });
    await expect(confirm).toContainText(manager.name);
    await expect(confirm).not.toContainText("patient");
  });
});
