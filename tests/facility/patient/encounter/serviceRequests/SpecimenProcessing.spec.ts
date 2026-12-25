import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test } from "tests/test";

import {
  collectSpecimenViaApi,
  getServiceRequest,
  LAB_TESTS,
  openServiceRequest,
  orderLabTest,
  specimensSection,
} from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

const STEP = "Centrifugation of blood specimen";

test("records and edits processing steps until a report is started", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const { encounterId } = await createQuestionnaireEncounter(facilityId);
  const order = await orderLabTest(
    facilityId,
    encounterId,
    LAB_TESTS.lipidPanel,
  );
  const specimen = await collectSpecimenViaApi(order);
  const specimens = specimensSection(page);
  const steps = specimens.getByRole("list", { name: "Processing" });
  const addDialog = page.getByRole("dialog", { name: "Add Processing Step" });
  const editDialog = page.getByRole("dialog", { name: "Edit Processing Step" });
  const description = (dialog: typeof addDialog) =>
    dialog.getByRole("textbox", {
      name: "Enter the specimen processing step details here",
    });
  const processingUpdated = `Processing updated for ${specimen.accession_identifier}`;

  await test.step("Add on the collected row opens the step picker", async () => {
    await openServiceRequest(page, order);
    await expect(specimens.getByText("1 of 1 collected")).toBeVisible();
    await specimens.getByRole("button", { name: "Process Specimen" }).click();
    await expect(
      page.getByRole("listbox", { name: "Suggestions" }),
    ).toBeVisible();
    await page.getByRole("option", { name: STEP, exact: true }).click();
  });

  await test.step("The step's dialog starts with its name; Add records it", async () => {
    await expect(addDialog).toBeVisible();
    await expect(addDialog).toContainText(
      new RegExp(`Processing Method\\s*${STEP}`),
    );
    await expect(description(addDialog)).toHaveValue(STEP);
    await description(addDialog).fill(`${STEP} at 3000 rpm`);
    await addDialog.getByRole("button", { name: /^Add/ }).click();
    await expect(addDialog).toBeHidden();
    await expectAndDismissToast(page, processingUpdated);
    await expect(steps.getByRole("listitem")).toHaveCount(1);
    await expect(steps.getByRole("listitem")).toContainText(
      `${STEP} · at 3000 rpm`,
    );
    await expect(steps.getByRole("listitem")).toContainText("Admin User");
    await expect(
      specimens.getByRole("button", { name: "1 step", exact: true }),
    ).toBeVisible();
  });

  await test.step("Edit changes the step's description", async () => {
    await steps.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(editDialog).toBeVisible();
    await expect(description(editDialog)).toHaveValue(`${STEP} at 3000 rpm`);
    await description(editDialog).fill(`${STEP} at 2500 rpm`);
    await editDialog.getByRole("button", { name: /^Update/ }).click();
    await expect(editDialog).toBeHidden();
    await expectAndDismissToast(page, processingUpdated);
    await expect(steps.getByRole("listitem")).toContainText(
      `${STEP} · at 2500 rpm`,
    );
  });

  await test.step("The step is saved on the specimen", async () => {
    await page.reload();
    await expect(
      specimens.getByRole("button", { name: "1 step", exact: true }),
    ).toBeVisible();
    const { specimens: saved } = await getServiceRequest(facilityId, order.id);
    expect(saved[0].processing.map((step) => step.description)).toEqual([
      `${STEP} at 2500 rpm`,
    ]);
  });

  await test.step("Once a report is started, steps can be edited but not added", async () => {
    const created = expectToast(page, "Diagnostic report created successfully");
    await page
      .getByRole("button", { name: "Create Report", exact: true })
      .click();
    await created;
    await page.reload();
    // Every tube is in and results have started, so the section folds away.
    await specimens
      .getByRole("button", { name: "Expand", exact: true })
      .click();
    await expect(
      specimens.getByRole("button", { name: "1 step", exact: true }),
    ).toBeVisible();
    await expect(
      specimens.getByRole("button", { name: "Process Specimen" }),
    ).toHaveCount(0);
    await specimens
      .getByRole("button", { name: "Actions", exact: true })
      .click();
    await expect(
      page.getByRole("menuitem", { name: "Process Specimen", exact: true }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();

    await specimens
      .getByRole("button", { name: "1 step", exact: true })
      .click();
    await expect(steps.getByRole("listitem")).toHaveCount(1);
    await expect(
      specimens
        .getByRole("combobox")
        .filter({ hasText: "Select processing step" }),
    ).toHaveCount(0);
    await steps.getByRole("button", { name: "Edit", exact: true }).click();
    await description(editDialog).fill(`${STEP} at 2000 rpm`);
    await editDialog.getByRole("button", { name: /^Update/ }).click();
    await expectToast(page, processingUpdated);
    await expect(steps.getByRole("listitem")).toContainText(
      `${STEP} · at 2000 rpm`,
    );
    const { specimens: saved } = await getServiceRequest(facilityId, order.id);
    expect(saved[0].processing.map((step) => step.description)).toEqual([
      `${STEP} at 2000 rpm`,
    ]);
  });
});

test("a failed processing update shows the server's reason once", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const { encounterId } = await createQuestionnaireEncounter(facilityId);
  const order = await orderLabTest(
    facilityId,
    encounterId,
    LAB_TESTS.lipidPanel,
  );
  const { id } = await collectSpecimenViaApi(order);
  const specimens = specimensSection(page);
  const reason = "This specimen cannot be processed";
  await page.route(
    `**/api/v1/facility/${facilityId}/specimen/${id}/`,
    (route) =>
      route.fulfill({
        status: 400,
        json: { errors: [{ type: "validation_error", msg: reason }] },
      }),
  );

  await openServiceRequest(page, order);
  await specimens.getByRole("button", { name: "Process Specimen" }).click();
  await page.getByRole("option", { name: STEP, exact: true }).click();
  await page
    .getByRole("dialog", { name: "Add Processing Step" })
    .getByRole("button", { name: /^Add/ })
    .click();

  await expectToast(page, reason);
  await expect(page.locator("li[data-sonner-toast]")).toHaveCount(1);
});
