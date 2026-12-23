import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  createStudioQuestionnaire,
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  saveStudioChanges,
  studioOutline,
  studioQuestion,
  type StudioQuestion,
} from "tests/helper/questionnaireStudio";
import { questionBlock } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** A sub-question layout preset of the studio's Layout picker. */
interface Layout {
  label: string;
  /** What the studio saves in the group's `styling_metadata.containerClasses`. */
  containerClasses: string;
  /** How the group's two sub-questions sit, as `arrangement` reports it. */
  arrangement: string;
}

const LAYOUTS: Layout[] = [
  {
    label: "Two columns",
    containerClasses: "grid grid-cols-2",
    arrangement: "side by side, 1:1",
  },
  {
    label: "Wide start",
    containerClasses: "grid grid-cols-[2fr_1fr]",
    arrangement: "side by side, 2:1",
  },
  {
    label: "Wide end",
    containerClasses: "grid grid-cols-[1fr_2fr]",
    arrangement: "side by side, 1:2",
  },
  // A nested group with no saved layout shows its sub-questions side by
  // side, so picking this one must stack them.
  {
    label: "Single column",
    containerClasses: "grid grid-cols-1",
    arrangement: "stacked",
  },
];

const LAYOUT_LABELS = /^(Single column|Two columns|Wide start|Wide end)$/;

/**
 * How two sibling blocks sit: stacked at full width, or side by side with
 * their width ratio. Reads the rendered boxes, so it reports the columns
 * the user sees rather than the classes asked for.
 */
async function arrangement(first: Locator, second: Locator): Promise<string> {
  const [a, b] = await Promise.all([first.boundingBox(), second.boundingBox()]);
  if (!a || !b) return "not rendered";
  if (b.y >= a.y + a.height - 1) {
    return Math.abs(a.x - b.x) <= 1 && Math.abs(a.width - b.width) <= 1
      ? "stacked"
      : `stacked, widths ${Math.round(a.width)} and ${Math.round(b.width)}`;
  }
  if (Math.abs(a.y - b.y) > 1 || b.x < a.x + a.width) return "overlapping";
  const ratio = a.width / b.width;
  const named = (
    [
      [1, "1:1"],
      [2, "2:1"],
      [0.5, "1:2"],
    ] as const
  ).find(([value]) => Math.abs(ratio - value) / value < 0.03);
  return `side by side, ${named ? named[1] : `${ratio.toFixed(2)}:1`}`;
}

/**
 * A form with a top-level group (Vitals) and a group nested in another
 * (Examination › Findings), none with a saved layout. Each of the two
 * layout groups holds two string questions.
 */
function layoutQuestions(stamp: string) {
  const pulse = studioQuestion(`Pulse ${stamp}`);
  const rhythm = studioQuestion(`Rhythm ${stamp}`);
  const vitals = studioQuestion(`Vitals ${stamp}`, "group", {
    questions: [pulse, rhythm],
  });
  const heart = studioQuestion(`Heart sounds ${stamp}`);
  const breath = studioQuestion(`Breath sounds ${stamp}`);
  const findings = studioQuestion(`Findings ${stamp}`, "group", {
    questions: [heart, breath],
  });
  const examination = studioQuestion(`Examination ${stamp}`, "group", {
    questions: [findings],
  });
  return {
    questions: [vitals, examination],
    examination,
    /** Each layout group with its two sub-questions and their answers. */
    groups: [
      { group: vitals, children: [pulse, rhythm], answers: ["72", "Regular"] },
      {
        group: findings,
        children: [heart, breath],
        answers: ["S1 S2 heard", "Clear"],
      },
    ],
  };
}

type LayoutGroup = ReturnType<typeof layoutQuestions>["groups"][number];

/** The selected group's Layout picker in the studio inspector. */
function layoutPicker(page: Page): Locator {
  return page.getByRole("combobox").filter({ hasText: LAYOUT_LABELS });
}

/**
 * Selects `group` in the studio outline and picks `layout` for it. A group
 * with no saved layout shows Single column in the picker.
 */
