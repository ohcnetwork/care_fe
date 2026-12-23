import { expect, test } from "@playwright/test";
import { printCalls, stubWindowPrint } from "tests/helper/printPdf";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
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

test.describe("Collect a specimen", () => {
  let facilityId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ encounterId } = await createQuestionnaireEncounter(facilityId));
  });

  test("collects one tube with a scanned ID and shows it as collected after reload", async ({
    page,
  }) => {
    const order = await orderLabTest(
      facilityId,
      encounterId,
      LAB_TESTS.lipidPanel,
    );
    const specimens = specimensSection(page);
    const specimenId = specimens.getByRole("textbox", {
      name: "Specimen ID",
      exact: true,
    });
    const quantity = specimens.getByRole("spinbutton", {
      name: "Quantity",
      exact: true,
    });
    const collect = specimens.getByRole("button", {
      name: "Collect",
      exact: true,
    });
    const scanned = newSpecimenId();

    await test.step("The tube waits under To collect", async () => {
      await openServiceRequest(page, order);
      await expect(specimens.getByText("0 of 1 collected")).toBeVisible();
      await expect(
        specimens.getByRole("heading", { name: "To collect", exact: true }),
      ).toBeVisible();
      await expect(
        specimens.getByText(SPECIMEN, { exact: true }),
      ).toBeVisible();
      await expect(
        specimens.getByRole("heading", { name: "Collected", exact: true }),
      ).toHaveCount(0);
    });

    await test.step("A short ID or a fractional quantity is not saved", async () => {
      const writes: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "POST") writes.push(request.url());
      });
      await specimenId.fill("AB1");
      await quantity.fill("2.5");
      await collect.click();
      await expect(
        specimens.getByText("Must be at least 5 characters", { exact: true }),
      ).toBeVisible();
      await expect(
        specimens.getByText("Please enter a valid quantity", { exact: true }),
      ).toBeVisible();
      expect(writes).toEqual([]);
      await expect(specimens.getByText("0 of 1 collected")).toBeVisible();
    });

    await test.step("Collect saves the tube under Collected", async () => {
      await specimenId.fill(scanned);
      await quantity.fill("3");
      await expect(
        specimens.getByText("Must be at least 5 characters", { exact: true }),
      ).toHaveCount(0);
      const collected = expectToast(page, "Specimen Collected");
      await collect.click();
      await collected;
      await expect(specimens.getByText("1 of 1 collected")).toBeVisible();
      await expect(
        specimens.getByRole("heading", { name: "To collect", exact: true }),
      ).toHaveCount(0);
      await expect(
        specimens.getByRole("heading", { name: "Collected", exact: true }),
      ).toBeVisible();
      // Phones repeat the quantity and collector under the name, hidden here.
      await expect(
        specimens.getByText("3 milliliter").filter({ visible: true }),
      ).toBeVisible();
      await expect(
        specimens.getByText("Admin User").filter({ visible: true }),
      ).toBeVisible();
      await expect(
        specimens.getByRole("button", { name: "Process Specimen" }),
      ).toBeVisible();
    });

    await test.step("The collected tube stays after a reload, with the scanned ID", async () => {
      await page.reload();
      await expect(specimens.getByText("1 of 1 collected")).toBeVisible();
      await expect(
        specimens.getByText("3 milliliter").filter({ visible: true }),
      ).toBeVisible();
      await expect(specimenId).toHaveCount(0);
      const { specimens: saved } = await getServiceRequest(
        facilityId,
        order.id,
      );
      expect(
        saved.map(({ status, accession_identifier }) => ({
          status,
          accession_identifier,
        })),
      ).toEqual([{ status: "available", accession_identifier: scanned }]);
    });
  });

  test("prints labels for the request's specimens", async ({ page }) => {
    const order = await orderLabTest(
      facilityId,
      encounterId,
      LAB_TESTS.lipidPanel,
    );
    const specimens = specimensSection(page);
    const sheet = page.getByRole("dialog", { name: "Print QR Codes" });
    const printSelected = sheet.getByRole("button", {
      name: "Print Selected",
      exact: true,
    });
    await stubWindowPrint(page);

    let draftId = "";

    await test.step("Print All QR Codes makes a labelled draft for the tube", async () => {
      await openServiceRequest(page, order);
      await specimens
        .getByRole("button", { name: "Print All QR Codes", exact: true })
        .click();
      await expect(sheet).toBeVisible();
      await expect(
        sheet.getByText("Show patient details and specimen ID?", {
          exact: true,
        }),
      ).toBeVisible();
      const { specimens: saved } = await getServiceRequest(
        facilityId,
        order.id,
      );
      expect(saved).toHaveLength(1);
      expect(saved[0].status).toBe("draft");
      draftId = saved[0].accession_identifier;
      // The label preview repeats the name and ID while details are shown.
      await expect(sheet.getByText(SPECIMEN, { exact: true })).toHaveCount(2);
      await expect(sheet.getByText(draftId, { exact: true })).toHaveCount(2);
      await sheet.getByRole("radio", { name: "No", exact: true }).check();
      await expect(sheet.getByText(SPECIMEN, { exact: true })).toHaveCount(1);
      await expect(sheet.getByText(draftId, { exact: true })).toHaveCount(1);
      await expect(sheet.getByText("draft", { exact: true })).toBeVisible();
      // The labels start selected.
      await expect(sheet.getByRole("checkbox")).toBeChecked();
      await expect(printSelected).toBeEnabled();
    });

    await test.step("Nothing selected, nothing to print", async () => {
      await sheet
        .getByRole("button", { name: "Clear Selection", exact: true })
        .click();
      await expect(sheet.getByRole("checkbox")).not.toBeChecked();
      await expect(printSelected).toBeDisabled();
      await sheet.getByRole("checkbox").check();
      await expect(printSelected).toBeEnabled();
    });

    await test.step("Print Selected prints the selected label", async () => {
      await printSelected.click();
      await expect(sheet).toBeHidden();
      await expect.poll(() => printCalls(page)).toEqual([{ target: "window" }]);
    });

    await test.step("The tube to collect is now a draft and keeps its label's ID", async () => {
      await expect(specimens.getByText("Draft", { exact: true })).toBeVisible();
      await specimens
        .getByRole("spinbutton", { name: "Quantity", exact: true })
        .fill("2");
      const collected = expectToast(page, "Specimen Collected");
      await specimens
        .getByRole("button", { name: "Collect", exact: true })
        .click();
      await collected;
      await expect(specimens.getByText("1 of 1 collected")).toBeVisible();
      const { specimens: saved } = await getServiceRequest(
        facilityId,
        order.id,
      );
      expect(
        saved.map(({ status, accession_identifier }) => ({
          status,
          accession_identifier,
        })),
      ).toEqual([{ status: "available", accession_identifier: draftId }]);
    });
  });

  test.describe("as Staff", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("staff cannot collect a specimen", async ({ page }) => {
      const order = await orderLabTest(
        facilityId,
        encounterId,
        LAB_TESTS.lipidPanel,
      );
      const specimens = specimensSection(page);

      await test.step("Fill in a specimen", async () => {
        await openServiceRequest(page, order);
        await specimens
          .getByRole("textbox", { name: "Specimen ID", exact: true })
          .fill(newSpecimenId());
        await specimens
          .getByRole("spinbutton", { name: "Quantity", exact: true })
          .fill("2");
      });

      await test.step("Collecting it is refused", async () => {
        const refused = page.waitForResponse(
          (response) =>
            response.url().includes("/create_specimen_from_definition/") &&
            response.request().method() === "POST",
        );
        await specimens
          .getByRole("button", { name: "Collect", exact: true })
          .click();
        expect((await refused).status()).toBe(403);
        await expectToast(page, "Failed to update specimen");
      });

      await test.step("No specimen is collected", async () => {
        await expect(specimens.getByText("0 of 1 collected")).toBeVisible();
        const { specimens: saved } = await getServiceRequest(
          facilityId,
          order.id,
        );
        expect(saved).toEqual([]);
      });
    });
  });

  test("a completed request locks collection", async ({ page }) => {
    const order = await orderLabTest(
      facilityId,
      encounterId,
      LAB_TESTS.lipidPanel,
    );
    const specimens = specimensSection(page);
    await completeServiceRequestViaApi(facilityId, order.id);

    await test.step("Open the completed request", async () => {
      await openServiceRequest(page, order);
      await expect(specimens.getByText("0 of 1 collected")).toBeVisible();
    });

    await test.step("The collection controls are disabled", async () => {
      await expect(
        specimens.getByRole("textbox", { name: "Specimen ID", exact: true }),
      ).toBeDisabled();
      await expect(
        specimens.getByRole("spinbutton", { name: "Quantity", exact: true }),
      ).toBeDisabled();
      await expect(
        specimens.getByRole("button", { name: "Collect", exact: true }),
      ).toBeDisabled();
      await expect(
        specimens.getByRole("button", {
          name: "Scan with Camera",
          exact: true,
        }),
      ).toBeDisabled();
    });
  });
});
