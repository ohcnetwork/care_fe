import { expect, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  getServiceRequest,
  LAB_TESTS,
  newSpecimenId,
  openServiceRequest,
  orderLabTest,
  specimensSection,
} from "./specimen";

test.use({ storageState: "tests/.auth/nurse.json" });

test("a test group left out of a batch collection stays to collect", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const lipid = await orderLabTest(
    facilityId,
    encounterId,
    LAB_TESTS.lipidPanel,
  );
  const urine = await orderLabTest(
    facilityId,
    encounterId,
    LAB_TESTS.urinalysis,
  );

  const sheet = page.getByRole("dialog", { name: "Collect Specimen" });
  // The sheet groups the tubes by the specimen type they collect.
  const urineGroup = sheet.locator("section").filter({
    has: page.getByRole("checkbox", { name: "Urine", exact: true }),
  });
  const bloodGroup = sheet.locator("section").filter({
    has: page.getByRole("checkbox", { name: "Blood venous", exact: true }),
  });
  const scanned = newSpecimenId();

  await test.step("Tick both orders and open Collect Specimen", async () => {
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/service_requests`,
    );
    for (const order of [lipid, urine]) {
      await page
        .getByRole("checkbox", { name: order.title, exact: true })
        .check();
    }
    await page.getByRole("button", { name: "Collect Specimen" }).click();
    await expect(
      sheet.getByText("0 of 2 scanned", { exact: true }),
    ).toBeVisible();
  });

  await test.step("Unticking the urine group leaves it out", async () => {
    await sheet.getByRole("checkbox", { name: "Urine", exact: true }).uncheck();
    await expect(
      urineGroup.getByText("1 left out", { exact: true }),
    ).toBeVisible();
    await expect(
      sheet.getByText("0 of 1 scanned · 1 left out", { exact: true }),
    ).toBeVisible();
    await expect(
      urineGroup.getByRole("textbox", { name: "Specimen ID" }),
    ).toHaveCount(0);
  });

  await test.step("Scan the blood tube and mark it collected", async () => {
    await bloodGroup
      .getByRole("textbox", { name: "Specimen ID" })
      .fill(scanned);
    const quantity = bloodGroup.getByRole("spinbutton", { name: "Quantity" });
    if (!(await quantity.inputValue())) await quantity.fill("2");
    await expect(
      sheet.getByText("1 of 1 scanned · 1 left out", { exact: true }),
    ).toBeVisible();
    const collected = expectToast(page, /1 specimen collected/i);
    await sheet.getByRole("button", { name: /^Mark as collected/ }).click();
    await collected;
  });

  await test.step("Only the blood request is collected", async () => {
    const [lipidSaved, urineSaved] = await Promise.all([
      getServiceRequest(facilityId, lipid.id),
      getServiceRequest(facilityId, urine.id),
    ]);
    expect(
      lipidSaved.specimens.map(({ status, accession_identifier }) => ({
        status,
        accession_identifier,
      })),
    ).toEqual([{ status: "available", accession_identifier: scanned }]);
    expect(
      urineSaved.specimens.filter(({ status }) => status === "available"),
    ).toEqual([]);

    await openServiceRequest(page, urine);
    await expect(
      specimensSection(page).getByText("0 of 1 collected"),
    ).toBeVisible();
    await openServiceRequest(page, lipid);
    await expect(
      specimensSection(page).getByText("1 of 1 collected"),
    ).toBeVisible();
  });
});
