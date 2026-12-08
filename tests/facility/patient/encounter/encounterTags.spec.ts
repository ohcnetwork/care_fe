import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createLifecycleEncounter,
  getEncounter,
  type LifecycleEncounter,
  openEncounter,
  statusBadge,
} from "tests/facility/patient/encounter/encounterLifecycle";
import { setEncounterStatus } from "tests/helper/encounter";
import { apiRequest } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Manage encounter tags (flows/clinical/encounter/manage-encounter-tags):
// apply and remove tags from the Encounter Tags panel, one tag per group,
// the expiry step, the encounter list filter, and no edit when closed.

const TAGS_UPDATED = "Tags updated successfully";

interface EncounterTag {
  id: string;
  display: string;
}

/** Creates an active encounter tag of the encounter's facility. */
function createEncounterTag(
  facilityId: string,
  {
    display = `E2E Encounter Tag ${faker.string.alphanumeric(8)}`,
    parent,
    expiryMetadata,
  }: {
    display?: string;
    parent?: string;
    expiryMetadata?: {
      autoset_expiry?: boolean;
      expiry_offset?: { days?: number; hours?: number; minutes?: number };
      modification_allowed?: boolean;
    };
  } = {},
): Promise<EncounterTag> {
  return apiRequest<EncounterTag>("/api/v1/tag_config/", {
    body: {
      display,
      description: "",
      category: "admin",
      status: "active",
      resource: "encounter",
      facility: facilityId,
      ...(parent && { parent }),
      ...(expiryMetadata && { expiry_metadata: expiryMetadata }),
    },
  });
}

/** The ids of the encounter's tags, as the API returns them. */
async function encounterTagIds(encounterId: string) {
  const { tags } = await getEncounter(encounterId);
  return tags.map(({ id }) => id);
}

const tagsPanel = (page: Page) =>
  page.getByRole("region", { name: "Encounter Tags", exact: true });
const tagPicker = (page: Page) => page.getByRole("menu");

async function openTagPicker(page: Page) {
  await tagsPanel(page).getByRole("button", { name: "Edit" }).click();
  await expect(tagPicker(page)).toBeVisible();
}

async function searchTags(page: Page, text: string) {
  await tagPicker(page).getByPlaceholder("Search tags").fill(text);
}

const listUrl = (facilityId: string, query: string) =>
  `/facility/${facilityId}/encounters/patients/all?${query}`;
const encounterCards = (page: Page) =>
  page.locator('[data-cy="encounter-card"]');

