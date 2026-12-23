import { faker } from "@faker-js/faker";
import { expect, Page, test } from "@playwright/test";
import {
  LOINC_CODE_NAME,
  SNOMED_CODE_NAME,
  STATUS_OPTIONS,
  SYSTEM_OPTIONS,
  UCUM_CODE_NAME,
  VALID_LOINC_CODES,
  VALID_SNOMED_CODES,
  VALID_UCUM_CODES,
} from "./valuesetConstants";

test.use({ storageState: "tests/.auth/user.json" });

let name: string;
let slug: string;
let status: string;
let description: string;
let code: string;
let system: string;
let codeName: string;

async function createBasicValueSet(page: Page) {
  await page.getByRole("link", { name: "Create ValueSet" }).click();
  await page.getByRole("textbox", { name: "Name *" }).fill(name);
  await page.getByRole("textbox", { name: "Slug *" }).fill(slug);
  await page.getByRole("button", { name: "Save ValueSet" }).click();
  // Wait for redirect back to valueset list
  await page.waitForURL("**/admin/valuesets");
}

test.describe("ValueSet Edit", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/admin/valuesets");
    name = faker.company.name();
    // This test exercises identifier preservation, independently of the
    // punctuation a generated company name may contain.
    slug = `edit-${faker.string.alphanumeric(12).toLowerCase()}`;
    description = faker.lorem.sentence();
    status = faker.helpers.arrayElement(STATUS_OPTIONS);
    system = faker.helpers.arrayElement(SYSTEM_OPTIONS);
    switch (system) {
      case "SNOMED":
        code = faker.helpers.arrayElement(VALID_SNOMED_CODES);
        codeName = SNOMED_CODE_NAME[code];
        break;
      case "LOINC":
        code = faker.helpers.arrayElement(VALID_LOINC_CODES);
        codeName = LOINC_CODE_NAME[code];
        break;
      case "UCUM":
        code = faker.helpers.arrayElement(VALID_UCUM_CODES);
        codeName = UCUM_CODE_NAME[code];
        break;
    }
    await createBasicValueSet(page);
  });

  test("should edit valueset fields while preserving its slug", async ({
    page,
  }) => {
    await page.getByRole("textbox", { name: "Search ValueSets" }).fill(name);
    // Another value set can share the generated name, and the unfiltered list
    // shows other specs' newest ones first: open the row with this slug.
    await page
      .getByRole("row")
      .filter({ hasText: slug })
      .getByRole("link", { name: /edit/i })
      .click();
    await expect(
      page.getByRole("heading", { name: /edit valueset/i }),
    ).toBeVisible();
    const slugInput = page.getByRole("textbox", { name: "Slug *" });
    await expect(slugInput).toBeDisabled();
    await expect(slugInput).toHaveValue(slug);
    await expect(
      page.getByText(
        "The slug cannot be changed after this value set is created.",
      ),
    ).toBeVisible();
    await page.getByRole("textbox", { name: "Name *" }).fill(`${name}-edited`);
    await expect(slugInput).toHaveValue(slug);
    await page.getByRole("textbox", { name: "Description" }).fill(description);
    await page.getByRole("combobox", { name: "Status *" }).click();
    await page.getByRole("option", { name: status }).click();
    await page.getByRole("button", { name: "Add Rule" }).first().click();
    await page.getByRole("combobox", { name: "System" }).click();
    await page.getByRole("option", { name: system }).click();
    await page.getByRole("button", { name: "Add Concept" }).click();
    await page.getByRole("textbox", { name: "Code" }).fill(code);
    await page.getByLabel("Verify code").click();

    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: "Code verified successfully" }),
    ).toBeVisible();

    // Verify the code name is present in the display value
    const displayValue = await page
      .getByRole("textbox", { name: "Display name" })
      .inputValue();
    expect(displayValue).toContain(codeName);

    const [updateRequest] = await Promise.all([
      page.waitForRequest(
        (request) =>
          request.method() === "PUT" &&
          request.url().includes("/api/v1/valueset/"),
      ),
      page.getByRole("button", { name: "Save ValueSet" }).click(),
    ]);
    expect(updateRequest.postDataJSON()).toMatchObject({ slug });

    await expect(page.getByText("ValueSet updated successfully")).toBeVisible();

    await page.getByRole("tab", { name: status }).click();

    await page
      .getByRole("textbox", { name: "Search ValueSets" })
      .fill(`${name}-edited`);

    await expect(
      page.getByRole("cell", { name: `${name}-edited` }),
    ).toBeVisible();
    await expect(page.getByRole("cell", { name: description })).toBeVisible();
    await expect(page.getByRole("cell", { name: status })).toBeVisible();
  });
});
