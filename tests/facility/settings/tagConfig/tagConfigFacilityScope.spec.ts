import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createFacility } from "tests/helper/facilitySeed";
import {
  archiveTagConfig,
  createPatientTagConfig,
  createSeededPatient,
  type PatientTagConfig,
} from "tests/helper/patientSeed";
import {
  createRoleUser,
  facilityRootOrganizationId,
  newSignedInPage,
  setFacilityOrganizationRole,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * A tag created in a facility's Settings > Tag config belongs to that
 * facility: a facility admin is offered it on a patient's Patient Tags in
 * this facility only, while an instance tag (Admin > Tag Config) is offered
 * in every facility; and the facility's Tag config list holds only its own
 * tags. The facility admin is a disposable user of the fixture facility and
 * of a second facility of the test's own; the instance tag is archived
 * afterwards.
 */

const tagsSection = (page: Page) => page.locator("#tags");
const tagPicker = (page: Page) => page.getByRole("menu");

async function openPatientTags(
  page: Page,
  facilityId: string,
  patientId: string,
) {
  await page.goto(`/facility/${facilityId}/patient/${patientId}/demography`);
  await expect(
    tagsSection(page).getByRole("heading", { name: "Patient Tags" }),
  ).toBeVisible();
  await tagsSection(page).getByRole("button", { name: "Edit" }).click();
  await expect(tagPicker(page)).toBeVisible();
}

/** The picker's tags whose name holds `text`, after searching for it. */
async function offeredTags(page: Page, text: string) {
  await tagPicker(page).getByPlaceholder("Search tags").fill(text);
  return tagPicker(page).getByRole("menuitemcheckbox");
}

test("a facility's tag is offered only in that facility, instance tags in every facility", async ({
  browser,
  request,
}) => {
  test.slow();
  const stamp = faker.string.alphanumeric(8);
  const facilityId = getFacilityId();
  const facilityTag = `Ward round ${stamp}`;
  const otherFacility = await createFacility(request);
  const patient = await createSeededPatient();
  await createTestEncounter(facilityId, patient.id);
  await createTestEncounter(otherFacility.id, patient.id);
  const facilityAdmin = await createRoleUser({ role: "Facility Admin" });
  await setFacilityOrganizationRole({
    userId: facilityAdmin.id,
    role: facilityAdmin.role,
    facilityId: otherFacility.id,
    organizationId: await facilityRootOrganizationId(otherFacility.id),
  });
  let instanceTag: PatientTagConfig | undefined;
  const { context, page } = await newSignedInPage(browser, facilityAdmin);
  try {
    instanceTag = await createPatientTagConfig({
      display: `Instance ${stamp}`,
    });
    const instanceDisplay = instanceTag.display;

    await test.step("Settings > Tag config: create an Active patient tag", async () => {
      await page.goto(`/facility/${facilityId}/settings/tag_config`);
      await expect(
        page.getByRole("heading", { name: "Tag config", exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Add tag config" }).click();
      const sheet = page.getByRole("dialog", {
        name: "Add tag config",
        exact: true,
      });
      await expect(
        sheet.getByRole("combobox", { name: "Resource" }),
      ).toHaveText("Patient");
      await expect(
        sheet.getByRole("combobox", { name: "Status", exact: true }),
      ).toHaveText("Active");
      await sheet
        .getByRole("textbox", { name: /^Display name/ })
        .fill(facilityTag);
      await sheet.getByRole("button", { name: "Create tag config" }).click();
      await expectToast(page, "Tag Config created successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("This facility's list holds the tag but no instance tags", async () => {
      await page.getByPlaceholder("Search tag configs").fill(stamp);
      const rows = page.locator(
        '[data-slot="table-body"] [data-slot="table-row"]',
      );
      await expect(rows.filter({ hasText: facilityTag })).toHaveCount(1);
      await expect(rows).toHaveCount(1);
      await expect(page.getByText(instanceDisplay)).toHaveCount(0);
    });

    await test.step("Patient Tags in this facility offers both tags", async () => {
      await openPatientTags(page, facilityId, patient.id);
      const tags = await offeredTags(page, stamp);
      await expect(tags.filter({ hasText: facilityTag })).toHaveCount(1);
      await expect(tags.filter({ hasText: instanceDisplay })).toHaveCount(1);
      await page.keyboard.press("Escape");
    });

    await test.step("Patient Tags in another facility offers only the instance tag", async () => {
      await openPatientTags(page, otherFacility.id, patient.id);
      const tags = await offeredTags(page, stamp);
      await expect(tags.filter({ hasText: instanceDisplay })).toHaveCount(1);
      await expect(tags.filter({ hasText: facilityTag })).toHaveCount(0);
      await expect(tags).toHaveCount(1);
      await page.keyboard.press("Escape");
    });
  } finally {
    await context.close();
    if (instanceTag) await archiveTagConfig(instanceTag);
  }
});
