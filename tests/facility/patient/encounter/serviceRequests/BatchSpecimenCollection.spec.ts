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

test("collects the tubes of two requests in one batch and catches a reused ID", async ({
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

  const scanned = [
    faker.string.alphanumeric(10).toUpperCase(),
    faker.string.alphanumeric(10).toUpperCase(),
  ];

  await test.step("A scan's Enter moves on to the next tube", async () => {
    await ids.nth(0).fill(scanned[0]);
    await ids.nth(0).press("Enter");
    await expect(ids.nth(1)).toBeFocused();
  });

  await test.step("The same ID on a second tube is refused", async () => {
    await ids.nth(1).fill(scanned[0]);
    await ids.nth(1).press("Enter");
    await expect(sheet.getByText(/^Already used for /)).toBeVisible();
    await expect(ids.nth(1)).toBeFocused();

    await ids.nth(1).fill(scanned[1]);
    await ids.nth(1).press("Enter");
    await expect(sheet.getByText(/^Already used for /)).toBeHidden();
  });

  await test.step("Saving collects both tubes with their IDs", async () => {
    const quantities = sheet.getByRole("spinbutton", { name: "Quantity" });
    for (const quantity of await quantities.all()) {
      if (!(await quantity.inputValue())) await quantity.fill("2");
    }
    const collected = expectToast(page, /2 specimens collected/i);
    await sheet.getByRole("button", { name: "Mark as collected" }).click();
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
    expect(saved.sort()).toEqual([...scanned].sort());
  });
});
