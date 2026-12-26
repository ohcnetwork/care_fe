import { faker } from "@faker-js/faker";
import { apiRequest } from "tests/helper/api";
import { gotoAccountTab, seedPatientAccount } from "tests/helper/chargeItems";
import { archiveTagConfig } from "tests/helper/patientSeed";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Page, test } from "tests/test";

import {
  definitionUrl,
  getChargeItemDefinition,
  seedDefinitionInCategory,
} from "./chargeItemDefinition";

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

const facilityId = getFacilityId();

interface TagRead {
  id: string;
  display: string;
}

/**
 * An Active charge item definition tag scoped to the facility. Quick Add
 * lists the facility's groups by priority, so a low priority puts the
 * test's group on its first page.
 */
function createTag(display: string, parent?: string): Promise<TagRead> {
  return apiRequest("POST", "/api/v1/tag_config/", {
    resource: "charge_item_definition",
    display,
    category: "admin",
    description: "Quick Add package",
    status: "active",
    facility: facilityId,
    priority: -1000,
    parent,
  });
}

/** The tag button of the definition page: "Add Tags", or the chips once tagged. */
function tagButton(page: Page, name: string | RegExp) {
  return page.getByRole("main").getByRole("button", { name });
}

/** Opens the tag picker with `trigger`, searches and clicks a tag. */
async function pickTag(page: Page, trigger: string | RegExp, display: string) {
  await tagButton(page, trigger).click();
  await page.getByPlaceholder("Search tags...").fill(display);
  const updated = expectToast(page, "Tags updated successfully");
  await page.getByRole("menuitemcheckbox", { name: display }).first().click();
  await updated;
  await page.getByRole("menu").press("Escape");
  await expect(page.getByPlaceholder("Search tags...")).toBeHidden();
  await expect(page.locator("li[data-sonner-toast]")).toHaveCount(0);
}

test("a definition tagged with a package shows under that package in Quick Add", async ({
  page,
}) => {
  const token = faker.string.alphanumeric(8);
  const { definition } = await seedDefinitionInCategory(
    facilityId,
    "E2E Package CID",
    { amount: "45" },
  );
  const tagIds = async () =>
    (await getChargeItemDefinition(facilityId, definition.slug)).tags.map(
      ({ id }) => id,
    );
  // Every tag made is archived at the end, even if later setup fails: an
  // active package would show in other specs' Quick Add.
  const made: TagRead[] = [];
  const make = async (name: string, parent?: string) => {
    const tag = await createTag(name, parent);
    made.push(tag);
    return tag;
  };

  try {
    const group = await make(`E2E Packages ${token}`);
    // Both settle before a failure is thrown, so neither escapes cleanup.
    const children = await Promise.allSettled([
      make(`E2E Package A ${token}`, group.id),
      make(`E2E Package B ${token}`, group.id),
    ]);
    const [first, second] = children.map((child) => {
      if (child.status === "rejected") throw child.reason;
      return child.value;
    });
    const { account } = await seedPatientAccount(facilityId, "Quick Add Tag");

    await test.step("Add Tags tags the definition with a package", async () => {
      await page.goto(definitionUrl(facilityId, definition.slug));
      await expect(
        page.getByRole("heading", { name: definition.title }),
      ).toBeVisible();
      await pickTag(page, "Add Tags", first.display);
      await page.reload();
      await expect(tagButton(page, new RegExp(first.display))).toBeVisible();
      expect(await tagIds()).toEqual([first.id]);
    });

    await test.step("A second package of the same group replaces it", async () => {
      await pickTag(page, new RegExp(first.display), second.display);
      await expect(tagButton(page, new RegExp(second.display))).toBeVisible();
      await expect(page.getByRole("main")).not.toContainText(first.display);
      expect(await tagIds()).toEqual([second.id]);
    });

    await test.step("Quick Add lists the package holding the definition", async () => {
      await gotoAccountTab(page, facilityId, account.id, "charge_items");
      await page
        .getByRole("button", { name: "Quick Add", exact: true })
        .click();
      const sheet = page.getByRole("dialog", {
        name: "Quick Add",
        exact: true,
      });
      await expect(
        sheet.getByRole("button", { name: new RegExp(group.display) }),
      ).toBeVisible();
      const card = (tag: TagRead) =>
        sheet
          .locator("div")
          .filter({
            has: page.getByRole("heading", { name: tag.display, exact: true }),
          })
          .filter({ has: page.getByRole("button", { name: /items/i }) })
          .last();
      // The replaced package holds nothing now.
      await expect(card(first)).toContainText("0 items");
      await expect(card(second)).toContainText("1 items");
      await card(second).getByRole("button", { name: "View items" }).click();
      await expect(
        card(second).getByText(definition.title, { exact: true }),
      ).toBeVisible();
      await sheet
        .getByRole("button", { name: new RegExp(second.display) })
        .click();
      await expect(
        sheet.getByText(definition.title, { exact: true }).first(),
      ).toBeVisible();
      await expect(
        sheet.getByRole("button", { name: /^Add Items \(1\)/ }),
      ).toBeEnabled();
    });
  } finally {
    // Children before their group.
    for (const tag of made.reverse()) {
      await archiveTagConfig(tag);
    }
  }
});
