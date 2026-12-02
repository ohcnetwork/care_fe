import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  createStudioQuestionnaire,
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  saveStudioChanges,
  studioQuestion,
  type StudioQuestion,
} from "tests/helper/questionnaireStudio";
import { pickValuesetFromAutocomplete } from "tests/helper/questionnaireV2";
import { mockRegisteredGroupPlugin } from "tests/helper/testPlugin";
import { selectFromValueSet } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

/** The inspector fields that only some answer types show. */
type TypeField =
  "templates" | "unit" | "answerOptions" | "unitOptions" | "subQuestions";

const TYPE_FIELDS: Record<TypeField, (inspector: Locator) => Locator> = {
  templates: (inspector) =>
    inspector.getByRole("button", { name: "Add template", exact: true }),
  unit: (inspector) =>
    inspector.getByRole("combobox", { name: "Unit", exact: true }),
  answerOptions: (inspector) =>
    inspector.getByRole("radio", { name: "Custom Options", exact: true }),
  unitOptions: (inspector) =>
    inspector.getByRole("combobox", { name: "Default Unit", exact: true }),
  subQuestions: (inspector) =>
    inspector.getByRole("button", { name: "Add Sub-Question", exact: true }),
};

interface TypeStep {
  /** The picker rows to click: the type, then Group's or Structured's sub-type. */
  pick: [string] | [string, string];
  /** The picked type as the picker names it. */
  picker: string;
  /** The type badge in the inspector header. */
  badge: string;
  /** The type-specific fields shown; every other one must be gone. */
  fields: TypeField[];
  repeatable: "checked" | "unchecked" | "hidden";
  /** Ticks Repeatable again after the step, so the next type can clear it. */
  tickRepeatable?: boolean;
}

/**
 * Walks one question through every answer type, starting from String with
 * Repeatable ticked. Repeatable is re-ticked before Display and Structured,
 * so each type that never offers it is seen clearing it.
 */
const TYPE_WALK: TypeStep[] = [
  {
    pick: ["text"],
    picker: "Text",
    badge: "Text",
    fields: ["templates"],
    repeatable: "checked",
  },
  {
    pick: ["url"],
    picker: "URL",
    badge: "URL",
    fields: [],
    repeatable: "checked",
  },
  {
    pick: ["integer"],
    picker: "Integer",
    badge: "Integer",
    fields: ["unit"],
    repeatable: "checked",
  },
  {
    pick: ["decimal"],
    picker: "Decimal",
    badge: "Decimal",
    fields: ["unit"],
    repeatable: "checked",
  },
  {
    pick: ["boolean"],
    picker: "Boolean",
    badge: "Boolean",
    fields: [],
    repeatable: "hidden",
  },
  {
    pick: ["date"],
    picker: "Date",
    badge: "Date",
    fields: [],
    repeatable: "unchecked",
  },
  {
    pick: ["dateTime"],
    picker: "Date Time",
    badge: "Date Time",
    fields: [],
    repeatable: "unchecked",
  },
  {
    pick: ["time"],
    picker: "Time",
    badge: "Time",
    fields: [],
    repeatable: "unchecked",
  },
  {
    pick: ["choice"],
    picker: "Choice",
    badge: "Choice",
    fields: ["answerOptions", "unit"],
    repeatable: "unchecked",
  },
  {
    pick: ["quantity"],
    picker: "Quantity",
    badge: "Quantity",
    fields: ["unitOptions"],
    repeatable: "unchecked",
    tickRepeatable: true,
  },
  {
    pick: ["display"],
    picker: "Display",
    badge: "Display",
    fields: [],
    repeatable: "hidden",
  },
  {
    pick: ["group", "simple-group"],
    picker: "Simple Group",
    badge: "Group",
    fields: ["subQuestions"],
    repeatable: "unchecked",
    tickRepeatable: true,
  },
  {
    pick: ["structured", "symptom"],
    picker: "Symptoms",
    badge: "Symptoms",
    fields: [],
    repeatable: "hidden",
  },
  {
    pick: ["string"],
    picker: "String",
    badge: "String",
    fields: ["templates"],
    repeatable: "unchecked",
  },
];

/** The question inspector: the card holding the Question, Logic and Coding tabs. */
function inspector(page: Page): Locator {
  return page.locator('[data-slot="card"]').filter({
    has: page.getByRole("tab", { name: "Coding", exact: true }),
  });
}

/** The type badge beside the question's title in the inspector header. */
function inspectorTypeBadge(page: Page): Locator {
  // The header renders before the tabs, so its badge is the card's first.
  return inspector(page).locator('[data-slot="badge"]').first();
}

function typePicker(page: Page): Locator {
  return page.getByRole("combobox", { name: "Question Type", exact: true });
}

function behaviourToggle(
  page: Page,
  name: "Required" | "Repeatable" | "Read only",
): Locator {
  return inspector(page).getByRole("checkbox", { name, exact: true });
}