test.describe("Manage encounter tags", () => {
  let encounter: LifecycleEncounter;

  test.beforeEach(async () => {
    encounter = await createLifecycleEncounter();
  });

  test("applies and removes a tag, and the encounter list filters by it", async ({
    page,
  }) => {
    const tag = await createEncounterTag(encounter.facilityId);
    const { patient } = await getEncounter(encounter.encounterId);
    await openEncounter(page, encounter);

    await test.step("The panel starts with No tags", async () => {
      await expect(tagsPanel(page).getByText("No tags")).toBeVisible();
    });

    await test.step("A search that finds nothing says so", async () => {
      await openTagPicker(page);
      await searchTags(page, faker.string.uuid());
      await expect(
        tagPicker(page).getByText("No tags or groups found"),
      ).toBeVisible();
    });

    await test.step("Apply the tag", async () => {
      await searchTags(page, tag.display);
      await expect(tagPicker(page).getByText("Other Tags")).toBeVisible();
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display })
        .click();
      // Not dismissed: a click on the toast would close the picker.
      await expectToast(page, TAGS_UPDATED);
      await expect(tagPicker(page).getByText("Selected Tags")).toBeVisible();
      await expect(
        tagPicker(page).getByRole("menuitemcheckbox", { name: tag.display }),
      ).toBeChecked();
      await page.keyboard.press("Escape");
      await expect(tagPicker(page)).toBeHidden();
    });

    await test.step("The panel shows the tag, also after a reload", async () => {
      await expect(
        tagsPanel(page).getByText(tag.display, { exact: true }),
      ).toBeVisible();
      await expect(tagsPanel(page).getByText("No tags")).toHaveCount(0);
      await page.reload();
      await expect(
        tagsPanel(page).getByText(tag.display, { exact: true }),
      ).toBeVisible();
      expect(await encounterTagIds(encounter.encounterId)).toEqual([tag.id]);
    });

    await test.step("The encounter list finds the encounter by the tag", async () => {
      await page.goto(listUrl(encounter.facilityId, `tags=${tag.id}`));
      await expect(encounterCards(page)).toHaveCount(1);
      await expect(encounterCards(page)).toContainText(patient.name);
      await expect(encounterCards(page)).toContainText(tag.display);
    });

    await test.step("Remove the tag under Selected Tags", async () => {
      await openEncounter(page, encounter);
      await openTagPicker(page);
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display, checked: true })
        .click();
      await expectToast(page, TAGS_UPDATED);
      await page.keyboard.press("Escape");
      await expect(tagsPanel(page).getByText("No tags")).toBeVisible();
      await expect(tagsPanel(page).getByText(tag.display)).toHaveCount(0);
      expect(await encounterTagIds(encounter.encounterId)).toEqual([]);
    });

    await test.step("The list no longer finds it", async () => {
      await page.goto(listUrl(encounter.facilityId, `tags=${tag.id}`));
      await expect(
        page.getByRole("heading", {
          name: /^(No encounters found|No visits match)/,
        }),
      ).toBeVisible();
      await expect(encounterCards(page)).toHaveCount(0);
    });
  });

  test("a tag group keeps one tag at a time", async ({ page }) => {
    const suffix = faker.string.alphanumeric(8);
    const group = await createEncounterTag(encounter.facilityId, {
      display: `E2E Group ${suffix}`,
    });
    const first = await createEncounterTag(encounter.facilityId, {
      display: `E2E First ${suffix}`,
      parent: group.id,
    });
    const second = await createEncounterTag(encounter.facilityId, {
      display: `E2E Second ${suffix}`,
      parent: group.id,
    });
    await openEncounter(page, encounter);
    const groupTags = page.getByRole("dialog");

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
        groupTags.getByRole("checkbox", { name: first.display }),
      ).toBeVisible();
    }

    await test.step("Pick the first tag of the group", async () => {
      await openGroup();
      await groupTags.getByRole("checkbox", { name: first.display }).click();
      await expectAndDismissToast(page, TAGS_UPDATED);
      await page.keyboard.press("Escape");
      await expect(
        tagsPanel(page).getByText(`${group.display}: ${first.display}`),
      ).toBeVisible();
    });

    await test.step("The second tag replaces the first", async () => {
      await openGroup();
      await expect(
        groupTags.getByRole("checkbox", { name: first.display }),
      ).toBeChecked();
      await groupTags.getByRole("checkbox", { name: second.display }).click();
      await expectToast(page, TAGS_UPDATED);
      await page.keyboard.press("Escape");
    });

    await test.step("The encounter has only the second tag", async () => {
      await expect(
        tagsPanel(page).getByText(`${group.display}: ${second.display}`),
      ).toBeVisible();
      await page.reload();
      await expect(
        tagsPanel(page).getByText(`${group.display}: ${second.display}`),
      ).toBeVisible();
      await expect(tagsPanel(page).getByText(first.display)).toHaveCount(0);
      expect(await encounterTagIds(encounter.encounterId)).toEqual([second.id]);
    });
  });

  test("a tag with a default expiry asks for it first, and Cancel applies nothing", async ({
    page,
  }) => {
    const tag = await createEncounterTag(encounter.facilityId, {
      expiryMetadata: {
        autoset_expiry: true,
        expiry_offset: { hours: 8 },
        modification_allowed: true,
      },
    });
    await openEncounter(page, encounter);
    const expiryTitle = page.getByText(`Set expiry for ${tag.display}`);

    await test.step("The expiry step shows the default; Cancel goes back", async () => {
      await openTagPicker(page);
      await searchTags(page, tag.display);
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display })
        .click();
      await expect(expiryTitle).toBeVisible();
      await expect(page.getByText("Default expiry: 8 hours")).toBeVisible();
      await expect(page.getByRole("spinbutton", { name: "Hours" })).toHaveValue(
        "8",
      );
      await page.getByRole("button", { name: "Cancel" }).click();
      await expect(expiryTitle).toBeHidden();
      await expect(
        tagPicker(page).getByRole("menuitemcheckbox", { name: tag.display }),
      ).not.toBeChecked();
      await expect(page.getByText(TAGS_UPDATED)).toHaveCount(0);
      expect(await encounterTagIds(encounter.encounterId)).toEqual([]);
    });

    await test.step("Apply tag keeps the default expiry", async () => {
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: tag.display })
        .click();
      await expect(expiryTitle).toBeVisible();
      await page.getByRole("button", { name: "Apply tag" }).click();
      await expectToast(page, TAGS_UPDATED);
      await page.keyboard.press("Escape");
      const badge = tagsPanel(page).locator('[data-slot="badge"]', {
        hasText: tag.display,
      });
      await expect(badge).toHaveAttribute("title", /^Expires on /);
      await expect(badge).toContainText(/in 8/);
      expect(await encounterTagIds(encounter.encounterId)).toEqual([tag.id]);
    });
  });

  test("a closed encounter shows its tags without Edit", async ({ page }) => {
    const tag = await createEncounterTag(encounter.facilityId);
    await apiRequest(`/api/v1/encounter/${encounter.encounterId}/set_tags/`, {
      body: { tags: [{ tag: tag.id }] },
    });
    await setEncounterStatus(encounter.encounterId, "completed");
    await openEncounter(page, encounter);

    await expect(statusBadge(page)).toHaveAccessibleName(
      "Status History: Completed",
    );
    await expect(
      tagsPanel(page).getByText(tag.display, { exact: true }),
    ).toBeVisible();
    await expect(
      tagsPanel(page).getByRole("button", { name: "Edit" }),
    ).toHaveCount(0);
  });
});
