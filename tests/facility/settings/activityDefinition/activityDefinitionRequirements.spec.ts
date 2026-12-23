import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  activityDefinitionUrl,
  copyObservationDefinition,
  copySpecimenDefinition,
  createActivityDefinitionCategory,
  fillRequiredActivityDefinitionFields,
  newActivityDefinitionUrl,
} from "tests/facility/settings/activityDefinition/activityDefinition";
import { createChargeItemCategory } from "tests/facility/settings/chargeItemDefinition/chargeItemDefinition";
import { createChargeItemDefinition } from "tests/helper/billing";
import { expectToast, getCardByTitle } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Linking specimen, observation and charge item requirements to an activity
 * definition. Docs:
 * flows/definitions/activity-definition/link-requirements-to-activity-definition.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

/** The trigger of a requirements picker, by its placeholder. */
function requirementsTrigger(page: Page, placeholder: RegExp): Locator {
  return page.getByRole("combobox").filter({ hasText: placeholder });
}

/** The section of the form that holds a requirement picker, by its label. */
function requirementSection(page: Page, label: string): Locator {
  return page
    .locator("div.rounded-lg")
    .filter({
      has: page.locator("label", { hasText: new RegExp(`^${label}$`) }),
    })
    .last();
}

/**
 * The open specimen or observation picker (a popover with Create New). A
 * closing popover stays in the page until its animation ends.
 */
function openPicker(page: Page): Locator {
  return page
    .locator('[role="dialog"][data-open]')
    .filter({ has: page.getByRole("button", { name: "Create New" }) });
}

/** Opens a requirements picker and searches it; returns the picker. */
async function openRequirementsPicker(
  page: Page,
  section: Locator,
  search: string,
): Promise<Locator> {
  await section.getByRole("combobox").click();
  const picker = openPicker(page);
  await expect(picker).toBeVisible();
  const searched = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      new URL(response.url()).searchParams.get("title") === search,
  );
  await picker.locator('[data-slot="command-input"]').fill(search);
  await searched;
  return picker;
}