/** Picks a type (and sub-type) for the selected question by its picker rows. */
async function pickAnswerType(
  page: Page,
  pick: TypeStep["pick"],
  picker: string,
): Promise<void> {
  await typePicker(page).click();
  for (const value of pick) {
    await page
      .locator(`[data-slot="command-item"][data-value="${value}"]`)
      .click();
  }
  await expect(typePicker(page)).toContainText(picker);
}

/** Asserts which type-specific fields the inspector shows, and no others. */
async function expectTypeFields(page: Page, shown: TypeField[]): Promise<void> {
  for (const [field, locate] of Object.entries(TYPE_FIELDS)) {
    const locator = locate(inspector(page));
    if (shown.includes(field as TypeField)) {
      await expect(locator, `${field} is shown`).toBeVisible();
    } else {
      await expect(locator, `${field} is hidden`).toHaveCount(0);
    }
  }
}

async function expectRepeatable(
  page: Page,
  state: TypeStep["repeatable"],
): Promise<void> {
  const repeatable = behaviourToggle(page, "Repeatable");
  if (state === "hidden") {
    await expect(repeatable).toHaveCount(0);
  } else {
    await expect(repeatable).toHaveAttribute(
      "aria-checked",
      state === "checked" ? "true" : "false",
    );
  }
}

/** Opens a new draft whose only question is a string titled `title`. */
async function openStringQuestionInStudio(page: Page, title: string) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const questionnaire = await createStudioQuestionnaire({
    title: `QV2 Type Switch ${stamp}`,
    slug: `qv2-type-switch-${stamp}`,
    questions: [studioQuestion(title)],
  });
  await openQuestionnaireStudio(page, questionnaire.id);
  await expect(
    page.getByRole("textbox", { name: "Question Title" }),
  ).toHaveValue(title);
  return questionnaire;
}

/**
 * What the studio inspector shows under the Answer type picker for each
 * type, and what a type change keeps or clears
 * (`/admin/questionnaires/{id}/edit`).
 */
