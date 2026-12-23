import { expect, Page, test } from "@playwright/test";
import { createTestPatient } from "tests/helper/patient";
import {
  archiveTagConfig,
  type PatientTagConfig,
} from "tests/helper/patientSeed";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Archives the tag configs named exactly `display`: deployment-wide ones, or
 * the facility's own with `facilityId`. Pickers stop offering them, so a
 * finished test leaves no active tag behind.
 */
async function archiveTagConfigs(display: string, facilityId?: string) {
  const scope = facilityId ? `facility=${facilityId}&facility_only=true&` : "";
  const { results } = await apiRequest<{ results: PatientTagConfig[] }>(
    `/api/v1/tag_config/?${scope}display=${encodeURIComponent(display)}&limit=100`,
  );
  for (const tag of results.filter((item) => item.display === display)) {
    await archiveTagConfig(tag);
  }
}

async function createTagConfigWithExpiry(
  page: Page,
  name: string,
  offset: { days: string; hours?: string },
) {
  await page.getByRole("button", { name: "Add tag config" }).first().click();
  await page.getByRole("textbox", { name: "Display name *" }).fill(name);
  await page.getByRole("switch", { name: "Expire automatically" }).click();
  await page.getByRole("spinbutton", { name: "Days" }).fill(offset.days);
  if (offset.hours) {
    await page.getByRole("spinbutton", { name: "Hours" }).fill(offset.hours);
  }
  await page.getByRole("switch", { name: "Allow changing expiry" }).click();
  await page.getByRole("button", { name: "Create tag config" }).click();
  await expectToast(page, "Tag Config created successfully");
}

test.describe("Tag expiry", () => {
  test("configures expiry on an instance tag config", async ({ page }) => {
    const tagName = `Expiry Tag ${Date.now()}`;
    try {
      await page.goto("/admin/tag_config");

      await test.step("Require a duration when expiring automatically", async () => {
        await page.getByRole("button", { name: "Add tag config" }).click();
        await page
          .getByRole("textbox", { name: "Display name *" })
          .fill(tagName);
        await page
          .getByRole("switch", { name: "Expire automatically" })
          .click();
        await page.getByRole("button", { name: "Create tag config" }).click();
        await expect(
          page.getByText("Enter a duration greater than zero"),
        ).toBeVisible();
        await page.getByRole("spinbutton", { name: "Days" }).fill("4000");
        await page.getByRole("button", { name: "Create tag config" }).click();
        await expect(
          page.getByText("Expiry can't be longer than 3650 days"),
        ).toBeVisible();
      });

      await test.step("Save the expiry rule", async () => {
        await page.getByRole("spinbutton", { name: "Days" }).fill("2");
        await page.getByRole("spinbutton", { name: "Hours" }).fill("6");
        await page
          .getByRole("switch", { name: "Allow changing expiry" })
          .click();
        await page.getByRole("button", { name: "Create tag config" }).click();
        await expectToast(page, "Tag Config created successfully");
      });

      await test.step("Show the rule on the tag details page", async () => {
        await page
          .getByRole("textbox", { name: "Search tag configs" })
          .fill(tagName);
        await page
          .getByRole("row", { name: tagName })
          .getByRole("button")
          .click();
        await expect(
          page.getByText(
            "Removed 2 days 6 hours after it is applied; users can change this when applying",
          ),
        ).toBeVisible();
      });

      await test.step("Prefill the rule when editing", async () => {
        await page.getByRole("button", { name: "Edit tag" }).click();
        await expect(
          page.getByRole("switch", { name: "Expire automatically" }),
        ).toBeChecked();
        await expect(
          page.getByRole("spinbutton", { name: "Days" }),
        ).toHaveValue("2");
        await expect(
          page.getByRole("spinbutton", { name: "Hours" }),
        ).toHaveValue("6");
      });
    } finally {
      await archiveTagConfigs(tagName);
    }
  });

  test("applies a facility tag with a custom expiry to a patient", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    // A patient of the test's own: the shared fixture patient keeps no tag.
    const patientId = await createTestPatient("E2E Tag Expiry");
    const tagName = `Expiry Facility Tag ${Date.now()}`;

    try {
      await test.step("Create a facility tag config with a default expiry", async () => {
        await page.goto(`/facility/${facilityId}/settings/tag_config`);
        await createTagConfigWithExpiry(page, tagName, { days: "1" });
      });

      await test.step("Pick a custom expiry while applying the tag", async () => {
        await page.goto(`/facility/${facilityId}/patient/${patientId}`);
        await page
          .locator("#tags")
          .getByRole("button", { name: "Edit", exact: true })
          .click();
        await page.getByPlaceholder("Search tags").fill(tagName);
        await page.getByRole("menuitemcheckbox", { name: tagName }).click();

        await expect(page.getByText(`Set expiry for ${tagName}`)).toBeVisible();
        await expect(page.getByText("Default expiry: 1 day")).toBeVisible();
        const days = page.getByRole("spinbutton", { name: "Days" });
        await expect(days).toHaveValue("1");
        await days.fill("3");
        const setTagsRequest = page.waitForRequest((request) =>
          request.url().includes("/set_facility_tags/"),
        );
        await page.getByRole("button", { name: "Apply tag" }).click();
        expect((await setTagsRequest).postDataJSON().tags).toEqual([
          { tag: expect.any(String), expiry_offset: { days: 3 } },
        ]);
        await expectToast(page, "Tags updated successfully");
      });

      await test.step("Show the expiry on the applied tag", async () => {
        await page.keyboard.press("Escape");
        await expect(
          page.locator('[data-slot="badge"]', { hasText: tagName }).first(),
        ).toHaveAttribute("title", /^Expires on /);
      });
    } finally {
      await archiveTagConfigs(tagName, facilityId);
    }
  });
});
