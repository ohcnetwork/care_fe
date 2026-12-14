import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  definitionUrl,
  getChargeItemDefinition,
  seedDefinitionInCategory,
} from "tests/facility/settings/chargeItemDefinition/chargeItemDefinition";
import { createTagConfig } from "tests/helper/billing";
import { archiveTagConfig } from "tests/helper/patientSeed";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Tags on a charge item definition's page.
 * Docs: flows/definitions/charge-item-definition/update-or-retire-charge-item-definition.mdx
 * (Manage tags).
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** The tag button of the definition page: "Add Tags", or the chips once tagged. */
function tagButton(page: Page, name: string | RegExp) {
  return page.getByRole("main").getByRole("button", { name });
}

/** Opens the tag picker with `trigger`, searches and clicks a tag. */
async function toggleTag(
  page: Page,
  trigger: string | RegExp,
  display: string,
) {
  await tagButton(page, trigger).click();
  await page.getByPlaceholder("Search tags...").fill(display);
  await page.getByRole("menuitemcheckbox", { name: display }).first().click();
  await expectToast(page, "Tags updated successfully");
  await page.getByRole("menu").press("Escape");
  await expect(page.getByPlaceholder("Search tags...")).toBeHidden();
  // Gone, so the next toggle's toast is the only one
  await expect(page.locator("li[data-sonner-toast]")).toHaveCount(0);
}

test.describe("Charge item definition tags", () => {
  test("adds a tag, replaces it with another of the same group, and removes it", async ({
    page,
  }) => {
    const token = faker.string.alphanumeric(8);
    const { definition } = await seedDefinitionInCategory(
      facilityId,
      "E2E Tagged CID",
    );
    const group = await createTagConfig(facilityId, {
      resource: "charge_item_definition",
      display: `E2E CID group ${token}`,
    });
    const [first, second] = await Promise.all([
      createTagConfig(facilityId, {
        resource: "charge_item_definition",
        display: `E2E CID first ${token}`,
        parent: group.id,
      }),
      createTagConfig(facilityId, {
        resource: "charge_item_definition",
        display: `E2E CID second ${token}`,
        parent: group.id,
      }),
    ]);
    const tagIds = async () =>
      (await getChargeItemDefinition(facilityId, definition.slug)).tags.map(
        ({ id }) => id,
      );

    try {
      await page.goto(definitionUrl(facilityId, definition.slug));
      await expect(
        page.getByRole("heading", { name: definition.title }),
      ).toBeVisible();

      await test.step("Add Tags adds the first tag", async () => {
        await toggleTag(page, "Add Tags", first.display);
        await expect(tagButton(page, new RegExp(first.display))).toBeVisible();
        await expect(tagButton(page, "Add Tags")).toHaveCount(0);
        await page.reload();
        await expect(tagButton(page, new RegExp(first.display))).toBeVisible();
        expect(await tagIds()).toEqual([first.id]);
      });

      await test.step("A second tag of the same group replaces the first", async () => {
        await toggleTag(page, new RegExp(first.display), second.display);
        await expect(tagButton(page, new RegExp(second.display))).toBeVisible();
        await expect(page.getByRole("main")).not.toContainText(first.display);
        expect(await tagIds()).toEqual([second.id]);
      });

      await test.step("Picking the tag again removes it", async () => {
        await toggleTag(page, new RegExp(second.display), second.display);
        await expect(tagButton(page, "Add Tags")).toBeVisible();
        await page.reload();
        await expect(tagButton(page, "Add Tags")).toBeVisible();
        expect(await tagIds()).toEqual([]);
      });
    } finally {
      for (const tag of [first, second, group]) {
        await archiveTagConfig(tag);
      }
    }
  });
});