test.describe("Questionnaire v2 studio answer type switching (admin)", () => {
  test("every answer type shows only its own fields, and a type change keeps the title, helper text and flags", async ({
    page,
  }) => {
    test.slow();
    const title = `Pain notes ${faker.string.alphanumeric(6)}`;
    const helper = `Ask about the last 24 hours ${faker.string.alphanumeric(4)}`;
    const questionnaire = await openStringQuestionInStudio(page, title);
    const titleBox = page.getByRole("textbox", { name: "Question Title" });
    const helperBox = page.getByRole("textbox", { name: /^Helper text/ });

    await test.step("String: add helper text and tick Required, Repeatable and Read only", async () => {
      await helperBox.fill(helper);
      for (const name of ["Required", "Repeatable", "Read only"] as const) {
        await behaviourToggle(page, name).check();
        await expect(behaviourToggle(page, name)).toBeChecked();
      }
      await expect(inspectorTypeBadge(page)).toHaveText("String");
      await expectTypeFields(page, ["templates"]);
    });

    for (const step of TYPE_WALK) {
      await test.step(`${step.picker}: badge, fields and kept settings`, async () => {
        await pickAnswerType(page, step.pick, step.picker);
        await expect(inspectorTypeBadge(page)).toHaveText(step.badge);
        await expectTypeFields(page, step.fields);
        await expect(titleBox).toHaveValue(title);
        await expect(helperBox).toHaveValue(helper);
        // Display still offers Required, though it takes no answer; only
        // that the flag survives Display is pinned (at the next step).
        if (step.pick[0] !== "display") {
          await expect(behaviourToggle(page, "Required")).toBeChecked();
        }
        await expect(behaviourToggle(page, "Read only")).toBeChecked();
        await expectRepeatable(page, step.repeatable);
        if (step.tickRepeatable) {
          await behaviourToggle(page, "Repeatable").check();
          await expect(behaviourToggle(page, "Repeatable")).toBeChecked();
        }
      });
    }

    await test.step("Save stores the final type with the kept settings and nothing left from the others", async () => {
      await saveStudioChanges(page);
      const { questions } = await fetchStudioQuestionnaire(questionnaire.id);
      expect(questions).toHaveLength(1);
      const saved = questions[0] as StudioQuestion & {
        read_only?: boolean;
        structured_type?: string;
        answer_value_set?: unknown;
        unit?: unknown;
      };
      expect(saved).toMatchObject({
        text: title,
        description: helper,
        type: "string",
        required: true,
        read_only: true,
      });
      expect(saved.repeats ?? false).toBe(false);
      expect(saved.structured_type ?? null).toBeNull();
      expect(saved.answer_option ?? []).toEqual([]);
      expect(saved.answer_value_set ?? null).toBeNull();
      expect(saved.unit ?? null).toBeNull();
    });
  });

  test("a field the new type hides comes back empty, while types that share it keep it", async ({
    page,
  }) => {
    test.slow();
    await openStringQuestionInStudio(
      page,
      `Dose check ${faker.string.alphanumeric(6)}`,
    );
    const options = inspector(page).getByPlaceholder("Option Value");
    const unit = TYPE_FIELDS.unit(inspector(page));
    const defaultUnit = TYPE_FIELDS.unitOptions(inspector(page));
    const valueSetPicker = inspector(page)
      .getByRole("combobox")
      .filter({ hasText: "Select a value set" });

    await test.step("Choice options are gone after Choice → String → Choice", async () => {
      await pickAnswerType(page, ["choice"], "Choice");
      for (const [index, value] of ["Mild", "Severe"].entries()) {
        await inspector(page)
          .getByRole("button", { name: "Add Option", exact: true })
          .click();
        await options.nth(index).fill(value);
      }
      await expect(options).toHaveCount(2);
      await pickAnswerType(page, ["string"], "String");
      await pickAnswerType(page, ["choice"], "Choice");
      await expect(options).toHaveCount(0);
      await expect(
        inspector(page).getByRole("radio", {
          name: "Custom Options",
          exact: true,
        }),
      ).toBeChecked();
    });

    await test.step("A unit carries across Integer, Decimal, Choice and Quantity", async () => {
      await pickAnswerType(page, ["integer"], "Integer");
      await selectFromValueSet(page, unit, { search: "milligram" });
      await expect(unit).toContainText("milligram");
      await pickAnswerType(page, ["decimal"], "Decimal");
      await expect(unit).toContainText("milligram");
      await pickAnswerType(page, ["choice"], "Choice");
      await expect(unit).toContainText("milligram");
      // Quantity shows the kept unit as its default.
      await pickAnswerType(page, ["quantity"], "Quantity");
      await expect(defaultUnit).toContainText("milligram");
    });

    await test.step("The unit is gone once a type without one has taken over", async () => {
      await pickAnswerType(page, ["string"], "String");
      await expect(unit).toHaveCount(0);
      await pickAnswerType(page, ["integer"], "Integer");
      await expect(unit).toBeVisible();
      await expect(unit).not.toContainText("milligram");
    });

    await test.step("A Choice value set does not carry over to Quantity", async () => {
      await pickAnswerType(page, ["choice"], "Choice");
      await inspector(page)
        .getByRole("radio", { name: "Value Set", exact: true })
        .click();
      await pickValuesetFromAutocomplete(page, {
        search: "UCUM",
        optionName: "UCUM Units",
      });
      await pickAnswerType(page, ["quantity"], "Quantity");
      await expect(valueSetPicker).toBeVisible();
      await expect(
        inspector(page).getByRole("combobox").filter({ hasText: "UCUM Units" }),
      ).toHaveCount(0);
    });

    await test.step("Quantity's value set and default unit are gone after Quantity → String → Quantity", async () => {
      await pickValuesetFromAutocomplete(page, {
        search: "UCUM",
        optionName: "UCUM Units",
      });
      await selectFromValueSet(page, defaultUnit, { search: "milligram" });
      await expect(defaultUnit).toContainText("milligram");
      await pickAnswerType(page, ["string"], "String");
      await pickAnswerType(page, ["quantity"], "Quantity");
      await expect(valueSetPicker).toBeVisible();
      await expect(defaultUnit).not.toContainText("milligram");
    });

    await test.step("Templates carry from String to Text", async () => {
      await pickAnswerType(page, ["string"], "String");
      await TYPE_FIELDS.templates(inspector(page)).click();
      const templateName = inspector(page).getByRole("textbox", {
        name: "Template name",
      });
      await templateName.fill("Pain scale");
      await pickAnswerType(page, ["text"], "Text");
      await expect(templateName).toHaveValue("Pain scale");
    });
  });

  test("a registered group hides Repeatable and Sub-Questions, and keeps the title, helper text and flags", async ({
    page,
  }) => {
    await mockRegisteredGroupPlugin(page);
    const title = `Slot findings ${faker.string.alphanumeric(6)}`;
    const helper = `One row per slot ${faker.string.alphanumeric(4)}`;
    await openStringQuestionInStudio(page, title);

    await test.step("Fill helper text and tick Required and Read only", async () => {
      await page.getByRole("textbox", { name: /^Helper text/ }).fill(helper);
      await behaviourToggle(page, "Required").check();
      await behaviourToggle(page, "Read only").check();
    });

    await test.step("Switch to the Slot chart group", async () => {
      await typePicker(page).click();
      await page
        .locator('[data-slot="command-item"][data-value="group"]')
        .click();
      await page
        .getByRole("option", { name: "Slot chart", exact: true })
        .click();
      await expect(typePicker(page)).toContainText("Slot chart");
    });

    await test.step("The group's own settings replace the type fields; a repeating group keeps Required", async () => {
      await expect(inspectorTypeBadge(page)).toHaveText("Slot chart");
      await expect(
        inspector(page).getByRole("checkbox", {
          name: "Require at least one slot",
          exact: true,
        }),
      ).toBeVisible();
      await expectTypeFields(page, []);
      await expectRepeatable(page, "hidden");
      await expect(behaviourToggle(page, "Required")).toBeChecked();
      await expect(behaviourToggle(page, "Read only")).toBeChecked();
      await expect(
        page.getByRole("textbox", { name: "Question Title" }),
      ).toHaveValue(title);
      await expect(
        page.getByRole("textbox", { name: /^Helper text/ }),
      ).toHaveValue(helper);
    });
  });
});
