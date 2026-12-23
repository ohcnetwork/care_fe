import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { openPatientHome } from "tests/helper/patientHome";
import {
  applyPatientFacilityTag,
  assignUserToPatient,
  createPatientTagConfig,
  createSeededPatient,
  type SeededPatient,
} from "tests/helper/patientSeed";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const TAGS_UPDATED = "Tags updated successfully";

const tagsSection = (page: Page) => page.locator("#tags");
const tagPicker = (page: Page) => page.getByRole("menu");
/** The tags in the profile header, after the "Patient Tags:" label. */
const headerTags = (page: Page) =>
  page.getByText("Patient Tags:", { exact: true }).locator("..");

async function openProfile(page: Page, facilityId: string, patientId: string) {
  await page.goto(`/facility/${facilityId}/patient/${patientId}/demography`);
  await expect(
    tagsSection(page).getByRole("heading", { name: "Patient Tags" }),
  ).toBeVisible();
}

async function openTagPicker(page: Page) {
  await tagsSection(page).getByRole("button", { name: "Edit" }).click();
  await expect(tagPicker(page)).toBeVisible();
}

async function searchTags(page: Page, text: string) {
  await tagPicker(page).getByPlaceholder("Search tags").fill(text);
}

test.describe("Manage patient tags", () => {
  let facilityId: string;
  let patient: SeededPatient;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patient = await createSeededPatient();
    await createTestEncounter(facilityId, patient.id);
  });

  test("applies and removes a tag from the profile", async ({ page }) => {
    const tag = await createPatientTagConfig({ facilityId });
    await openProfile(page, facilityId, patient.id);
    await expect(headerTags(page)).toHaveCount(0);

    await test.step("Apply the tag", async () => {
      await openTagPicker(page);
      await searchTags(page, tag.display);
      await expect(tagPicker(page).getByText("Other Tags")).toBeVisible();
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display })
        .click();
      await expectToast(page, TAGS_UPDATED);
      await expect(tagPicker(page).getByText("Selected Tags")).toBeVisible();
      await expect(
        tagPicker(page).getByRole("menuitemcheckbox", { name: tag.display }),
      ).toBeChecked();
      await page.keyboard.press("Escape");
    });

    await test.step("The section and the header show the tag", async () => {
      await expect(tagsSection(page)).toContainText(
        `${tag.display}${tag.display}`,
      );
      await expect(headerTags(page)).toContainText(tag.display);
    });

    await test.step("Remove the tag under Selected Tags", async () => {
      // Removing it shows the same toast: wait for the first one to close.
      // Its Close button would also close the picker.
      await expect(
        page.locator("li[data-sonner-toast]").filter({ hasText: TAGS_UPDATED }),
      ).toHaveCount(0);
      await openTagPicker(page);
      await expect(tagPicker(page).getByText("Selected Tags")).toBeVisible();
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display, checked: true })
        .click();
      await expectToast(page, TAGS_UPDATED);
      await page.keyboard.press("Escape");
      await expect(tagsSection(page)).not.toContainText(tag.display);
      await expect(headerTags(page)).toHaveCount(0);
      await page.reload();
      await expect(
        tagsSection(page).getByRole("heading", { name: "Patient Tags" }),
      ).toBeVisible();
      await expect(tagsSection(page)).not.toContainText(tag.display);
    });
  });

  test("a tag group keeps one tag at a time", async ({ page }) => {
    const suffix = faker.string.alphanumeric(8);
    const group = await createPatientTagConfig({
      facilityId,
      display: `E2E Group ${suffix}`,
    });
    const first = await createPatientTagConfig({
      facilityId,
      parent: group.id,
      display: `E2E First ${suffix}`,
    });
    const second = await createPatientTagConfig({
      facilityId,
      parent: group.id,
      display: `E2E Second ${suffix}`,
    });

    await openProfile(page, facilityId, patient.id);
    const children = page.getByRole("dialog");

    /** Opens the group's tags from the picker. */
    async function openGroup() {
      await openTagPicker(page);
      await searchTags(page, group.display);
      await expect(tagPicker(page).getByText("Tag Groups")).toBeVisible();
      const groupButton = tagPicker(page).getByRole("button", {
        name: group.display,
      });
      await expect(groupButton).toContainText("Group");
      await groupButton.click();
      await expect(
        children.getByRole("checkbox", { name: first.display }),
      ).toBeVisible();
    }

    await test.step("Pick the first tag of the group", async () => {
      await openGroup();
      await expect(
        children.getByRole("checkbox", { name: second.display }),
      ).not.toBeChecked();
      await children.getByRole("checkbox", { name: first.display }).click();
      await expectAndDismissToast(page, TAGS_UPDATED);
      await expect(tagsSection(page)).toContainText(
        `${group.display}${first.display}`,
      );
    });

    await test.step("The second tag replaces the first", async () => {
      await openGroup();
      await expect(
        children.getByRole("checkbox", { name: first.display }),
      ).toBeChecked();
      await children.getByRole("checkbox", { name: second.display }).click();
      await expectToast(page, TAGS_UPDATED);
    });

    await test.step("The patient has only the second tag", async () => {
      await page.reload();
      await expect(tagsSection(page)).toContainText(
        `${group.display}${second.display}`,
      );
      await expect(tagsSection(page)).not.toContainText(first.display);
      await expect(headerTags(page)).toContainText(
        `${group.display}: ${second.display}`,
      );
    });
  });

  test("the Patient Home card switches between Add Tags and Manage Tags", async ({
    page,
  }) => {
    const tag = await createPatientTagConfig({ facilityId });
    await openPatientHome(page, facilityId, patient.id);

    await test.step("A patient without tags", async () => {
      await expect(page.getByText("No tags assigned")).toBeVisible();
      await page.getByRole("button", { name: "Add Tags" }).click();
    });

    await test.step("Apply a tag", async () => {
      await searchTags(page, tag.display);
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display })
        .click();
      await expectAndDismissToast(page, TAGS_UPDATED);
      await page.keyboard.press("Escape");
      await expect(page.getByText("No tags assigned")).toHaveCount(0);
      await expect(
        page.locator('[data-slot="badge"]', { hasText: tag.display }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Add Tags" })).toHaveCount(
        0,
      );
    });

    await test.step("Remove it with Manage Tags", async () => {
      await page.getByRole("button", { name: "Manage Tags" }).click();
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display, checked: true })
        .click();
      await expectToast(page, TAGS_UPDATED);
      await page.keyboard.press("Escape");
      await expect(page.getByText("No tags assigned")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Add Tags" }),
      ).toBeVisible();
    });
  });

  test("refuses an expiry longer than 3650 days", async ({ page }) => {
    const tag = await createPatientTagConfig({
      facilityId,
      expiryMetadata: { modification_allowed: true },
    });
    const days = page.getByRole("spinbutton", { name: "Days" });
    const apply = page.getByRole("button", { name: "Apply tag" });

    await test.step("Picking the tag asks for its expiry", async () => {
      await openProfile(page, facilityId, patient.id);
      await openTagPicker(page);
      await searchTags(page, tag.display);
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display })
        .click();
      await expect(
        page.getByText(`Set expiry for ${tag.display}`),
      ).toBeVisible();
      await expect(
        page.getByText("Leave empty to apply without an expiry."),
      ).toBeVisible();
    });

    await test.step("3651 days is refused; 3650 days is allowed", async () => {
      await days.fill("3651");
      await expect(
        page.getByText("Expiry can't be longer than 3650 days"),
      ).toBeVisible();
      await expect(apply).toBeDisabled();

      await days.fill("3650");
      await expect(
        page.getByText("Expiry can't be longer than 3650 days"),
      ).toHaveCount(0);
      await expect(apply).toBeEnabled();
    });

    await test.step("A valid expiry applies the tag", async () => {
      await days.fill("5");
      await apply.click();
      await expectToast(page, TAGS_UPDATED);
      await page.keyboard.press("Escape");
      await expect(
        headerTags(page).locator('[data-slot="badge"]', {
          hasText: tag.display,
        }),
      ).toHaveAttribute("title", /^Expires on /);
    });
  });

  test("shows a message when no tag matches the search", async ({ page }) => {
    await test.step("Search the tag picker for an unknown tag", async () => {
      await openProfile(page, facilityId, patient.id);
      await openTagPicker(page);
      await searchTags(page, faker.string.uuid());
    });

    await test.step("The picker says no tag matches", async () => {
      await expect(
        tagPicker(page).getByText("No tags or groups found"),
      ).toBeVisible();
    });
  });

  test("Patient Tags has no Edit without permission to update the patient", async ({
    browser,
  }) => {
    const tag = await createPatientTagConfig({ facilityId });
    const volunteer = await createRoleUser({ role: "Volunteer" });
    await assignUserToPatient(patient.id, volunteer.id, "Volunteer");
    await applyPatientFacilityTag(patient.id, facilityId, tag.id);
    const { context, page } = await newSignedInPage(browser, volunteer);
    try {
      await test.step("The volunteer sees the tags but cannot change them", async () => {
        await openProfile(page, facilityId, patient.id);
        await expect(tagsSection(page)).toContainText(
          `${tag.display}${tag.display}`,
        );
        await expect(
          tagsSection(page).getByRole("button", { name: "Edit" }),
        ).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });
});