async function pickLayout(
  page: Page,
  group: StudioQuestion,
  layout: Layout,
): Promise<void> {
  await studioOutline(page)
    .getByRole("button", { name: group.text, exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Question Title" }),
  ).toHaveValue(group.text);
  await expect(layoutPicker(page)).toHaveText("Single column");
  await layoutPicker(page).click();
  await page.getByRole("option", { name: layout.label, exact: true }).click();
  await expect(layoutPicker(page)).toHaveText(layout.label);
}

/** Checks each group's two sub-questions sit as `layout` lays them out. */
async function expectArrangement(
  page: Page,
  groups: LayoutGroup[],
  layout: Layout,
): Promise<void> {
  for (const { group, children } of groups) {
    const [first, second] = children.map((child) =>
      questionBlock(page, child.text),
    );
    await expect(first).toBeVisible();
    await expect
      .poll(() => arrangement(first, second), {
        message: `${group.text} sub-questions`,
      })
      .toBe(layout.arrangement);
  }
}

/** A group's section in a submitted response, found by its heading. */
function responseGroup(scope: Locator, title: string): Locator {
  return scope.getByRole("heading", { name: title, exact: true }).locator("..");
}

/** Checks the response row of `label` in `group` shows `value`. */
async function expectResponseRow(
  group: Locator,
  label: string,
  value: string,
): Promise<void> {
  const row = group
    .locator("tr, dl > div")
    .filter({ has: group.page().getByText(label, { exact: true }) });
  await expect(row.locator("td, dd").last()).toHaveText(value);
}

/**
 * A group's Layout preset decides how its sub-questions sit side by side.
 * Each preset is picked in the studio for a top-level group and for a group
 * nested in another, then checked where the form renders: the studio
 * canvas, Preview, and the encounter form. The submitted response lists
 * the answers under their groups; it doesn't use the preset.
 */
test.describe("Questionnaire v2 group layout presets", () => {
  for (const layout of LAYOUTS) {
    test(`${layout.label} lays out top-level and nested groups in the studio, Preview and the encounter form`, async ({
      page,
    }) => {
      test.slow();
      const stamp = faker.string.alphanumeric(6);
      const form = layoutQuestions(stamp);
      const questionnaire = await createStudioQuestionnaire({
        title: `QV2 Group Layout ${stamp}`,
        slug: `qv2-group-layout-${stamp.toLowerCase()}`,
        status: "active",
        questions: form.questions,
      });
      const facilityId = getFacilityId();
      const { patientId, encounterId } =
        await createQuestionnaireEncounter(facilityId);

      await test.step(`Studio: pick ${layout.label} for both groups and save`, async () => {
        await openQuestionnaireStudio(page, questionnaire.id);
        for (const { group } of form.groups) {
          await pickLayout(page, group, layout);
        }
        await expectArrangement(page, form.groups, layout);
        await saveStudioChanges(page);

        const saved = await fetchStudioQuestionnaire(questionnaire.id);
        const [vitals, examination] = saved.questions;
        expect(vitals.styling_metadata?.containerClasses).toBe(
          layout.containerClasses,
        );
        expect(
          examination.questions?.[0].styling_metadata?.containerClasses,
        ).toBe(layout.containerClasses);
        expect(examination.styling_metadata?.containerClasses).toBeUndefined();
      });

      await test.step("Preview: both groups keep the layout", async () => {
        const preview = page.getByRole("button", {
          name: "Preview",
          exact: true,
        });
        await preview.click();
        await expect(preview).toHaveAttribute("aria-pressed", "true");
        await expectArrangement(page, form.groups, layout);
      });

      await test.step("Encounter form: both groups keep the layout, and the answers submit", async () => {
        await page.goto(
          `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/${questionnaire.id}`,
        );
        await expectArrangement(page, form.groups, layout);
        for (const { children, answers } of form.groups) {
          for (const [index, child] of children.entries()) {
            await questionBlock(page, child.text)
              .getByRole("textbox")
              .fill(answers[index]);
          }
        }
        await page
          .getByRole("button", { name: "Save Changes", exact: true })
          .click();
        await expectToast(page, "Questionnaire submitted successfully");
        await page.waitForURL(/\/updates$/);
      });

      await test.step("Submitted response: each answer is under its group", async () => {
        const responses = page.getByRole("region", {
          name: "Questionnaire Responses",
        });
        const [vitals, findings] = form.groups;
        const sections = [
          responseGroup(responses, vitals.group.text),
          responseGroup(
            responseGroup(responses, form.examination.text),
            findings.group.text,
          ),
        ];
        for (const [index, { children, answers }] of form.groups.entries()) {
          for (const [row, child] of children.entries()) {
            await expectResponseRow(sections[index], child.text, answers[row]);
          }
        }
      });
    });
  }
});
