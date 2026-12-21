import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { selectDepartment } from "tests/helper/departmentSelect";
import { createTestEncounter } from "tests/helper/encounter";
import { getFieldErrorMessage } from "tests/helper/error";
import { createDepartment } from "tests/helper/facilitySeed";
import { createTestPatient } from "tests/helper/patient";
import { apiRequest } from "tests/helper/roleUser";
import {
  expectAndDismissToast,
  expectToast,
  getCardByTitle,
  selectFromFilterSelect,
} from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Facility Settings > Tag config (flows/platform/tagging/*): the list and
 * its filters, the details page, creating root and child tags, editing and
 * archiving them, and who may save. Every tag here belongs to the fixture
 * facility and has a unique name.
 */

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

interface TagConfigRead {
  id: string;
  display: string;
  status: string;
  priority: number;
  category: string;
  metadata?: { color?: string | null } | null;
  facility_organization?: { id: string; name: string } | null;
}

/** Creates a tag of the fixture facility through the API, as the admin. */
function createTag({
  display,
  category = "admin",
  resource = "patient",
  priority = 100,
  status = "active",
  description = "",
  parent,
  facilityOrganization,
  expiryMetadata,
}: {
  display: string;
  category?: string;
  resource?: string;
  priority?: number;
  status?: "active" | "archived";
  description?: string;
  parent?: string;
  facilityOrganization?: string;
  expiryMetadata?: object;
}): Promise<TagConfigRead> {
  return apiRequest<TagConfigRead>("/api/v1/tag_config/", {
    body: {
      display,
      category,
      resource,
      priority,
      status,
      description,
      facility: getFacilityId(),
      ...(parent && { parent }),
      ...(facilityOrganization && {
        facility_organization: facilityOrganization,
      }),
      ...(expiryMetadata && { expiry_metadata: expiryMetadata }),
    },
  });
}

/** The facility's root tags whose name contains `display`, as the admin. */
async function findTags(display: string): Promise<TagConfigRead[]> {
  const { results } = await apiRequest<{ results: TagConfigRead[] }>(
    `/api/v1/tag_config/?facility=${getFacilityId()}&facility_only=true&display=${encodeURIComponent(display)}`,
  );
  return results;
}

const listPath = () => `/facility/${getFacilityId()}/settings/tag_config`;
const detailsPath = (id: string) => `${listPath()}/${id}`;

/** Opens the list and searches it. */
async function openList(page: Page, search: string) {
  await page.goto(listPath());
  await expect(
    page.getByRole("heading", { name: "Tag config", exact: true }),
  ).toBeVisible();
  await page.getByPlaceholder("Search tag configs").fill(search);
}

const tableRows = (page: Page) =>
  page.locator('[data-slot="table-body"] [data-slot="table-row"]');

/** The list row (or child tags row) of a tag. */
const tagRow = (scope: Page | Locator, display: string) =>
  scope.getByRole("row").filter({ hasText: display });

/** Checks a row's Category, Resource, Priority and Status cells. */
async function expectRowValues(
  row: Locator,
  values: {
    category: string;
    resource: string;
    priority: string;
    status: string;
  },
) {
  const cells = row.getByRole("cell");
  await expect(cells.nth(1)).toHaveText(values.category);
  await expect(cells.nth(2)).toHaveText(values.resource);
  await expect(cells.nth(3)).toHaveText(values.priority);
  await expect(cells.nth(4)).toHaveText(values.status);
}

const detailsCard = (page: Page) => getCardByTitle(page, "Tag details");

/** The value under a label of the Tag details card. */
const detailValue = (page: Page, label: string) =>
  detailsCard(page)
    .getByText(label, { exact: true })
    .locator("xpath=following-sibling::*[1]");

/** Opens a tag's details page and waits for its heading. */
async function openDetails(page: Page, tag: { id: string; display: string }) {
  await page.goto(detailsPath(tag.id));
  await expect(
    page.getByRole("heading", { name: tag.display, exact: true }),
  ).toBeVisible();
}

const tagSheet = (page: Page, title: string) =>
  page.getByRole("dialog", { name: title, exact: true });

const displayNameField = (scope: Page | Locator) =>
  scope.getByRole("textbox", { name: /^Display name/ });

test.describe("Facility tag config", () => {
  test("search and filters narrow the list, and the details show every field", async ({
    page,
    request,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const prefix = `Tag list ${stamp}`;
    const department = await createDepartment(request, getFacilityId(), {
      name: `Tag managers ${stamp}`,
    });
    const lab = await createTag({
      display: `${prefix} Lab`,
      category: "lab",
      resource: "encounter",
      priority: 7,
      description: `Results to follow up ${stamp}`,
      facilityOrganization: department.id,
    });
    const child = await createTag({
      display: `${prefix} Lab child`,
      category: "lab",
      resource: "encounter",
      priority: 7,
      parent: lab.id,
    });
    const diet = await createTag({
      display: `${prefix} Diet`,
      category: "diet",
      resource: "patient",
      priority: 3,
      status: "archived",
    });

    await test.step("Search lists only the active root tag", async () => {
      await openList(page, prefix);
      await expect(tableRows(page)).toHaveCount(1);
      const row = tagRow(page, lab.display);
      await expect(row.getByRole("cell").first()).toContainText(lab.display);
      await expect(row.getByRole("cell").first()).toContainText(
        `Results to follow up ${stamp}`,
      );
      await expectRowValues(row, {
        category: "Lab",
        resource: "Encounter",
        priority: "7",
        status: "Active",
      });
      await expect(row.getByRole("cell").nth(5)).toHaveText("Yes");
      await expect(tagRow(page, child.display)).toHaveCount(0);
    });

    await test.step("Status Archived lists only the archived tag", async () => {
      await selectFromFilterSelect(page, /status/i, "^archived$");
      await expect(tagRow(page, diet.display)).toBeVisible();
      await expect(tableRows(page)).toHaveCount(1);
      await expectRowValues(tagRow(page, diet.display), {
        category: "Diet",
        resource: "Patient",
        priority: "3",
        status: "Archived",
      });
    });

    await test.step("Category and Resource narrow it further", async () => {
      await selectFromFilterSelect(page, /category/i, "^lab$");
      await expect(page.getByText("No tag configs found")).toBeVisible();
      await selectFromFilterSelect(page, /status/i, "^active$");
      await expect(tagRow(page, lab.display)).toBeVisible();
      await expect(tableRows(page)).toHaveCount(1);
      await selectFromFilterSelect(page, /resource/i, "^patient$");
      await expect(page.getByText("No tag configs found")).toBeVisible();
      await selectFromFilterSelect(page, /resource/i, "^encounter$");
      await expect(tagRow(page, lab.display)).toBeVisible();
    });

    await test.step("The details show every field and the child tags", async () => {
      await tagRow(page, lab.display)
        .getByRole("button", { name: "View" })
        .click();
      await expect(
        page.getByRole("heading", { name: lab.display, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Category")).toHaveText("Lab");
      await expect(detailValue(page, "Resource")).toHaveText("Encounter");
      await expect(detailValue(page, "Status")).toHaveText("Active");
      await expect(detailValue(page, "Priority")).toHaveText("7");
      await expect(detailValue(page, "System generated")).toHaveText("No");
      await expect(detailValue(page, "Has children")).toHaveText("Yes");
      await expect(detailValue(page, "Expiry")).toHaveText("Does not expire");
      await expect(detailValue(page, "Managing Organization")).toHaveText(
        department.name,
      );
      await expect(detailValue(page, "Description")).toHaveText(
        `Results to follow up ${stamp}`,
      );
      await expect(detailsCard(page).getByText("Parent Tag")).toHaveCount(0);
      const childTags = getCardByTitle(page, "Child tags");
      await expectRowValues(tagRow(childTags, child.display), {
        category: "Lab",
        resource: "Encounter",
        priority: "7",
        status: "Active",
      });
    });

    await test.step("A child's details link back to its parent", async () => {
      await tagRow(getCardByTitle(page, "Child tags"), child.display)
        .getByRole("button", { name: "View" })
        .click();
      await expect(
        page.getByRole("heading", { name: child.display, exact: true }),
      ).toBeVisible();
      await expect(detailsCard(page).getByText("Has children")).toHaveCount(0);
      await expect(getCardByTitle(page, "Child tags")).toHaveCount(0);
      await detailValue(page, "Parent Tag")
        .getByRole("button", { name: lab.display, exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`${detailsPath(lab.id)}$`));
      await expect(
        page.getByRole("heading", { name: lab.display, exact: true }),
      ).toBeVisible();
    });
  });

  test("a facility admin creates a root tag with the defaults, a colour and a managing department", async ({
    page,
    request,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const display = `Fall risk ${stamp}`;
    const department = await createDepartment(request, getFacilityId(), {
      name: `Tag managers ${stamp}`,
    });
    const posts: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/v1/tag_config/"
      ) {
        posts.push(request.url());
      }
    });

    await openList(page, display);
    await page.getByRole("button", { name: "Add tag config" }).click();
    const sheet = tagSheet(page, "Add tag config");
    const create = sheet.getByRole("button", { name: "Create tag config" });
    const priority = sheet.getByRole("spinbutton", { name: "Priority" });

    await test.step("The form starts Clinical, Patient, priority 100 and Active", async () => {
      await expect(
        sheet.getByRole("combobox", { name: "Category" }),
      ).toHaveText("Clinical");
      await expect(
        sheet.getByRole("combobox", { name: "Resource" }),
      ).toHaveText("Patient");
      await expect(priority).toHaveValue("100");
      await expect(
        sheet.getByRole("combobox", { name: "Status", exact: true }),
      ).toHaveText("Active");
      await expect(create).toBeDisabled();
    });

    await test.step("A blank name and a negative priority are refused", async () => {
      await priority.fill("-1");
      await expect(create).toBeEnabled();
      await create.click();
      await expect(getFieldErrorMessage(displayNameField(sheet))).toHaveText(
        "This field is required",
      );
      await expect(getFieldErrorMessage(priority)).toHaveText(
        "Priority must be non-negative",
      );
      expect(posts).toEqual([]);
    });

    await test.step("Fill the tag, pick a colour and the managing department", async () => {
      await displayNameField(sheet).fill(display);
      await priority.fill("5");
      await sheet.getByRole("button", { name: "Assign Color" }).click();
      await expect(
        sheet.getByRole("button", { name: "Shuffle Color" }),
      ).toBeVisible();
      await expect(
        sheet.locator('[data-slot="badge"]').filter({ hasText: display }),
      ).toBeVisible();
      await selectDepartment(page, sheet, department.name);
    });

    await test.step("Create saves it and closes the form", async () => {
      await create.click();
      await expectToast(page, "Tag Config created successfully");
      await expect(sheet).toBeHidden();
      const row = tagRow(page, display);
      await expectRowValues(row, {
        category: "Clinical",
        resource: "Patient",
        priority: "5",
        status: "Active",
      });
      const [saved] = await findTags(display);
      expect(saved.metadata?.color).toMatch(/^#[0-9A-F]{6}$/);
    });

    await test.step("The details name the managing department", async () => {
      await tagRow(page, display).getByRole("button", { name: "View" }).click();
      await expect(
        page.getByRole("heading", { name: display, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Managing Organization")).toHaveText(
        department.name,
      );
      await expect(detailValue(page, "Priority")).toHaveText("5");
      await expect(detailValue(page, "Category")).toHaveText("Clinical");
      await expect(detailValue(page, "Has children")).toHaveText("No");
    });
  });

  test("a child tag starts with its parent's category, resource and priority", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const parent = await createTag({
      display: `Isolation ${stamp}`,
      category: "safety",
      resource: "encounter",
      priority: 42,
    });
    const childName = `Contact isolation ${stamp}`;

    await openDetails(page, parent);
    await expect(detailValue(page, "Has children")).toHaveText("No");
    await expect(page.getByText("No child tags found")).toBeVisible();

    await test.step("The child form is prefilled from the parent", async () => {
      await page.getByRole("button", { name: "Add child tag" }).click();
      const sheet = tagSheet(page, "Add child tag");
      await expect(sheet).toContainText(
        `Creating child tag for ${parent.display}`,
      );
      await expect(
        sheet.getByRole("combobox", { name: "Category" }),
      ).toHaveText("Safety");
      const resource = sheet.getByRole("combobox", { name: "Resource" });
      await expect(resource).toHaveText("Encounter");
      await expect(resource).toBeDisabled();
      await expect(
        sheet.getByRole("spinbutton", { name: "Priority" }),
      ).toHaveValue("42");
      await displayNameField(sheet).fill(childName);
      await sheet.getByRole("button", { name: "Create tag config" }).click();
      await expectToast(page, "Tag Config created successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("The child is listed under the parent, which now has children", async () => {
      const childTags = getCardByTitle(page, "Child tags");
      await expectRowValues(tagRow(childTags, childName), {
        category: "Safety",
        resource: "Encounter",
        priority: "42",
        status: "Active",
      });
      await page.reload();
      await expect(detailValue(page, "Has children")).toHaveText("Yes");
    });

    await test.step("The child's details link to the parent", async () => {
      await tagRow(getCardByTitle(page, "Child tags"), childName)
        .getByRole("button", { name: "View" })
        .click();
      await expect(
        page.getByRole("heading", { name: childName, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Category")).toHaveText("Safety");
      await expect(detailValue(page, "Resource")).toHaveText("Encounter");
      await expect(detailValue(page, "Priority")).toHaveText("42");
      await expect(
        detailValue(page, "Parent Tag").getByRole("button", {
          name: parent.display,
          exact: true,
        }),
      ).toBeVisible();
    });
  });

  test("editing a root tag keeps its resource locked and archives it through the status", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const tag = await createTag({
      display: `Diet watch ${stamp}`,
      category: "diet",
      resource: "patient",
      expiryMetadata: {
        autoset_expiry: true,
        expiry_offset: { days: 2 },
        modification_allowed: false,
      },
    });

    await openDetails(page, tag);
    await expect(detailValue(page, "Expiry")).toHaveText(
      "Removed 2 days after it is applied",
    );

    await test.step("The edit form is prefilled and the resource is locked", async () => {
      await page.getByRole("button", { name: "Edit tag" }).click();
      const sheet = tagSheet(page, "Edit tag config");
      await expect(displayNameField(sheet)).toHaveValue(tag.display);
      const resource = sheet.getByRole("combobox", { name: "Resource" });
      await expect(resource).toHaveText("Patient");
      await expect(resource).toBeDisabled();
      const update = sheet.getByRole("button", { name: "Update tag config" });
      await expect(update).toBeDisabled();

      const expire = sheet.getByRole("switch", {
        name: "Expire automatically",
      });
      await expect(expire).toBeChecked();
      await expire.click();
      await sheet
        .getByRole("combobox", { name: "Status", exact: true })
        .click();
      await page.getByRole("option", { name: "Archived", exact: true }).click();
      await update.click();
      await expectToast(page, "Tag Config updated successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("The details show it archived and without expiry", async () => {
      await expect(detailValue(page, "Status")).toHaveText("Archived");
      await expect(detailValue(page, "Expiry")).toHaveText("Does not expire");
      await page.reload();
      await expect(detailValue(page, "Status")).toHaveText("Archived");
    });

    await test.step("It leaves the active list and shows under Archived", async () => {
      await openList(page, tag.display);
      await expect(page.getByText("No tag configs found")).toBeVisible();
      await selectFromFilterSelect(page, /status/i, "^archived$");
      await expectRowValues(tagRow(page, tag.display), {
        category: "Diet",
        resource: "Patient",
        priority: "100",
        status: "Archived",
      });
    });
  });
});

test.describe("Facility tag config: archiving a child tag", () => {
  // The admin opens any patient's profile, where the tag picker is checked.
  test.use({ storageState: "tests/.auth/user.json" });

  test("a child tag is archived only after confirmation and stops being offered", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const facilityId = getFacilityId();
    const group = await createTag({ display: `Mobility ${stamp}` });
    const child = await createTag({
      display: `Wheelchair ${stamp}`,
      parent: group.id,
    });
    const patientId = await createTestPatient("Child tag archive");
    await createTestEncounter(facilityId, patientId);
    const tagsSection = page.locator("#tags");
    const tagPicker = page.getByRole("menu");

    /** Searches the patient's tag picker for the child tag. */
    async function searchPatientTags() {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/demography`,
      );
      await tagsSection.getByRole("button", { name: "Edit" }).click();
      await expect(tagPicker).toBeVisible();
      await tagPicker.getByPlaceholder("Search tags").fill(child.display);
    }

    await test.step("Before archiving, the child is offered for patients", async () => {
      await searchPatientTags();
      await expect(
        tagPicker.getByRole("menuitemcheckbox", { name: child.display }),
      ).toBeVisible();
    });

    await openDetails(page, group);
    const childTags = getCardByTitle(page, "Child tags");
    const row = tagRow(childTags, child.display);
    const dialog = page.getByRole("alertdialog", { name: "Archive Child Tag" });

    await test.step("Archive asks first; Cancel keeps it active", async () => {
      await row.getByRole("button", { name: "Archive" }).click();
      await expect(dialog).toContainText(
        `Are you sure you want to archive ${child.display} child tag? This action cannot be undone.`,
      );
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await expect(row.getByRole("cell").nth(4)).toHaveText("Active");
    });

    await test.step("Confirming archives it and removes the Archive button", async () => {
      await row.getByRole("button", { name: "Archive" }).click();
      await dialog.getByRole("button", { name: /^Archive/ }).click();
      await expectAndDismissToast(page, "Child tag archived successfully");
      await expect(row.getByRole("cell").nth(4)).toHaveText("Archived");
      await expect(row.getByRole("button", { name: "Archive" })).toHaveCount(0);
      await expect(row.getByRole("button", { name: "View" })).toBeVisible();
      await page.reload();
      await expect(
        tagRow(getCardByTitle(page, "Child tags"), child.display)
          .getByRole("cell")
          .nth(4),
      ).toHaveText("Archived");
    });

    await test.step("The archived child is no longer offered for patients", async () => {
      await searchPatientTags();
      await expect(
        tagPicker.getByText("No tags or groups found"),
      ).toBeVisible();
      await expect(
        tagPicker.getByRole("menuitemcheckbox", { name: child.display }),
      ).toHaveCount(0);
    });
  });
});

test.describe("Facility tag config without permission to write", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse can view tags and sees the controls, but the backend refuses her saves", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const tag = await createTag({
      display: `Nurse visible ${stamp}`,
      category: "clinical",
    });
    const refusedName = `Nurse refused ${stamp}`;

    await test.step("The list and the details load", async () => {
      await openList(page, tag.display);
      await expectRowValues(tagRow(page, tag.display), {
        category: "Clinical",
        resource: "Patient",
        priority: "100",
        status: "Active",
      });
      await tagRow(page, tag.display)
        .getByRole("button", { name: "View" })
        .click();
      await expect(
        page.getByRole("heading", { name: tag.display, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Category")).toHaveText("Clinical");
    });

    await test.step("Edit tag is offered, but the update is refused", async () => {
      await page.getByRole("button", { name: "Edit tag" }).click();
      const sheet = tagSheet(page, "Edit tag config");
      await expect(displayNameField(sheet)).toHaveValue(tag.display);
      await displayNameField(sheet).fill(`${tag.display} renamed`);
      await sheet.getByRole("button", { name: "Update tag config" }).click();
      await expectToast(
        page,
        "You do not have permission to write tag configs",
      );
      await expect(
        page.getByText("Tag Config updated successfully"),
      ).toHaveCount(0);
      await sheet.getByRole("button", { name: "Cancel" }).click();
      const [stored] = await findTags(tag.display);
      expect(stored.display).toBe(tag.display);
    });

    await test.step("Add tag config is offered, but the create is refused", async () => {
      await openList(page, refusedName);
      await page.getByRole("button", { name: "Add tag config" }).click();
      const sheet = tagSheet(page, "Add tag config");
      await displayNameField(sheet).fill(refusedName);
      await sheet.getByRole("button", { name: "Create tag config" }).click();
      await expectToast(
        page,
        "You do not have permission to write tag configs",
      );
      await expect(
        page.getByText("Tag Config created successfully"),
      ).toHaveCount(0);
      await sheet.getByRole("button", { name: "Cancel" }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByText("No tag configs found")).toBeVisible();
      expect(await findTags(refusedName)).toEqual([]);
    });
  });
});
