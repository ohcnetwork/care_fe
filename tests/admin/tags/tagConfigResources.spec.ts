import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  FACILITY_TIME_ZONE,
  createPractitioner,
} from "tests/helper/appointments";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { archiveTagConfig } from "tests/helper/patientSeed";
import { apiRequest } from "tests/helper/roleUser";
import { createTestAppointment } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Admin > Tag Config: a deployment-wide tag is offered only for its
 * resource. The tags are active only while the test runs: other specs'
 * pickers in every facility list them, so they are archived at the end.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

const NO_TAGS = "No tags or groups found";

/** Creates an active deployment-wide tag config for `resource` in the form. */
async function createTagForResource(
  page: Page,
  display: string,
  resource: "Encounter" | "Token Booking",
) {
  await page.getByRole("button", { name: "Add tag config" }).click();
  const sheet = page.getByRole("dialog", {
    name: "Add tag config",
    exact: true,
  });
  await sheet.getByRole("textbox", { name: /^Display name/ }).fill(display);
  await sheet.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Admin", exact: true }).click();
  await sheet.getByRole("combobox", { name: "Resource" }).click();
  await page.getByRole("option", { name: resource, exact: true }).click();
  await expect(sheet.getByRole("combobox", { name: "Resource" })).toHaveText(
    resource,
  );
  await expect(sheet.getByRole("combobox", { name: "Status" })).toHaveText(
    "Active",
  );
  await sheet
    .getByRole("combobox")
    .filter({ hasText: "Select Organization" })
    .click();
  await page.getByRole("option", { name: "Administrator" }).click();
  await sheet.getByRole("button", { name: "Create tag config" }).click();
  await expectToast(page, "Tag Config created successfully");
  await expect(sheet).toBeHidden();
}

/** Archives the deployment-wide tags named exactly `display`. */
async function archiveTagsNamed(display: string) {
  const { results } = await apiRequest<{
    results: { id: string; display: string; facility: unknown }[];
  }>(`/api/v1/tag_config/?display=${encodeURIComponent(display)}&limit=100`);
  for (const tag of results.filter((item) => item.display === display)) {
    await archiveTagConfig(tag);
  }
}

/**
 * Searches the open tag picker for each name: `offered` is listed, every
 * name in `notOffered` finds nothing.
 */
async function expectPickerOffers(
  picker: Locator,
  offered: string | null,
  notOffered: string[],
) {
  const search = picker.getByPlaceholder("Search tags");
  if (offered) {
    await search.fill(offered);
    await expect(
      picker.getByRole("menuitemcheckbox", { name: offered, exact: true }),
    ).toBeVisible();
  }
  for (const name of notOffered) {
    await search.fill(name);
    await expect(picker.getByText(NO_TAGS, { exact: true })).toBeVisible();
    await expect(
      picker.getByRole("menuitemcheckbox", { name, exact: true }),
    ).toHaveCount(0);
  }
}

test.describe("Tag config resources", () => {
  test("an Encounter tag is offered on encounters and a Token Booking tag on appointments, neither on patients", async ({
    page,
    request,
  }) => {
    test.slow();
    const suffix = faker.string.alphanumeric(8);
    const encounterTag = `E2E Encounter Resource ${suffix}`;
    const bookingTag = `E2E Booking Resource ${suffix}`;
    const facilityId = getFacilityId();

    try {
      await test.step("Create an Encounter and a Token Booking tag config", async () => {
        await page.goto("/admin/tag_config");
        await expect(
          page.getByRole("heading", { name: "Tag config", exact: true }),
        ).toBeVisible();
        await createTagForResource(page, encounterTag, "Encounter");
        await createTagForResource(page, bookingTag, "Token Booking");
        await page
          .getByRole("textbox", { name: "Search tag configs" })
          .fill(suffix);
        for (const [display, resource] of [
          [encounterTag, "Encounter"],
          [bookingTag, "Token Booking"],
        ]) {
          const cells = page
            .getByRole("row")
            .filter({ hasText: display })
            .getByRole("cell");
          await expect(cells.nth(2)).toHaveText(resource);
          await expect(cells.nth(4)).toHaveText("Active");
        }
      });

      const patientId = await createTestPatient("Tag Resources");
      const encounterId = await createTestEncounter(facilityId, patientId);

      await test.step("An encounter's tags offer only the Encounter tag", async () => {
        await page.goto(
          `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
        );
        await page
          .getByRole("region", { name: "Encounter Tags", exact: true })
          .getByRole("button", { name: "Edit" })
          .click();
        const picker = page.getByRole("menu");
        await expect(picker).toBeVisible();
        await expectPickerOffers(picker, encounterTag, [bookingTag]);
        await page.keyboard.press("Escape");
      });

      await test.step("A patient's tags offer neither", async () => {
        await page.goto(
          `/facility/${facilityId}/patient/${patientId}/demography`,
        );
        const tags = page.locator("#tags");
        await expect(
          tags.getByRole("heading", { name: "Patient Tags" }),
        ).toBeVisible();
        await tags.getByRole("button", { name: "Edit" }).click();
        const picker = page.getByRole("menu");
        await expect(picker).toBeVisible();
        await expectPickerOffers(picker, null, [encounterTag, bookingTag]);
        await page.keyboard.press("Escape");
      });

      await test.step("An appointment's Add Tags offers only the Token Booking tag", async () => {
        const practitioner = await createPractitioner();
        const { path } = await createTestAppointment(request, {
          resourceId: practitioner.id,
          patientId,
        });
        await page.goto(path);
        await page
          .getByRole("button", { name: "Add Tags", exact: true })
          .click();
        const picker = page.getByRole("menu");
        await expect(picker).toBeVisible();
        await expectPickerOffers(picker, bookingTag, [encounterTag]);
        await page.keyboard.press("Escape");
      });
    } finally {
      await archiveTagsNamed(encounterTag);
      await archiveTagsNamed(bookingTag);
    }
  });
});
