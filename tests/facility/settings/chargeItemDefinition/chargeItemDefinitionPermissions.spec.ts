import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  createChargeItemCategory,
  definitionUrl,
  findChargeItemDefinitions,
  getChargeItemDefinition,
  openCategory,
  seedDefinitionInCategory,
} from "tests/facility/settings/chargeItemDefinition/chargeItemDefinition";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A nurse of the facility's root department can read charge item
 * definitions but holds no "Can Create Charge Item Definition on Facility":
 * the forms open, and the server refuses every save.
 * Docs: flows/definitions/charge-item-definition/create-charge-item-definition.mdx
 * and update-or-retire-charge-item-definition.mdx.
 */

test.use({ storageState: "tests/.auth/nurse.json" });

const facilityId = getFacilityId();
const ACCESS_DENIED = "Access Denied to Charge Item Definition";

test.describe("Charge item definition permissions (nurse)", () => {
  test("Add Definition is offered but Create is refused", async ({ page }) => {
    const category = await createChargeItemCategory(facilityId);
    const title = `E2E Nurse CID ${faker.string.alphanumeric(8)}`;

    await openCategory(page, facilityId, category.slug);
    await page.getByRole("button", { name: "Add Definition" }).click();
    await page.getByRole("textbox", { name: /title/i }).fill(title);
    await page.getByRole("textbox", { name: /base price/i }).fill("50");
    const refused = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/charge_item_definition/"),
    );
    await page.getByRole("button", { name: /create/i }).click();
    expect((await refused).status()).toBe(403);
    await expectToast(page, ACCESS_DENIED);
    await expect(page).toHaveURL(/\/new$/);
    expect(await findChargeItemDefinitions(facilityId, title)).toEqual([]);
  });

  test("Update and Delete are offered but refused", async ({ page }) => {
    const { definition } = await seedDefinitionInCategory(
      facilityId,
      "E2E Nurse edit CID",
    );

    await test.step("Update is refused", async () => {
      await page.goto(`${definitionUrl(facilityId, definition.slug)}/edit`);
      await page
        .getByRole("textbox", { name: /title/i })
        .fill(`${definition.title} renamed`);
      await page.getByRole("button", { name: "Update" }).click();
      await expectToast(page, ACCESS_DENIED);
      await expect(page).toHaveURL(/\/edit$/);
    });

    await test.step("Delete is refused", async () => {
      await page.goto(definitionUrl(facilityId, definition.slug));
      await page.getByRole("button", { name: "Delete" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Confirm" })
        .click();
      await expectToast(page, ACCESS_DENIED);
      await page.reload();
      await expect(
        page.getByRole("heading", { name: definition.title }),
      ).toBeVisible();
      await expect(page.getByText("Active", { exact: true })).toBeVisible();
    });

    const saved = await getChargeItemDefinition(facilityId, definition.slug);
    expect(saved.title).toBe(definition.title);
    expect(saved.status).toBe("active");
  });
});
