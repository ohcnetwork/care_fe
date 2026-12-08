import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { archiveTagConfig } from "tests/helper/patientSeed";
import {
  createQuestionnaireEncounter,
  selectBooleanOption,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import {
  createStudioQuestionnaire,
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  openStudioActions,
  pickActionInstruction,
  saveStudioChanges,
  studioActionCard,
  studioQuestion,
} from "tests/helper/questionnaireStudio";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** Reads a record through the API. */
async function read<T>(path: string): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    headers: adminApiHeaders(),
  });
  if (!response.ok) {
    throw new Error(`GET ${path}: ${response.status}`);
  }
  return (await response.json()) as T;
}

/** Creates an active instance tag for `resource` and returns its id. */
async function createTag(
  resource: "encounter" | "patient",
  display: string,
): Promise<string> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/tag_config/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      display,
      description: "Questionnaire studio action fixture",
      category: "admin",
      status: "active",
      resource,
      organization: null,
      facility_organization: null,
      priority: 100,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to create tag: ${response.status} — ${await response.text()}`,
    );
  }
  return ((await response.json()) as { id: string }).id;
}

/** What the actions change: the encounter's priority and tags, the patient's tags. */
async function readTargets(encounterId: string, patientId: string) {
  const encounter = await read<{ priority: string; tags: { id: string }[] }>(
    `/api/v1/encounter/${encounterId}/`,
  );
  const patient = await read<{ instance_tags: { id: string }[] }>(
    `/api/v1/patient/${patientId}/`,
  );
  return {
    priority: encounter.priority,
    encounterTags: encounter.tags.map(({ id }) => id),
    patientTags: patient.instance_tags.map(({ id }) => id),
  };
}

/** Picks `option` in the `index`-th select named `name` inside action 1. */
async function chooseInAction(
  page: Page,
  name: string,
  index: number,
  option: string,
) {
  await studioActionCard(page, 1)
    .getByRole("combobox", { name, exact: true })
    .nth(index)
    .click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** Adds a step to action 1 and picks what it does. */
async function addStep(page: Page, name: string) {
  const card = studioActionCard(page, 1);
  const pickers = card.getByRole("combobox", { name: "Instruction" });
  const count = await pickers.count();
  await card.getByRole("button", { name: "Add instruction" }).click();
  await pickActionInstruction(pickers.nth(count), name);
}

/**
 * Actions that change records, authored in the studio and run by a real
 * submission. A fresh patient and encounter keep the changes from leaking
 * into other specs.
 */
test.describe("Questionnaire v2 studio actions on submission (admin)", () => {
  test("priority and tag steps change the encounter and patient only when the condition holds", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const encounterTag = `QV2 Encounter tag ${stamp}`;
    const patientTag = `QV2 Patient tag ${stamp}`;
    const [encounterTagId, patientTagId] = await Promise.all([
      createTag("encounter", encounterTag),
      createTag("patient", patientTag),
    ]);
    try {
      const facilityId = getFacilityId();
      const { patientId, encounterId } =
        await createQuestionnaireEncounter(facilityId);
      const questionnaire = await createStudioQuestionnaire({
        title: `QV2 Studio Action Runs ${stamp}`,
        slug: `qv2-studio-action-runs-${stamp.toLowerCase()}`,
        status: "active",
        questions: [
          studioQuestion("Fever", "boolean", {
            link_id: "fever",
            required: true,
          }),
        ],
      });
      const fillUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/${questionnaire.id}`;

      await test.step("Author: when Fever is Yes, set the priority and tag both", async () => {
        await openQuestionnaireStudio(page, questionnaire.id);
        await openStudioActions(page);
        await page.getByRole("button", { name: "Add action" }).click();
        await studioActionCard(page, 1)
          .getByRole("button", { name: "Add a condition" })
          .click();
        await addStep(page, "Set encounter priority");
        await chooseInAction(page, "Priority", 0, "Urgent");
        await addStep(page, "Tag the encounter");
        await chooseInAction(page, "Tag", 0, encounterTag);
        await addStep(page, "Tag the patient");
        await chooseInAction(page, "Tag", 1, patientTag);
        await saveStudioChanges(page);
        const [action] = (await fetchStudioQuestionnaire(questionnaire.id))
          .actions;
        expect(action.condition).toBe("q_fever == True");
        expect(action.instructions).toMatchObject([
          { slug: "set_encounter_priority", params: { priority: "urgent" } },
          { slug: "tag_encounter", params: { tag: encounterTagId } },
          { slug: "tag_patient", params: { tag: patientTagId } },
        ]);
      });

      const before = await readTargets(encounterId, patientId);

      await test.step("Fever No: nothing changes", async () => {
        expect(before.priority).not.toBe("urgent");
        await page.goto(fillUrl);
        await selectBooleanOption(page, "Fever", "No");
        await submitAndExpectSuccess(page);
        expect(await readTargets(encounterId, patientId)).toEqual(before);
      });

      await test.step("Fever Yes: the encounter is urgent and both are tagged", async () => {
        await page.goto(fillUrl);
        await selectBooleanOption(page, "Fever", "Yes");
        await submitAndExpectSuccess(page);
        await expect
          .poll(() => readTargets(encounterId, patientId))
          .toEqual({
            priority: "urgent",
            encounterTags: expect.arrayContaining([encounterTagId]),
            patientTags: expect.arrayContaining([patientTagId]),
          });
      });
    } finally {
      // Active instance tags join every facility's tag pickers.
      await archiveTagConfig({ id: encounterTagId, display: encounterTag });
      await archiveTagConfig({ id: patientTagId, display: patientTag });
    }
  });
});
