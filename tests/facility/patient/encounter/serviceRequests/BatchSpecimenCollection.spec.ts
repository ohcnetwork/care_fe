import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import { createServiceRequest } from "./serviceRequest";

test.use({ storageState: "tests/.auth/user.json" });

interface SpecimenRow {
  status: string;
  accession_identifier: string;
}

test("collects the tubes of two requests in one batch under one shared ID", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  for (const activityDefinition of ["Lipid Panel", "Urinalysis"]) {
    await createServiceRequest(
      page,
      facilityId,
      patientId,
      encounterId,
      false,
      {
        activityDefinition,
      },
    );
  }

  const sheet = page.getByRole("dialog", { name: "Collect Specimen" });
  const ids = sheet.getByRole("textbox", { name: "Specimen ID" });

  await test.step("Select both requests and open the batch sheet", async () => {
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/service_requests`,
    );
    await page.getByRole("checkbox", { name: "Select All" }).click();
    await page.getByRole("button", { name: "Collect Specimen" }).click();
    await expect(ids).toHaveCount(2);
  });

  const scanned = faker.string.alphanumeric(10).toUpperCase();

  await test.step("A scan's Enter moves on to the next tube", async () => {
    await ids.nth(0).fill(scanned);
    await ids.nth(0).press("Enter");
    await expect(ids.nth(1)).toBeFocused();
  });

  await test.step("The same ID on a second tube is accepted", async () => {
    await ids.nth(1).fill(scanned);
    await ids.nth(1).press("Enter");
    // The last tube's Enter leaves the field only when its ID is valid.
    await expect(ids.nth(1)).not.toBeFocused();
    await expect(ids.nth(1)).not.toHaveAttribute("aria-invalid", "true");
  });

  const quantities = sheet.getByRole("spinbutton", { name: "Quantity" });

  await test.step("Shift+Enter in a scan field checks the tubes", async () => {
    await quantities.nth(0).fill("");
    await ids.nth(0).press("Shift+Enter");
    await expect(quantities.nth(0)).toHaveAttribute("aria-invalid", "true");
  });

  await test.step("Scanning the submit label collects both tubes with the shared ID", async () => {
    for (const quantity of await quantities.all()) {
      if (!(await quantity.inputValue())) await quantity.fill("2");
    }
    // As after the last tube's scan, no field has focus. A scanner's keys
    // arrive milliseconds apart; sent in one go, a slow runner can't split them.
    const collected = expectToast(page, /2 specimens collected/i);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement).blur();
      for (const key of [..."CARE-SUBMIT", "Enter"]) {
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            shiftKey: /^[A-Z]$/.test(key),
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    });
    await collected;

    const api = `${apiBaseUrl()}/api/v1/facility/${facilityId}/service_request/`;
    const list = await fetch(`${api}?encounter=${encounterId}`, {
      headers: adminApiHeaders(),
    });
    expect(list.ok, await list.clone().text()).toBe(true);
    const { results } = (await list.json()) as { results: { id: string }[] };
    const saved: string[] = [];
    for (const { id } of results) {
      const request = await fetch(`${api}${id}/`, {
        headers: adminApiHeaders(),
      });
      const { specimens } = (await request.json()) as {
        specimens: SpecimenRow[];
      };
      saved.push(
        ...specimens
          .filter(({ status }) => status === "available")
          .map(({ accession_identifier }) => accession_identifier),
      );
    }
    expect(saved).toEqual([scanned, scanned]);
  });
});
