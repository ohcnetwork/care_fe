import { expect, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  collectSpecimenViaApi,
  LAB_TESTS,
  locationIdByName,
  newSpecimenId,
  orderLabTest,
  requestCard,
} from "../../patient/encounter/serviceRequests/specimen";

test.use({ storageState: "tests/.auth/user.json" });

// The camera branch needs a fake video feed that shows a QR code; a typed ID
// goes through the same lookup.
test("finds a collected specimen by its typed ID and opens its request", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const { encounterId } = await createQuestionnaireEncounter(facilityId);
  const locationId = await locationIdByName(facilityId);
  const order = await orderLabTest(
    facilityId,
    encounterId,
    LAB_TESTS.lipidPanel,
  );
  const specimenId = newSpecimenId();
  await collectSpecimenViaApi(order, specimenId);

  const scanDialog = page.getByRole("dialog", { name: "Scan the QR code" });
  const idInput = scanDialog.getByPlaceholder("Enter the Specimen ID");
  const success = page
    .getByRole("dialog")
    .filter({ hasText: "QR Code Scanned Successfully" });

  await test.step("S opens the scan dialog on the location's requests", async () => {
    await page.goto(
      `/facility/${facilityId}/locations/${locationId}/service_requests`,
    );
    await expect(
      page.getByRole("heading", { name: "Service Requests", level: 1 }),
    ).toBeVisible();
    await page.keyboard.press("s");
    await expect(scanDialog).toBeVisible();
    await expect(
      scanDialog.getByRole("button", { name: "Continue", exact: true }),
    ).toBeDisabled();
  });

  await test.step("An unknown ID is not found", async () => {
    await idInput.fill(newSpecimenId());
    await scanDialog
      .getByRole("button", { name: "Continue", exact: true })
      .click();
    await expectAndDismissToast(page, "Specimen not found");
    await expect(success).toHaveCount(0);
  });

  await test.step("The specimen's ID shows its request and tube", async () => {
    await page.getByRole("button", { name: /^Scan the QR code/ }).click();
    await idInput.fill(specimenId);
    await idInput.press("Enter");
    await expect(success).toBeVisible();
    await expect(success.getByText(order.title, { exact: true })).toBeVisible();
    await expect(success).toContainText(
      new RegExp(`Request ID:\\s*${order.id}`),
    );
    await expect(success).toContainText(
      new RegExp(`Specimen ID:\\s*${specimenId}`),
    );
    await expect(success).toContainText("Container Cap");
    await expect(success).toContainText("dark yellow cap");
    await expect(success).toContainText("Specimen Type");
    await expect(success).toContainText("Blood venous");
  });

  await test.step("Continue opens the request under the location", async () => {
    await success
      .getByRole("button", { name: "Continue", exact: true })
      .click();
    await expect(page).toHaveURL(
      `/facility/${facilityId}/locations/${locationId}/service_requests/${order.id}`,
    );
    await expect(requestCard(page, order.title)).toBeVisible();
  });
});
