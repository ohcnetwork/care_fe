import { expect, test, type Locator, type Page } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { getFacilityId } from "tests/support/facilityId";

test.use({
  storageState: "tests/.auth/user.json",
  viewport: { width: 375, height: 812 },
});

const MEDICINE = "Doxepin 3 mg oral tablet";

interface StoredInstruction {
  sequence?: number;
  dose_and_rate?: { dose_quantity?: { value: string } };
  timing: {
    code?: { code: string };
    repeat: { bounds_duration?: { value: string; unit: string } };
  };
}

async function listInstructions(
  patientId: string,
  encounterId: string,
): Promise<StoredInstruction[][]> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/patient/${patientId}/medication/request/?encounter=${encounterId}&limit=50`,
    { headers: adminApiHeaders() },
  );
  if (!response.ok) {
    throw new Error(`Failed to list orders: ${response.status}`);
  }
  const { results } = (await response.json()) as {
    results: { dosage_instruction: StoredInstruction[] }[];
  };
  return results.map((order) => order.dosage_instruction);
}

/** Goes through a step's dose, frequency and duration panels. */
async function fillStep(
  page: Page,
  dose: string,
  frequency: string,
  duration: string,
) {
  const dosage = page.getByRole("dialog", { name: "Dosage" });
  await dosage.getByRole("combobox", { name: "Dose" }).fill(dose);
  await page
    .getByRole("option", { name: `${dose} tablets`, exact: true })
    .click();
  await dosage.getByRole("button", { name: "Next" }).click();
  // Picking a frequency or a duration moves on by itself.
  await page
    .getByRole("dialog", { name: "Frequency" })
    .getByRole("radio", { name: frequency })
    .click();
  await page
    .getByRole("dialog", { name: "Duration" })
    .getByRole("radio", { name: duration })
    .click();
}

/** The editor's step, opened: a later step is a group named "Then dose N". */
async function openStep(editor: Locator, number: number) {
  const toggle = editor.getByRole("button", { name: `Then dose ${number}` });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  const group = editor.getByRole("group", { name: `Then dose ${number}` });
  await expect(group).toBeVisible();
  return group;
}

test("a taper's steps are added, removed and restored with Undo in order", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const patientId = await createTestPatient("E2E Taper");
  const encounterId = await createTestEncounter(facilityId, patientId);
  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/medication_request`,
  );

  const editor = page.getByRole("dialog", { name: MEDICINE });
  const removedToast = page
    .getByRole("region", { name: /^Notifications/ })
    .getByRole("listitem")
    .filter({ hasText: `Removed dose 2 of ${MEDICINE}` });
  const steps = editor
    .getByRole("list", { name: "Dosage" })
    .getByRole("listitem");

  await test.step("Prescribe the first dose", async () => {
    await page.getByRole("textbox", { name: "Add Medication" }).click();
    const add = page.getByRole("dialog", { name: "Add Medication" });
    await add.getByRole("button", { name: "Catalog" }).click();
    await add
      .getByRole("searchbox", { name: "Search Medication" })
      .fill(MEDICINE);
    await add
      .getByRole("button", { name: new RegExp(`^${MEDICINE}`) })
      .first()
      .click();
    await fillStep(page, "2", "1-0-1 Twice a day", "5 days");
    await expect(editor).toBeVisible();
  });

  await test.step("Taper down in two more steps", async () => {
    await editor
      .getByRole("button", { name: "Add dose (taper or titrate)" })
      .click();
    await fillStep(page, "1", "QD Once a day", "3 days");
    await editor.getByRole("button", { name: "Add dose 3" }).click();
    await fillStep(page, "1", "QOD Alternate days", "7 days");
    await expect(steps).toHaveCount(3);
  });

  await test.step("Remove the second step", async () => {
    const second = await openStep(editor, 2);
    await second.getByRole("button", { name: "Remove dose 2" }).click();
    await expect(steps).toHaveCount(2);
    await expect(removedToast).toBeVisible();
  });

  await test.step("Lengthen the last step, now the second", async () => {
    const last = await openStep(editor, 2);
    await last.getByRole("button", { name: /^Duration 7 days/ }).click();
    await page
      .getByRole("dialog", { name: "Duration" })
      .getByRole("radio", { name: "10 days" })
      .click();
    await expect(
      (await openStep(editor, 2)).getByRole("button", {
        name: /^Duration 10 days/,
      }),
    ).toBeVisible();
  });

  await test.step("Undo puts the step back without losing that edit", async () => {
    await removedToast.getByRole("button", { name: "Undo" }).click();
    await expect(steps).toHaveCount(3);
    const second = await openStep(editor, 2);
    await expect(
      second.getByRole("button", { name: /^Duration 3 days/ }),
    ).toBeVisible();
    const third = await openStep(editor, 3);
    await expect(
      third.getByRole("button", { name: /^Duration 10 days/ }),
    ).toBeVisible();
  });

  await editor.getByRole("button", { name: "Done" }).click();
  await expect(editor).toBeHidden();
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(
    page.getByText("Questionnaire submitted successfully"),
  ).toBeVisible();

  const [instructions] = await listInstructions(patientId, encounterId);
  expect(
    instructions.map((instruction) => ({
      sequence: instruction.sequence,
      dose: Number(instruction.dose_and_rate?.dose_quantity?.value),
      frequency: instruction.timing.code?.code,
      duration: instruction.timing.repeat.bounds_duration,
    })),
  ).toEqual([
    {
      sequence: 1,
      dose: 2,
      frequency: "BID",
      duration: { value: "5", unit: "d" },
    },
    {
      sequence: 2,
      dose: 1,
      frequency: "QD",
      duration: { value: "3", unit: "d" },
    },
    {
      sequence: 3,
      dose: 1,
      frequency: "QOD",
      duration: { value: "10", unit: "d" },
    },
  ]);
});
