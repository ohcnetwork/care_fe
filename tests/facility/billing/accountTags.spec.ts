import { faker } from "@faker-js/faker";
import {
  accountField,
  accountListRow,
  openAccountListForPatient,
  openAccountPage,
} from "tests/helper/accounts";
import { apiRequest } from "tests/helper/api";
import {
  createAccount,
  createAccountTagConfig,
  getAccount,
} from "tests/helper/billing";
import { openMultiFilter } from "tests/helper/multiFilter";
import { createTestPatient } from "tests/helper/patient";
import { archiveTagConfig } from "tests/helper/patientSeed";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test, type Locator, type Page } from "tests/test";

/**
 * Adding and removing the tags of an account, on the account page and in the
 * account list.
 * Docs: flows/billing/account/manage-account-tags.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** A new patient with one Active account, and a new account tag. */
async function seedTaggableAccount(prefix: string) {
  const patientId = await createTestPatient(prefix);
  const { name: patientName } = await apiRequest<{ name: string }>(
    "GET",
    `/api/v1/patient/${patientId}/`,
  );
  const account = await createAccount(facilityId, patientId, {
    name: `E2E ${prefix} ${faker.string.alphanumeric(8)}`,
  });
  const tag = await createAccountTagConfig(facilityId, {
    display: `E2E Account tag ${faker.string.alphanumeric(8)}`,
  });
  return { patient: { id: patientId, name: patientName }, account, tag };
}

/** Selects (or clears) a tag in the tag picker that `trigger` opens. */
async function toggleTag(page: Page, trigger: Locator, display: string) {
  await trigger.click();
  await page.getByPlaceholder("Search tags...").fill(display);
  // A selected tag is also listed under the selected tags.
  await page
    .getByRole("menuitemcheckbox", { name: display, exact: true })
    .first()
    .click();
  await expectToast(page, "Tags updated successfully");
  // The clicked row can leave the list (and take the focus with it), so
  // close the picker from the menu itself.
  await page.getByRole("menu").press("Escape");
  await expect(page.getByPlaceholder("Search tags...")).toBeHidden();
}

/** The Tags cell of an account's row in the list. */
function tagsCell(page: Page, accountName: string): Locator {
  // Found by its picker button, as the columns fold with the table's width.
  return accountListRow(page, accountName)
    .getByRole("cell")
    .filter({
      has: page.getByRole("button", { name: /^(Add Tags|Manage Tags)/ }),
    });
}

test.describe("Account tags", () => {
  test("adds and removes an account tag on the account page", async ({
    page,
  }) => {
    const { patient, account, tag } = await seedTaggableAccount("Tagged");
    try {
      await openAccountPage(page, facilityId, account);
      const tags = accountField(page, "Tags");

      await test.step("Add Tags adds the tag", async () => {
        await toggleTag(
          page,
          tags.getByRole("button", { name: "Add Tags" }),
          tag.display,
        );
        await expect(
          tags.getByText(tag.display, { exact: true }),
        ).toBeVisible();
        await expect(
          tags.getByRole("button", { name: "Manage Tags" }),
        ).toBeVisible();
        await page.reload();
        await expect(
          tags.getByText(tag.display, { exact: true }),
        ).toBeVisible();
        expect(
          (await getAccount(facilityId, account.id)).tags.map(({ id }) => id),
        ).toEqual([tag.id]);
      });

      await test.step("The account list shows the tag and its filter finds the account", async () => {
        await openAccountListForPatient(page, facilityId, patient);
        await expect(tagsCell(page, account.name)).toContainText(tag.display);

        // The Tags filter alone lists only this account.
        await page.goto(`/facility/${facilityId}/billing/account`);
        await expect(page.getByRole("row").nth(1)).toBeVisible();
        await openMultiFilter(page, /^Tags$/);
        await page.getByPlaceholder("Search tags...").fill(tag.display);
        await page
          .getByRole("menuitemcheckbox", { name: tag.display, exact: true })
          .click();
        await page.keyboard.press("Escape");
        await expect(page).toHaveURL(new RegExp(`tags=${tag.id}`));
        await expect(page.getByRole("row")).toHaveCount(2);
        await expect(accountListRow(page, account.name)).toBeVisible();
      });

      await test.step("Manage Tags removes the tag", async () => {
        await openAccountPage(page, facilityId, account);
        await toggleTag(
          page,
          tags.getByRole("button", { name: "Manage Tags" }),
          tag.display,
        );
        await expect(tags.getByText(tag.display, { exact: true })).toHaveCount(
          0,
        );
        await expect(
          tags.getByRole("button", { name: "Add Tags" }),
        ).toBeVisible();
        await page.reload();
        await expect(tags.getByText(tag.display, { exact: true })).toHaveCount(
          0,
        );
        expect((await getAccount(facilityId, account.id)).tags).toEqual([]);
      });
    } finally {
      await archiveTagConfig(tag);
    }
  });

  test("edits tags from the account list Tags column", async ({ page }) => {
    const { patient, account, tag } = await seedTaggableAccount("List tagged");
    try {
      await openAccountListForPatient(page, facilityId, patient);
      const cell = tagsCell(page, account.name);

      await test.step("The Tags cell adds the tag", async () => {
        await expect(cell).toContainText("Add Tags");
        await toggleTag(page, cell.getByRole("button"), tag.display);
        await expect(cell).toContainText(tag.display);
        await expect(cell).not.toContainText("Add Tags");
      });

      await test.step("The account page shows the tag", async () => {
        await openAccountPage(page, facilityId, account);
        const tags = accountField(page, "Tags");
        await expect(
          tags.getByText(tag.display, { exact: true }),
        ).toBeVisible();
        await expect(
          tags.getByRole("button", { name: "Manage Tags" }),
        ).toBeVisible();
        expect(
          (await getAccount(facilityId, account.id)).tags.map(({ id }) => id),
        ).toEqual([tag.id]);
      });
    } finally {
      await archiveTagConfig(tag);
    }
  });
});
