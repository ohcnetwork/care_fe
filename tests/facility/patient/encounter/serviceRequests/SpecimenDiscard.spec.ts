import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test } from "tests/test";

import {
  collectOnPage,
  collectSpecimenViaApi,
  completeServiceRequestViaApi,
  getServiceRequest,
  LAB_TESTS,
  newSpecimenId,
  openServiceRequest,
  orderLabTest,
  specimensSection,
} from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

const SPECIMEN = "Lipid Panel Blood Specimen";

test("discards a collected specimen, lists it in history and collects a replacement", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const { encounterId } = await createQuestionnaireEncounter(facilityId);
  const order = await orderLabTest(
    facilityId,
    encounterId,
    LAB_TESTS.lipidPanel,
  );
  const specimens = specimensSection(page);
  const history = page.getByRole("dialog", { name: "Specimen History" });
  const confirm = page.getByRole("alertdialog", { name: "Are you sure?" });
  const firstId = newSpecimenId();
  const replacementId = newSpecimenId();

  const openHistory = async () => {
    await specimens
      .getByRole("button", { name: "View Specimen History", exact: true })
      .click();
    await page
      .getByRole("menuitem", { name: "View Specimen History", exact: true })
      .click();
    await expect(history).toBeVisible();
  };

  await test.step("Collect the tube; history is still empty", async () => {
    await openServiceRequest(page, order);
    await collectOnPage(page, { specimenId: firstId, quantity: "3" });
    await expect(specimens.getByText("1 of 1 collected")).toBeVisible();
    await openHistory();
    await expect(
      history.getByText("No specimen history available", { exact: true }),
    ).toBeVisible();
    await expect(
      history.getByText(
        "No specimens have been recorded for this service request yet.",
      ),
    ).toBeVisible();
    await history.getByRole("button", { name: "Close", exact: true }).click();
    await expect(history).toBeHidden();
  });

  await test.step("Discard asks for a reason first", async () => {
    await specimens
      .getByRole("button", { name: "Actions", exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Discard", exact: true }).click();
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(
      "Please select the reason for discarding this specimen:",
    );
    for (const reason of [
      "Unavailable",
      "Unsatisfactory",
      "Entered in Error",
    ]) {
      await expect(confirm.getByRole("radio", { name: reason })).toBeVisible();
    }
    const discard = confirm.getByRole("button", {
      name: "Discard",
      exact: true,
    });
    await expect(discard).toBeDisabled();
    await confirm.getByRole("radio", { name: "Entered in Error" }).check();
    await expect(discard).toBeEnabled();
    const discarded = expectToast(
      page,
      `Specimen ${firstId} marked as discarded.`,
    );
    await discard.click();
    await discarded;
    await expect(confirm).toBeHidden();
  });

  await test.step("The tube goes back to To collect", async () => {
    await expect(specimens.getByText("0 of 1 collected")).toBeVisible();
    await expect(
      specimens.getByRole("heading", { name: "To collect", exact: true }),
    ).toBeVisible();
    await expect(
      specimens.getByRole("heading", { name: "Collected", exact: true }),
    ).toHaveCount(0);
    await page.reload();
    await expect(specimens.getByText("0 of 1 collected")).toBeVisible();
    const { specimens: saved } = await getServiceRequest(facilityId, order.id);
    expect(
      saved.map(({ status, accession_identifier }) => ({
        status,
        accession_identifier,
      })),
    ).toEqual([{ status: "entered_in_error", accession_identifier: firstId }]);
  });

  await test.step("History lists the discarded specimen with its reason", async () => {
    await openHistory();
    const card = history
      .locator('[data-slot="card"]')
      .filter({ hasText: SPECIMEN });
    await expect(card).toHaveCount(1);
    await expect(
      card.getByText("Entered in Error", { exact: true }),
    ).toBeVisible();
    await expect(
      card.getByText("3.00 milliliter", { exact: true }),
    ).toBeVisible();
    await history.getByRole("button", { name: "Close", exact: true }).click();
    await expect(history).toBeHidden();
  });

  await test.step("A replacement tube can be collected", async () => {
    await collectOnPage(page, { specimenId: replacementId });
    await expect(specimens.getByText("1 of 1 collected")).toBeVisible();
    const { specimens: saved } = await getServiceRequest(facilityId, order.id);
    expect(
      saved
        .map(({ status, accession_identifier }) => ({
          status,
          accession_identifier,
        }))
        .sort((a, b) => a.status.localeCompare(b.status)),
    ).toEqual([
      { status: "available", accession_identifier: replacementId },
      { status: "entered_in_error", accession_identifier: firstId },
    ]);
  });

  await test.step("A completed request offers no Discard", async () => {
    await completeServiceRequestViaApi(facilityId, order.id);
    await page.reload();
    await expect(specimens.getByText("1 of 1 collected")).toBeVisible();
    await specimens
      .getByRole("button", { name: "Actions", exact: true })
      .click();
    await expect(
      page.getByRole("menuitem", { name: "Discard", exact: true }),
    ).toBeDisabled();
  });
});

test("a failed discard shows the server's reason once and keeps the specimen", async ({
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
  const confirm = page.getByRole("alertdialog", { name: "Are you sure?" });
  const reason = "This specimen cannot be discarded";
  await page.route(
    `**/api/v1/facility/${facilityId}/specimen/${id}/`,
    (route) =>
      route.fulfill({
        status: 400,
        json: { errors: [{ type: "validation_error", msg: reason }] },
      }),
  );

  await openServiceRequest(page, order);
  await specimens.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Discard", exact: true }).click();
  await confirm.getByRole("radio", { name: "Unsatisfactory" }).check();
  await confirm.getByRole("button", { name: "Discard", exact: true }).click();

  await expectToast(page, reason);
  await expect(page.locator("li[data-sonner-toast]")).toHaveCount(1);
  await expect(specimens.getByText("1 of 1 collected")).toBeVisible();
});

test("the discard message names a specimen without an accession ID by its record ID", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const specimens = specimensSection(page);
  const confirm = page.getByRole("alertdialog", { name: "Are you sure?" });

  const { order, id } =
    await test.step("Collect a specimen without an accession ID", async () => {
      const { encounterId } = await createQuestionnaireEncounter(facilityId);
      const order = await orderLabTest(
        facilityId,
        encounterId,
        LAB_TESTS.lipidPanel,
      );
      const { id } = await collectSpecimenViaApi(order, "");
      return { order, id };
    });

  await test.step("Discard it; the message names the record ID", async () => {
    await openServiceRequest(page, order);
    await specimens
      .getByRole("button", { name: "Actions", exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Discard", exact: true }).click();
    await confirm.getByRole("radio", { name: "Unsatisfactory" }).check();
    const discarded = expectToast(page, `Specimen ${id} marked as discarded.`);
    await confirm.getByRole("button", { name: "Discard", exact: true }).click();
    await discarded;
  });

  await test.step("The tube goes back to To collect", async () => {
    await expect(specimens.getByText("0 of 1 collected")).toBeVisible();
  });
});
