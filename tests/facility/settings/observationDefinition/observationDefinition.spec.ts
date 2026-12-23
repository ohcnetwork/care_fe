import { faker } from "@faker-js/faker";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectToast, selectFromValueSet } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

// Display names: the UCUM value set search matches displays, not codes.
const UNITS = [
  "gram percent",
  "beats / minute",
  "per liter",
  "liter per minute",
];
let unit = faker.helpers.arrayElement(UNITS);

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });

test.describe("Observation Definition Form with Interpretation", () => {
  let facilityId: string;

  // Generate unique observation definition data
  function generateObservationData() {
    const timestamp = Date.now();
    // A unique suffix: the tests below find the saved definition by title.
    const title = `${faker.lorem.words(2)} ${faker.string.alphanumeric(6)}`;
    return {
      title,
      slug: title,
      description: `Test observation definition description ${timestamp}`,
      category: "vital-signs",
      status: "active",
      dataType: "quantity",
    };
  }

  // Helper to fill basic observation definition form fields
  async function fillBasicObservationForm(
    page: Page,
    data: ReturnType<typeof generateObservationData>,
  ) {
    await test.step("Fill basic observation definition fields", async () => {
      // Fill title
      await page.getByRole("textbox", { name: "Title" }).fill(data.title);

      // Fill description
      await page
        .getByRole("textbox", { name: "Description" })
        .fill(data.description);

      // Select category
      await page.getByRole("combobox", { name: "Category" }).click();
      await page.getByRole("option", { name: "Laboratory" }).first().click();

      // Select status
      await page.getByRole("combobox", { name: "Status" }).click();
      await page.getByRole("option", { name: "Active" }).first().click();

      // Select data type
      await page.getByRole("combobox", { name: "Data Type" }).click();
      await page.getByRole("option", { name: "Integer" }).first().click();

      // Select LOINC code (search and select first available)
      await page.getByRole("combobox", { name: "LOINC Code *" }).click();
      await page
        .getByPlaceholder("Search for observation codes")
        .fill("procedure");
      await page.getByRole("option", { name: "Procedure" }).first().click();
      // Let the code search close before a component's code search opens.
      await expect(
        page.getByPlaceholder("Search for observation codes"),
      ).toHaveCount(0);
    });
  }

  /**
   * Adds a condition to the open rule and returns it. Add does nothing until
   * the sheet has loaded the condition metrics, and it shows no loading
   * state, so click it again until the condition is there.
   */
  async function addCondition(scope: Page | Locator, conditionNumber: number) {
    const condition = scope.getByTitle(`Condition ${conditionNumber}`);
    const add = scope
      .getByText("ConditionsAdd")
      .getByRole("button", { name: "Add" });
    await expect(async () => {
      if ((await condition.count()) === 0) await add.click();
      await expect(condition).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    return condition;
  }

  // Helper to add condition with Patient Gender
  async function addGenderCondition(
    page: Page,
    conditionNumber: number,
    gender: string = "Male",
  ) {
    await test.step("Add gender condition", async () => {
      // A new rule starts without conditions: add this one.
      const conditionSelector = await addCondition(page, conditionNumber);
      // Select metric type
      await conditionSelector
        .getByRole("combobox")
        .filter({ hasText: /^Encounter/ })
        .click();

      await page.getByRole("option", { name: "Patient Gender" }).click();

      // Select comparator
      await conditionSelector.getByRole("combobox").nth(1).click();
      await page.getByRole("option", { name: "Equals to" }).click();

      // Select gender value
      await conditionSelector.getByRole("combobox").nth(2).click();
      await page.getByRole("option", { name: gender, exact: true }).click();
    });
  }

  // Helper to add condition with Patient Age
  async function addAgeCondition(
    page: Page,
    conditionNumber: number,
    operation: "equality" | "in_range",
    value?: number,
    min?: number,
    max?: number,
    ageType: string = "years",
  ) {
    await test.step("Add age condition", async () => {
      const conditionSelector = page.getByTitle(`Condition ${conditionNumber}`);

      // Select metric type
      await conditionSelector.getByRole("combobox").nth(0).click();
      await page.getByRole("option", { name: "Patient Age" }).click();

      // Select comparator
      await conditionSelector.getByRole("combobox").nth(1).click();
      await page
        .getByRole("option", {
          name: operation === "equality" ? "Equals to" : "In Range",
        })
        .click();

      if (operation === "equality" && value !== undefined) {
        // Fill value
        await page
          .getByRole("spinbutton", { name: "Value" })
          .fill(value.toString());
        // Select age type
        await page.getByRole("combobox").filter({ hasText: ageType }).click();
        await conditionSelector.getByRole("option", { name: ageType }).click();
      } else if (operation === "in_range") {
        if (min !== undefined) {
          await conditionSelector.getByPlaceholder("Min").fill(min.toString());
        }
        if (max !== undefined) {
          await conditionSelector.getByPlaceholder("Max").fill(max.toString());
        }
      }
    });
  }

  // Helper to add numeric range
  async function addNumericRange(
    page: Page,
    rangeNumber: number,
    isComponent: boolean,
    display: string,
    min?: number,
    max?: number,
  ) {
    await test.step("Add numeric range", async () => {
      // A new rule starts with Range 1; callers add the later rows.
      const rangeSelector = page.getByTitle(`Range ${rangeNumber}`);
      const qualifiedRangesInput = isComponent
        ? `component.0.qualified_ranges.0.ranges.${rangeNumber - 1}`
        : `qualified_ranges.0.ranges.${rangeNumber - 1}`;
      // Fill display
      const displayField = rangeSelector.locator(
        `input[name="${qualifiedRangesInput}.interpretation.display"]`,
      );

      await displayField.fill(display);

      // Fill min if provided
      if (min !== undefined) {
        await rangeSelector
          .locator(`input[name="${qualifiedRangesInput}.min"]`)
          .fill(min.toString());
      }

      // Fill max if provided
      if (max !== undefined) {
        await rangeSelector
          .locator(`input[name="${qualifiedRangesInput}.max"]`)
          .fill(max.toString());
      }
    });
  }

  async function cancelAndDeleteInterpretation(page: Page) {
    await page.getByRole("button", { name: "Cancel" }).click();
  }

  /**
   * After Create, the list opens: find the saved definition by its title and
   * open its detail page.
   */
  async function openSavedDefinition(page: Page, title: string) {
    await expect(page).toHaveURL(/\/settings\/observation_definitions\?/);
    await page.getByPlaceholder("Search definitions").fill(title);
    const row = page.getByRole("row").filter({ hasText: title });
    await expect(row).toHaveCount(1);
    await row.getByRole("link", { name: "View" }).click();
    await expect(
      page.getByRole("heading", { name: title, level: 1 }),
    ).toBeVisible();
  }

  /** A range's summary on the detail page; the form saves two decimals. */
  function rangeText(display: string, min?: number, max?: number) {
    const value = (n: number) => `${n}(\\.00)?`;
    if (min === undefined) {
      return new RegExp(`^${display} when value is less than ${value(max!)}$`);
    }
    if (max === undefined) {
      return new RegExp(
        `^${display} when value is greater than ${value(min)}$`,
      );
    }
    return new RegExp(
      `^${display} when value is between ${value(min)} and ${value(max)}$`,
    );
  }

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    const targetUrl = `/facility/${facilityId}/settings/observation_definitions/new`;
    await page.goto(targetUrl);
  });

  for (const isComponent of [false, true]) {
    test(`a valid ${isComponent ? "component " : ""}interpretation can be saved before filling the parent definition`, async ({
      page,
    }) => {
      if (isComponent) {
        await page
          .getByRole("button", { name: "Add your first component" })
          .click();
      }
      await page
        .getByRole("button", { name: "Add Interpretation", exact: true })
        .last()
        .click();
      await addGenderCondition(page, 1, "Male");
      await addNumericRange(page, 1, isComponent, "Normal Range", 10, 100);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Add/Edit Interpretation" }),
      ).toHaveCount(0);
      await expect(page.getByRole("textbox", { name: /^Title/ })).toBeEmpty();
      await page
        .getByRole("button", { name: "Edit interpretation", exact: true })
        .click();
      await expect(
        page.getByTitle("Range 1").getByPlaceholder("Min", { exact: true }),
      ).toHaveValue("10");
      await expect(
        page.getByTitle("Range 1").getByPlaceholder("Max", { exact: true }),
      ).toHaveValue("100");
    });
  }

  test("should create observation definition with root-level interpretation", async ({
    page,
  }) => {
    const data = generateObservationData();

    // Fill basic form
    await fillBasicObservationForm(page, data);

    // Add root-level interpretation
    await page.getByRole("button", { name: "Add Interpretation" }).click();

    /*     // Wait for sheet to open
        await expect(
          page.getByRole("heading", { name: /Add\/Edit Interpretation/i }),
        ).toBeVisible(); */

    // Add condition
    await addGenderCondition(page, 1, "Male");

    // Add condition - Patient Age
    await addCondition(page, 2);

    await addAgeCondition(page, 2, "in_range", undefined, 18, 65, "Years");

    // Add numeric range
    await addNumericRange(page, 1, false, "Normal Range", 10, 100);

    // Save interpretation
    await page.getByRole("button", { name: "Save" }).click();

    // Verify sheet closes
    await expect(
      page.getByRole("heading", { name: "Add/Edit Interpretation" }),
    ).toBeHidden();

    // Verify interpretation appears in list
    await expect(
      page.getByText("Observation Interpretation (1)"),
    ).toBeVisible();

    // Submit form
    await page.getByRole("button", { name: "Create" }).click();

    // Wait for success message
    await expect(
      page.getByText("observation definition created successfully"),
    ).toBeVisible({ timeout: 10000 });

    await test.step("The detail page lists the saved rule", async () => {
      await openSavedDefinition(page, data.title);
      await expect(page.getByText("Interpretation #1")).toBeVisible();
      await expect(
        page.getByText(rangeText("Normal Range", 10, 100)),
      ).toBeVisible();
      await expect(page.getByText(/^Male/)).toBeVisible();
      await expect(page.getByText(/^18 to 65/)).toBeVisible();
    });
  });

  test("should create observation definition with component-level interpretation", async ({
    page,
  }) => {
    const data = generateObservationData();

    // Fill basic form
    await fillBasicObservationForm(page, data);

    // Add component first
    await page
      .getByRole("button", {
        name: "Add your first component",
      })
      .click();

    // Fill component code
    await page.getByRole("combobox", { name: "Code *", exact: true }).click();
    await page
      .getByPlaceholder("Search for observation codes")
      .fill("Hemoglobin");
    await page.getByRole("option", { name: "Hemoglobin" }).first().click();

    // Select component data type
    await page.getByRole("combobox", { name: "Data Type" }).nth(1).click();
    await page.getByRole("option", { name: "Quantity" }).first().click();

    // Select component unit
    await page
      .getByRole("combobox")
      .filter({ hasText: "search for units" })
      .click();
    await page.getByPlaceholder("Search for units").fill(unit);
    await page.getByRole("option", { name: unit }).first().click();

    // Add component-level interpretation
    await page
      .getByRole("button", { name: "Add Interpretation" })
      .nth(1)
      .click();

    // Wait for sheet to open
    await expect(
      page.getByRole("heading", { name: "Add/Edit Interpretation" }),
    ).toBeVisible();

    // Add condition
    await addGenderCondition(page, 1, "Female");

    // Add numeric range
    await addNumericRange(page, 1, true, "Low", undefined, 50);

    // Save interpretation
    await page.getByRole("button", { name: "Save" }).click();

    // Verify interpretation appears
    await expect(
      page.getByText("Observation Interpretation (1)"),
    ).toBeVisible();

    // Submit form
    await page.getByRole("button", { name: "Create" }).click();

    // Wait for success message
    await expect(
      page.getByText("observation definition created successfully"),
    ).toBeVisible({ timeout: 10000 });

    await test.step("The detail page lists the component's rule", async () => {
      await openSavedDefinition(page, data.title);
      const components = page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByText("Components", { exact: true }) });
      await expect(components.getByText("Interpretation #1")).toBeVisible();
      await expect(
        components.getByText(rangeText("Low", undefined, 50)),
      ).toBeVisible();
      await expect(components.getByText(/^Female/)).toBeVisible();
    });
  });

  test("should enforce mutual exclusivity between root and component interpretations", async ({
    page,
  }) => {
    const data = generateObservationData();

    // Fill basic form
    await fillBasicObservationForm(page, data);

    // Add root-level interpretation first
    await test.step("Add root-level interpretation", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await addGenderCondition(page, 1, "Male");
      await addNumericRange(page, 1, false, "Normal", 0, 100);
      await page.getByRole("button", { name: "Save" }).click();
    });

    // Add component
    await test.step("Add component", async () => {
      await page
        .getByRole("button", {
          name: "Add your first component",
        })
        .click();

      // Picks the first code once the search results have loaded.
      await selectFromValueSet(
        page,
        page.getByRole("combobox", { name: "Code *", exact: true }),
      );

      await page.getByRole("combobox", { name: "Data Type" }).nth(1).click();
      await page
        .getByRole("option", { name: /quantity/i })
        .first()
        .click();

      await page.getByRole("combobox", { name: "Unit" }).nth(1).click();
      await page.getByPlaceholder("Search for units").fill(unit);
      await page.getByRole("option", { name: unit }).first().click();
    });

    // Verify component interpretation section is disabled
    const componentInterpretationSection = page
      .locator("text=Observation Interpretation")
      .nth(1);
    await expect(componentInterpretationSection).toBeVisible();

    // Check for conflict message
    await expect(
      page.getByText("Root-level observation interpretations exist"),
    ).toBeVisible();

    // Only the root section keeps its "Add Interpretation" (it allows several);
    // the component section offers none while root interpretations exist.
    await expect(
      page.getByRole("button", { name: "Add Interpretation" }),
    ).toHaveCount(1);

    // Try to clear root-level interpretation
    await test.step("Clear root-level interpretation", async () => {
      await page
        .getByRole("button", { name: "Clear conflicting interpretations" })
        .click();

      // Verify warning dialog appears
      await expect(
        page.getByRole("heading", { name: "Remove Root Observation" }),
      ).toBeVisible();

      // Confirm clearing
      await page.getByRole("button", { name: "Remove" }).click();

      // Verify root interpretation is cleared and component section becomes enabled
      await expect(
        page.getByText("No interpretations configured").nth(0),
      ).toBeVisible();
      // Verify component interpretation section is enabled
      await expect(
        page.getByText("No interpretations configured").nth(1),
      ).toBeVisible();
    });

    // Now add component-level interpretation
    await test.step("Add component-level interpretation after clearing root", async () => {
      // Find the component interpretation section and add interpretation
      const componentAddButton = page
        .getByRole("button", { name: "Add Interpretation" })
        .last();
      await componentAddButton.click();

      await addGenderCondition(page, 1, "Female");
      await addNumericRange(page, 1, true, "Low", undefined, 50);
      await page.getByRole("button", { name: "Save" }).click();

      // Verify component interpretation is added
      await expect(
        page.getByText("Observation Interpretation (1)"),
      ).toBeVisible();
    });
  });

  test("should enforce mutual exclusivity - component blocks root", async ({
    page,
  }) => {
    const data = generateObservationData();

    // Fill basic form
    await fillBasicObservationForm(page, data);

    // Add component first
    await test.step("Add component with interpretation", async () => {
      await page
        .getByRole("button", {
          name: "Add your first component",
        })
        .click();

      // Picks the first code once the search results have loaded.
      await selectFromValueSet(
        page,
        page.getByRole("combobox", { name: "Code *", exact: true }),
      );

      await page.getByRole("combobox", { name: "Data Type" }).nth(1).click();
      await page
        .getByRole("option", { name: /quantity/i })
        .first()
        .click();

      await page.getByRole("combobox", { name: "Unit" }).nth(1).click();
      await page.getByPlaceholder("Search for units").fill(unit);
      await page.getByRole("option", { name: unit }).first().click();

      // Add component-level interpretation
      await page
        .getByRole("button", { name: "Add Interpretation" })
        .nth(1)
        .click();
      await addGenderCondition(page, 1, "Male");
      await addNumericRange(page, 1, true, "Normal", 0, 100);
      await page.getByRole("button", { name: "Save" }).click();
    });

    // Verify root-level interpretation section is disabled
    await test.step("Verify root interpretation is disabled", async () => {
      await expect(
        page.getByText("Component-level observation interpretations exist"),
      ).toBeVisible();

      // Root-level Add Interpretation button should be disabled or conflict message should be visible
      const rootSection = page
        .locator("text=Observation Interpretation")
        .nth(0);
      await expect(rootSection).toBeVisible();
    });

    // Clear component interpretation
    await test.step("Clear component interpretation", async () => {
      await page
        .getByRole("button", { name: "Clear conflicting interpretations" })
        .click();

      await expect(
        page.getByRole("heading", {
          name: "Remove Component Observation Interpretation",
        }),
      ).toBeVisible();

      await page.getByRole("button", { name: "Remove" }).click();

      // Verify component interpretation is cleared
      await expect(page.getByText("No interpretations configured")).toHaveCount(
        2,
      );
    });

    // Now add root-level interpretation
    await test.step("Add root-level interpretation after clearing component", async () => {
      await page
        .getByRole("button", { name: "Add Interpretation" })
        .nth(0)
        .click();

      await addGenderCondition(page, 1, "Female");
      await addNumericRange(page, 1, false, "High", 100, undefined);
      await page.getByRole("button", { name: "Save" }).click();

      await expect(
        page.getByText("Observation Interpretation (1)"),
      ).toBeVisible();
    });
  });

  test("should create interpretation with multiple conditions and ranges", async ({
    page,
  }) => {
    const data = generateObservationData();

    // Fill basic form
    await fillBasicObservationForm(page, data);

    // Add root-level interpretation with multiple conditions and ranges
    await test.step("Add interpretation with multiple conditions and ranges", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();

      // Add first condition - Gender
      await addGenderCondition(page, 1, "Male");

      // Add second condition - Age
      await addCondition(page, 2);
      await addAgeCondition(page, 2, "in_range", undefined, 18, 65, "Years");

      // Add first range
      await addNumericRange(page, 1, false, "Low", undefined, 50);

      await page
        .getByText("RangesAdd")
        .getByRole("button", { name: "Add" })
        .click();
      // Add second range
      await addNumericRange(page, 2, false, "Normal", 51, 100);

      await page
        .getByText("RangesAdd")
        .getByRole("button", { name: "Add" })
        .click();
      // Add third range
      await addNumericRange(page, 3, false, "High", 101, undefined);

      // Save interpretation
      await page.getByRole("button", { name: "Save" }).click();

      // Verify interpretation summary shows multiple conditions and ranges
      await expect(
        page.getByText("Observation Interpretation (1)"),
      ).toBeVisible();
    });

    // Submit form
    await page.getByRole("button", { name: "Create" }).click();
    await expect(
      page.getByText("observation definition created successfully"),
    ).toBeVisible({ timeout: 10000 });

    await test.step("The detail page lists every range of the rule", async () => {
      await openSavedDefinition(page, data.title);
      await expect(
        page.getByText(rangeText("Low", undefined, 50)),
      ).toBeVisible();
      await expect(page.getByText(rangeText("Normal", 51, 100))).toBeVisible();
      await expect(page.getByText(rangeText("High", 101))).toBeVisible();
    });
  });

  test("should edit existing interpretation", async ({ page }) => {
    const data = generateObservationData();

    // Fill basic form
    await fillBasicObservationForm(page, data);

    // Create initial interpretation
    await test.step("Create initial interpretation", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await addGenderCondition(page, 1, "Male");
      await addNumericRange(page, 1, false, "Normal", 0, 100);
      await page.getByRole("button", { name: "Save" }).click();

      // Explicitly wait for the sheet's exit animation to complete and the
      // dialog to unmount, so the overlay no longer intercepts clicks
      await page.getByRole("dialog").waitFor({ state: "detached" });
    });

    // Edit interpretation
    await test.step("Edit interpretation", async () => {
      await page
        .getByRole("button", { name: "Edit interpretation" })
        .first()
        .click();

      // Wait for sheet to open
      await expect(
        page.getByRole("heading", { name: "Add/Edit Interpretation" }),
      ).toBeVisible();

      // Modify condition - change gender
      await page.getByRole("combobox").nth(2).click();
      await page.getByRole("option", { name: "Female", exact: true }).click();

      // Modify range - change display

      await page
        .locator(
          'input[name="qualified_ranges.0.ranges.0.interpretation.display"]',
        )
        .fill("Updated Normal");

      // Modify range - change values
      await page
        .locator('input[name="qualified_ranges.0.ranges.0.min"]')
        .fill("10");
      await page
        .locator('input[name="qualified_ranges.0.ranges.0.max"]')
        .fill("90");

      // Save changes
      await page.getByRole("button", { name: "Save" }).click();

      // Verify sheet closes
      await expect(
        page.getByRole("heading", { name: "Add/Edit Interpretation" }),
      ).toBeHidden();
    });

    // Submit form
    await page.getByRole("button", { name: "Create" }).click();
    await expect(
      page.getByText("observation definition created successfully"),
    ).toBeVisible({ timeout: 10000 });

    await test.step("The detail page shows the edited rule", async () => {
      await openSavedDefinition(page, data.title);
      await expect(
        page.getByText(rangeText("Updated Normal", 10, 90)),
      ).toBeVisible();
      await expect(page.getByText(/^Female/)).toBeVisible();
      await expect(page.getByText(/^Male/)).toHaveCount(0);
    });
  });

  test("should delete interpretation", async ({ page }) => {
    const data = generateObservationData();

    // Fill basic form
    await fillBasicObservationForm(page, data);

    // Create interpretation
    await test.step("Create interpretation", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await addGenderCondition(page, 1, "Male");
      await addNumericRange(page, 1, false, "Normal", 0, 100);
      await page.getByRole("button", { name: "Save" }).click();

      // Explicitly wait for the sheet's exit animation to complete and the
      // dialog to unmount, so the overlay no longer intercepts clicks
      await page.getByRole("dialog").waitFor({ state: "detached" });

      // Verify interpretation appears
      await expect(
        page.getByText("Observation Interpretation (1)"),
      ).toBeVisible();
    });

    // Delete interpretation
    await test.step("Delete interpretation", async () => {
      await page
        .getByRole("button", { name: "Delete interpretation" })
        .first()
        .click();

      // Verify interpretation is removed
      await expect(
        page.getByText("No interpretations configured"),
      ).toBeVisible();
    });

    // Submit form
    await page.getByRole("button", { name: "Create" }).click();
    await expect(
      page.getByText("observation definition created successfully"),
    ).toBeVisible({ timeout: 10000 });

    await test.step("The detail page shows no interpretation", async () => {
      await openSavedDefinition(page, data.title);
      await expect(page.getByText("Technical Details")).toBeVisible();
      await expect(page.getByText("Observation Interpretation")).toHaveCount(0);
    });
  });

  test("should validate required fields for interpretation", async ({
    page,
  }) => {
    const data = generateObservationData();

    // Fill basic form
    await fillBasicObservationForm(page, data);

    // Try to save interpretation without conditions
    await test.step("Test validation - no conditions", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await addNumericRange(page, 1, false, "Normal", 0, 100);

      const conditionSelector = await addCondition(page, 1);

      // Select metric type
      await conditionSelector
        .getByRole("combobox")
        .filter({ hasText: /^Encounter/ })
        .click();

      await page.getByRole("option", { name: "Encounter Tags" }).click();

      await page.getByRole("button", { name: "Save" }).click();
      // tag selector should show error message
      await expect(page.getByText("Tags are required")).toBeVisible();

      await cancelAndDeleteInterpretation(page);
    });

    // Submit empty values for ranges
    await test.step("Test validation - empty range", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await addGenderCondition(page, 1, "Male");

      await page.getByRole("button", { name: "Save" }).click();

      await expect(page.getByText("Display is required")).toBeVisible();
      await expect(
        page.getByText("Either min or max value is required"),
      ).toBeVisible();

      await cancelAndDeleteInterpretation(page);
    });

    // Add condition but remove range
    await test.step("Test validation - no ranges", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await addGenderCondition(page, 1, "Male");

      const rangeSelector = page.getByTitle("Range 1");

      // Remove the range
      await rangeSelector.getByRole("button").click();

      // Save button should be disabled (because no ranges)
      const saveButton = page.getByRole("button", { name: "Save" });
      await expect(saveButton).toBeDisabled();

      await cancelAndDeleteInterpretation(page);
    });

    // Add range back
    await test.step("Add range to enable save", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await addGenderCondition(page, 1, "Male");
      await addNumericRange(page, 1, false, "Normal", 0, 100);

      // Now save button should be enabled
      const saveButton = page.getByRole("button", { name: "Save" });
      await expect(saveButton).toBeEnabled();

      await saveButton.click();

      // Submit form
      await page.getByRole("button", { name: "Create" }).click();
      await expect(
        page.getByText("observation definition created successfully"),
      ).toBeVisible({ timeout: 10000 });
    });
  });

  test("should handle cancel during interpretation edit", async ({ page }) => {
    const data = generateObservationData();

    // Fill basic form
    await fillBasicObservationForm(page, data);

    // Create initial interpretation
    await test.step("Create initial interpretation", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await addGenderCondition(page, 1, "Male");
      await addNumericRange(page, 1, false, "Normal", 0, 100);
      await page.getByRole("button", { name: "Save" }).click();

      // Explicitly wait for the sheet's exit animation to complete and the
      // dialog to unmount, so the overlay no longer intercepts clicks
      await page.getByRole("dialog").waitFor({ state: "detached" });
    });

    // Edit and cancel
    await test.step("Edit and cancel", async () => {
      await page
        .getByRole("button", { name: "Edit interpretation" })
        .first()
        .click();

      await expect(
        page.getByRole("heading", { name: "Add/Edit Interpretation" }),
      ).toBeVisible();

      // Make changes

      await page
        .locator(
          'input[name="qualified_ranges.0.ranges.0.interpretation.display"]',
        )
        .fill("Changed Value");

      // Cancel
      await page.getByRole("button", { name: "Cancel" }).click();

      // Verify sheet closes
      await expect(
        page.getByRole("heading", { name: "Add/Edit Interpretation" }),
      ).toBeHidden();

      // Verify original values are preserved (should still show "Normal" in summary)
      await expect(
        page.getByText("Observation Interpretation (1)"),
      ).toBeVisible();
    });

    // Submit form
    await page.getByRole("button", { name: "Create" }).click();
    await expect(
      page.getByText("observation definition created successfully"),
    ).toBeVisible({ timeout: 10000 });

    await test.step("The detail page keeps the original range", async () => {
      await openSavedDefinition(page, data.title);
      await expect(page.getByText(/^Normal when value is/)).toBeVisible();
      await expect(page.getByText(/Changed Value/)).toHaveCount(0);
    });
  });

  test("should create observation definition with a component that has no unit", async ({
    page,
  }) => {
    const data = generateObservationData();

    await fillBasicObservationForm(page, data);

    await test.step("Add component without unit", async () => {
      await page
        .getByRole("button", {
          name: "Add your first component",
        })
        .click();

      // Fill component code
      await selectFromValueSet(
        page,
        page.getByRole("combobox", { name: "Code *", exact: true }),
        { search: "Hemoglobin" },
      );

      // Select component data type but intentionally skip the unit
      await page.getByRole("combobox", { name: "Data Type" }).nth(1).click();
      await page.getByRole("option", { name: "Quantity" }).first().click();
    });

    await page.getByRole("button", { name: "Create" }).click();
    await expectToast(page, "observation definition created successfully");
  });

  test("should show validation error when component code is left blank", async ({
    page,
  }) => {
    const data = generateObservationData();

    await fillBasicObservationForm(page, data);

    // Add a component but leave the code empty
    await page
      .getByRole("button", {
        name: "Add your first component",
      })
      .click();

    await page.getByRole("button", { name: "Create" }).click();

    await expect(page.getByText("Required")).toBeVisible();

    await expect(page).toHaveURL(/observation_definitions\/new/);
  });

  test("an encounter-class rule, shared range ends and a fallback rule are saved in order and listed in Technical Details", async ({
    page,
  }) => {
    const data = generateObservationData();
    await fillBasicObservationForm(page, data);
    const sheet = page.getByRole("dialog");

    const fillRange = async (
      rule: number,
      range: number,
      display: string,
      min: string,
      max: string,
    ) => {
      const row = page.getByTitle(`Range ${range + 1}`);
      await row
        .locator(
          `input[name="qualified_ranges.${rule}.ranges.${range}.interpretation.display"]`,
        )
        .fill(display);
      await row.getByPlaceholder("Min", { exact: true }).fill(min);
      await row.getByPlaceholder("Max", { exact: true }).fill(max);
    };

    await test.step("Rule 1: Encounter Class is Inpatient, ranges 1–10 and 10–20", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      const title = sheet.getByPlaceholder("Untitled interpretation rule");
      await expect(title).toHaveValue("");
      await title.fill("Inpatient rule");
      const condition = await addCondition(sheet, 1);
      await condition.getByRole("combobox").nth(0).click();
      await page.getByRole("option", { name: "Encounter Class" }).click();
      await condition.getByRole("combobox").nth(1).click();
      await page.getByRole("option", { name: "Equals to" }).click();
      await condition.getByRole("combobox").nth(2).click();
      await page
        .getByRole("option", { name: "Inpatient", exact: true })
        .click();
      await fillRange(0, 0, "Normal", "1", "10");
      await sheet
        .getByText("RangesAdd")
        .getByRole("button", { name: "Add" })
        .click();
      await fillRange(0, 1, "High", "10", "20");
      await sheet.getByRole("button", { name: "Save", exact: true }).click();
      await expect(sheet).toHaveCount(0);
    });

    await test.step("Rule 2: no condition, with the fallback turned on", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await sheet
        .getByPlaceholder("Untitled interpretation rule")
        .fill("Fallback rule");
      await fillRange(1, 0, "Normal", "1", "50");
      const fallback = sheet
        .getByRole("heading", { name: "Fallback", exact: true })
        .locator("..")
        .getByRole("switch");
      await expect(fallback).not.toBeChecked();
      await fallback.click();
      await expect(fallback).toBeChecked();
      await sheet.getByRole("button", { name: "Save", exact: true }).click();
      await expect(sheet).toHaveCount(0);
      await expect(
        page.getByText("Observation Interpretation (2)"),
      ).toBeVisible();
      await expect(page.getByText("Fallback Enabled")).toHaveCount(1);
    });

    await test.step("Create, then the detail page lists both rules in order", async () => {
      await page.getByRole("button", { name: "Create", exact: true }).click();
      await expectToast(page, "Observation definition created successfully");
      await openSavedDefinition(page, data.title);
      await expect(page.getByText(/^Interpretation #\d/)).toHaveText([
        "Interpretation #1 — Inpatient rule",
        "Interpretation #2 — Fallback rule",
      ]);
      // Each rule's card: the title row's parent.
      const rule = (number: number) =>
        page
          .getByText(new RegExp(`^Interpretation #${number}`))
          .locator("xpath=../..");
      await expect(rule(1).getByText(/^Inpatient/)).toBeVisible();
      await expect(rule(1).getByText(rangeText("Normal", 1, 10))).toBeVisible();
      await expect(rule(1).getByText(rangeText("High", 10, 20))).toBeVisible();
      await expect(rule(1).getByText("Fallback Enabled")).toHaveCount(0);
      await expect(rule(2).getByText("Fallback Enabled")).toBeVisible();
      await expect(rule(2).getByText(rangeText("Normal", 1, 50))).toBeVisible();
    });
  });
});
