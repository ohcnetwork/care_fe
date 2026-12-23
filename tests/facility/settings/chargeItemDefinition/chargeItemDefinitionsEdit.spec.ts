import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  definitionRow,
  definitionUrl,
  getChargeItemDefinition,
  seedDefinitionInCategory,
} from "tests/facility/settings/chargeItemDefinition/chargeItemDefinition";
import { inr } from "tests/helper/chargeItems";
import { expectToast, getCardByTitle } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Updating a charge item definition, on a definition of the spec's own.
 * Docs: flows/definitions/charge-item-definition/update-or-retire-charge-item-definition.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Charge Item Definition Edit operations", () => {
  const facilityId = getFacilityId();

  test("Update stays disabled until a change; a new title keeps the slug and returns to the category", async ({
    page,
  }) => {
    const { category, definition } = await seedDefinitionInCategory(
      facilityId,
      "E2E Rename CID",
      { amount: "90" },
    );
    const { slug_config } = await getChargeItemDefinition(
      facilityId,
      definition.slug,
    );
    const newTitle = `E2E Renamed CID ${faker.string.alphanumeric(8)}`;

    await page.goto(`${definitionUrl(facilityId, definition.slug)}/edit`);
    const title = page.getByRole("textbox", { name: /title/i });
    await expect(title).toHaveValue(definition.title);
    await expect(page.getByRole("textbox", { name: /slug/i })).toHaveValue(
      slug_config.slug_value,
    );
    await expect(
      page.getByRole("textbox", { name: /base price/i }),
    ).toHaveValue("90.00");
    const update = page.getByRole("button", { name: "Update" });
    await expect(update).toBeDisabled();

    await title.fill(newTitle);
    // The slug follows the title only while creating.
    await expect(page.getByRole("textbox", { name: /slug/i })).toHaveValue(
      slug_config.slug_value,
    );
    await expect(update).toBeEnabled();
    await update.click();

    await expectToast(page, "Charge item definition updated successfully");
    await expect(page).toHaveURL(
      new RegExp(`/charge_item_definitions/categories/${category.slug}(\\?|$)`),
    );
    await expect(definitionRow(page, newTitle)).toBeVisible();

    await page.goto(definitionUrl(facilityId, definition.slug));
    await expect(page.getByRole("heading", { name: newTitle })).toBeVisible();
    const saved = await getChargeItemDefinition(facilityId, definition.slug);
    expect(saved.title).toBe(newTitle);
    expect(saved.slug).toBe(definition.slug);
  });

  test("edits the details and prices of a definition", async ({ page }) => {
    const { definition } = await seedDefinitionInCategory(
      facilityId,
      "E2E Edit CID",
    );
    const values = {
      title: `E2E Edited CID ${faker.string.alphanumeric(8)}`,
      description: faker.commerce.productDescription(),
      purpose: `Purpose ${faker.string.alphanumeric(8)}`,
      uri: faker.internet.url(),
      basePrice: "240",
      mrp: "300",
      purchasePrice: "180",
    };

    await page.goto(`${definitionUrl(facilityId, definition.slug)}/edit`);
    await expect(page.getByRole("textbox", { name: /title/i })).toHaveValue(
      definition.title,
    );
    await page.getByRole("textbox", { name: /title/i }).fill(values.title);
    await page
      .getByRole("textbox", { name: /description/i })
      .fill(values.description);
    await page.getByRole("textbox", { name: /purpose/i }).fill(values.purpose);
    await page.getByRole("textbox", { name: /uri/i }).fill(values.uri);
    await page
      .getByRole("textbox", { name: /base price/i })
      .fill(values.basePrice);
    await page.getByRole("textbox", { name: /mrp/i }).fill(values.mrp);
    await page
      .getByRole("textbox", { name: /purchase price/i })
      .fill(values.purchasePrice);
    await page.getByRole("button", { name: "Update" }).click();
    await expectToast(page, "Charge item definition updated successfully");

    await definitionRow(page, values.title)
      .getByRole("link", { name: "View" })
      .click();
    await expect(
      page.getByRole("heading", { name: values.title }),
    ).toBeVisible();
    const details = getCardByTitle(page, "Details");
    await expect(details.getByText(values.description)).toBeVisible();
    await expect(
      details.getByText(values.purpose, { exact: true }),
    ).toBeVisible();
    await expect(details.getByText(values.uri)).toBeVisible();
    await expect(page.getByText(inr(values.basePrice)).first()).toBeVisible();
    await expect(page.getByText(inr(values.mrp)).first()).toBeVisible();
    await expect(
      page.getByText(inr(values.purchasePrice)).first(),
    ).toBeVisible();
  });
});