test.describe("Activity definition requirements", () => {
  test("Create New in the specimen picker adds the definition without selecting it", async ({
    page,
  }) => {
    const category = await createActivityDefinitionCategory(
      facilityId,
      `E2E AD category ${faker.string.alphanumeric(8)}`,
    );
    const specimenTitle = `E2E New specimen ${faker.string.alphanumeric(8)}`;
    await page.goto(newActivityDefinitionUrl(facilityId, category.slug));
    const section = requirementSection(page, "Specimen Requirements");

    await test.step("Create New opens the specimen form in a panel", async () => {
      await section.getByRole("combobox").click();
      // Ensure a list item is rendered behind the sheet so pressing Enter
      // inside the sheet would select it if keydown leaked into Command.
      await expect(openPicker(page).getByRole("option").first()).toBeVisible();
      await page.getByRole("button", { name: "Create New" }).click();
      const panel = page.getByRole("dialog").filter({
        has: page.getByRole("heading", {
          name: "Create Specimen Definition",
        }),
      });
      await expect(
        panel.getByRole("heading", { name: "Create Specimen Definition" }),
      ).toBeVisible();
      await panel.getByRole("textbox", { name: "Title *" }).fill(specimenTitle);
      const description = panel.getByRole("textbox", {
        name: "Description *",
      });
      await description.fill("First line");
      await description.press("Enter");
      await description.pressSequentially("Second line");
      await expect(description).toHaveValue("First line\nSecond line");
      await panel.getByRole("combobox", { name: "Type Collected *" }).click();
      await page.getByRole("option", { name: "Abscess", exact: true }).click();
      await panel.getByRole("button", { name: /save/i }).click();
      await expectToast(page, "Specimen definition created");
      await expect(
        page.getByRole("heading", { name: "Create Specimen Definition" }),
      ).toBeHidden();
    });

    await test.step("The picker lists the new definition, not selected", async () => {
      const picker = openPicker(page);
      if (!(await picker.isVisible())) {
        await section.getByRole("combobox").click();
      }
      const searched = page.waitForResponse(
        (response) =>
          new URL(response.url()).searchParams.get("title") === specimenTitle,
      );
      await picker.locator('[data-slot="command-input"]').fill(specimenTitle);
      await searched;
      const option = picker.getByRole("option", { name: specimenTitle });
      await expect(option).toBeVisible();
      // An unselected option keeps its add button, and nothing is listed
      // as selected.
      await expect(option.getByRole("button")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(
        requirementsTrigger(page, /Select Specimen Requirements/),
      ).toBeVisible();
      await expect(section.getByText(specimenTitle)).toHaveCount(0);
    });
  });

  test("pickers offer only Active definitions; observations are single-use and charge items toggle", async ({
    page,
  }) => {
    const token = faker.string.alpha(10).toLowerCase();
    const category = await createActivityDefinitionCategory(
      facilityId,
      `E2E AD category ${faker.string.alphanumeric(8)}`,
    );
    const chargeCategory = await createChargeItemCategory(facilityId);
    const [
      activeSpecimen,
      retiredSpecimen,
      activeObservation,
      retiredObservation,
      activeCharge,
      retiredCharge,
    ] = await Promise.all([
      copySpecimenDefinition(facilityId, {
        from: "urinalysis-specimen",
        title: `Active specimen ${token}`,
      }),
      copySpecimenDefinition(facilityId, {
        from: "urinalysis-specimen",
        title: `Retired specimen ${token}`,
        status: "retired",
      }),
      copyObservationDefinition(facilityId, {
        from: "urinalysis-observation",
        title: `Active observation ${token}`,
      }),
      copyObservationDefinition(facilityId, {
        from: "urinalysis-observation",
        title: `Retired observation ${token}`,
        status: "retired",
      }),
      createChargeItemDefinition(facilityId, {
        title: `Active charge ${token}`,
        category: chargeCategory.slug,
      }),
      createChargeItemDefinition(facilityId, {
        title: `Retired charge ${token}`,
        category: chargeCategory.slug,
        status: "retired",
      }),
    ]);

    await page.goto(newActivityDefinitionUrl(facilityId, category.slug));
    const data = await fillRequiredActivityDefinitionFields(page);

    await test.step("Specimens: only the Active one is offered, and it can be added twice", async () => {
      const section = requirementSection(page, "Specimen Requirements");
      const picker = await openRequirementsPicker(page, section, token);
      const option = picker.getByRole("option", { name: activeSpecimen.title });
      await expect(option).toBeVisible();
      await expect(
        picker.getByRole("option", { name: retiredSpecimen.title }),
      ).toHaveCount(0);
      await option.getByRole("button").click();
      await option.getByRole("button").click();
      await page.keyboard.press("Escape");
      await expect(section.getByRole("combobox")).toHaveText(
        /2\s*Items Selected/i,
      );
    });

    await test.step("Observations: only the Active one is offered, and only once", async () => {
      const section = requirementSection(page, "Observation Requirements");
      const picker = await openRequirementsPicker(page, section, token);
      const option = picker.getByRole("option", {
        name: activeObservation.title,
      });
      await expect(option).toBeVisible();
      await expect(
        picker.getByRole("option", { name: retiredObservation.title }),
      ).toHaveCount(0);
      await option.getByRole("button").click();
      // A selected observation loses its add button; picking it again is
      // ignored.
      await expect(option.getByRole("button")).toHaveCount(0);
      await option.click();
      await page.keyboard.press("Escape");
      await expect(section.getByRole("combobox")).toHaveText(
        /1\s*Items Selected/i,
      );
    });

    await test.step("Charge items: only the Active one is offered; picking it again removes it", async () => {
      const section = requirementSection(page, "Charge Item Definitions");
      const trigger = section
        .getByRole("combobox")
        .filter({ hasText: /Select Charge Item Definitions/ });
      const pick = async () => {
        await trigger.click();
        const search = page.getByPlaceholder("Search charge item definitions");
        const searched = page.waitForResponse(
          (response) =>
            new URL(response.url()).searchParams.get("title") === token,
        );
        await search.fill(token);
        await searched;
        await expect(
          page.getByRole("option", { name: activeCharge.title }),
        ).toBeVisible();
        await expect(
          page.getByRole("option", { name: retiredCharge.title }),
        ).toHaveCount(0);
        await page.getByRole("option", { name: activeCharge.title }).click();
        await page.keyboard.press("Escape");
      };
      await pick();
      await expect(section.getByText(activeCharge.title)).toBeVisible();
      await pick();
      await expect(section.getByText(activeCharge.title)).toHaveCount(0);
      await pick();
      await expect(section.getByText(activeCharge.title)).toBeVisible();
    });

    await test.step("The saved definition lists exactly what was picked", async () => {
      await page.getByRole("button", { name: /^create$/i }).click();
      await expectToast(page, "Activity definition created successfully");
      await page.goto(
        activityDefinitionUrl(facilityId, `f-${facilityId}-${data.slug}`),
      );
      await expect(
        page.getByRole("heading", { name: data.title }),
      ).toBeVisible();
      await expect(
        getCardByTitle(page, "Specimen Requirements").getByText(
          activeSpecimen.title,
          { exact: true },
        ),
      ).toHaveCount(2);
      await expect(
        getCardByTitle(page, "Observation Result Requirements").getByText(
          activeObservation.title,
          { exact: true },
        ),
      ).toHaveCount(1);
      const charges = getCardByTitle(page, "Charge Item Definitions");
      await expect(
        charges.getByText(activeCharge.title, { exact: true }),
      ).toHaveCount(1);
      await expect(charges.getByText(retiredCharge.title)).toHaveCount(0);
    });
  });
});
