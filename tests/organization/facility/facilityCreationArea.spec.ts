import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createArea,
  governmentOrganizationIdByName,
  testDistrict,
} from "tests/helper/governmentOrganization";
import { apiRequest } from "tests/helper/roleUser";

test.use({ storageState: "tests/.auth/user.json" });

// Add Facility from a government organization's Facilities tab: the area
// must be a lowest-level one. The fixture state Kerala has districts below
// it; the lowest level is an area of the spec's own, below the worker's test
// district (other specs add areas below the fixture districts).

const sheet = (page: Page) =>
  page.getByRole("dialog", { name: "Add New Facility" });
/** The area picker's field: one combobox per level, starting at the state. */
const areaField = (page: Page) =>
  sheet(page)
    .locator('[data-slot="form-item"]')
    .filter({ hasText: /^State/ });
const areaLevels = (page: Page) => areaField(page).getByRole("combobox");

/** Picks the organization named `name` at a level of the area picker. */
async function pickArea(page: Page, level: number, name: string) {
  await areaLevels(page).nth(level).click();
  await page
    .getByRole("combobox", { name: "Search option...", exact: true })
    .fill(name);
  const options = page.getByRole("listbox");
  await options.getByRole("option", { name, exact: true }).click();
  await expect(options).toBeHidden();
  await expect(areaLevels(page).nth(level)).toHaveText(name);
}

async function openAddFacility(page: Page, organizationId: string) {
  await page.goto(`/organization/${organizationId}/facilities`);
  await page.getByRole("button", { name: "Add Facility" }).click();
  await expect(sheet(page)).toBeVisible();
}

async function fillRequiredFields(page: Page, name: string) {
  const form = sheet(page);
  await form
    .getByRole("combobox")
    .filter({ hasText: "Select Facility Type" })
    .click();
  await page.getByPlaceholder("Search facility type").fill("Private Hospital");
  await page
    .getByRole("option", { name: "Private Hospital", exact: true })
    .click();
  await form.getByRole("textbox", { name: "Facility Name *" }).fill(name);
  await form
    .getByRole("textbox", { name: "Phone Number *" })
    .fill(`987${faker.string.numeric(7)}`);
  await form
    .getByRole("spinbutton", { name: "PIN Code *" })
    .fill(`67${faker.string.numeric(4)}`);
  await form
    .getByRole("textbox", { name: "Address *" })
    .fill(faker.location.streetAddress());
}

async function facilitiesNamed(name: string) {
  const { results } = await apiRequest<{ results: { name: string }[] }>(
    `/api/v1/facility/?name=${encodeURIComponent(name)}&limit=100`,
  );
  return results.filter((facility) => facility.name === name);
}

test.describe("Add Facility from a government organization", () => {
  test("needs a lowest-level area: the state alone is refused, the lowest-level area creates it", async ({
    page,
  }) => {
    const name = `E2E Area Facility ${faker.string.alphanumeric(8)}`;
    const district = await testDistrict();
    const area = await createArea({ parent: district.id });
    await openAddFacility(page, await governmentOrganizationIdByName("Kerala"));
    await fillRequiredFields(page, name);

    await test.step("The state, which has districts, is refused", async () => {
      await expect(areaLevels(page).first()).toHaveText("Kerala");
      await sheet(page)
        .getByRole("button", { name: "Create Facility" })
        .click();
      await expect(
        areaField(page).locator(':scope > [data-slot="form-message"]'),
      ).toHaveText("This field is required");
      await expect(sheet(page)).toBeVisible();
      expect(await facilitiesNamed(name)).toEqual([]);
    });

    await test.step("A lowest-level area creates the facility", async () => {
      await pickArea(page, 1, district.name);
      await pickArea(page, 2, area.name);
      await sheet(page)
        .getByRole("button", { name: "Create Facility" })
        .click();
      await expect(
        page.getByText("Facility created successfully"),
      ).toBeVisible();
      await expect(sheet(page)).toBeHidden();
      await expect
        .poll(async () => (await facilitiesNamed(name)).length)
        .toBe(1);
    });
  });

  test("from a lowest-level organization the area is already filled", async ({
    page,
  }) => {
    const name = `E2E Leaf Facility ${faker.string.alphanumeric(8)}`;
    const district = await testDistrict();
    const area = await createArea({ parent: district.id });

    await test.step("Add New Facility opens with the area filled in", async () => {
      await openAddFacility(page, area.id);
      await expect(areaLevels(page)).toHaveText([
        "Kerala",
        district.name,
        area.name,
      ]);
    });

    await test.step("With the other fields filled, the facility is created", async () => {
      await fillRequiredFields(page, name);
      await sheet(page)
        .getByRole("button", { name: "Create Facility" })
        .click();
      await expect(
        page.getByText("Facility created successfully"),
      ).toBeVisible();
      await expect
        .poll(async () => (await facilitiesNamed(name)).length)
        .toBe(1);
    });
  });
});
