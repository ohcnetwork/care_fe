import { expect, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import { openFacilityService } from "../helpers";

import {
  LAB_LOCATION,
  LAB_SERVICE,
  LAB_TESTS,
  locationIdByName,
  orderLabTest,
  requestCard,
} from "../../patient/encounter/serviceRequests/specimen";

test.use({ storageState: "tests/.auth/user.json" });

test("finds a new lab order from Services and opens it under the location", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const first = await createQuestionnaireEncounter(facilityId);
  const second = await createQuestionnaireEncounter(facilityId);
  const order = await orderLabTest(
    facilityId,
    first.encounterId,
    LAB_TESTS.lipidPanel,
  );
  await orderLabTest(facilityId, second.encounterId, LAB_TESTS.urinalysis);
  const { name: patientName } = await apiRequest<{ name: string }>(
    "GET",
    `/api/v1/patient/${first.patientId}/`,
  );
  const locationId = await locationIdByName(facilityId);
  const rowOf = (patientId: string) =>
    page.getByRole("row").filter({ hasText: patientId });

  await test.step("Services → Pathology Lab → View Requests opens the lab's list", async () => {
    await openFacilityService(
      page,
      `/facility/${facilityId}/services`,
      LAB_SERVICE,
    );
    await page
      .getByRole("link", {
        name: new RegExp(`^${LAB_LOCATION}.*View Requests`),
      })
      .click();
    await expect(page).toHaveURL(
      new RegExp(
        `/facility/${facilityId}/locations/${locationId}/service_requests(\\?|$)`,
      ),
    );
    await expect(
      page.getByRole("heading", { name: "Service Requests", level: 1 }),
    ).toBeVisible();
    // The location's name sits above the heading (and in the breadcrumb).
    await expect(
      page
        .getByRole("paragraph")
        .filter({ hasText: new RegExp(`^${LAB_LOCATION}$`) }),
    ).toBeVisible();
    await expect(
      page.getByRole("tab", { name: "Active", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
  });

  await test.step("The new orders are listed as active", async () => {
    const row = rowOf(first.patientId);
    await expect(row).toContainText(patientName);
    await expect(row).toContainText("Lipid Panel");
    await expect(row).toContainText("ActiveRoutine");
    await expect(rowOf(second.patientId)).toContainText("Urinalysis");
  });

  await test.step("Clicking the patient's name lists only their requests", async () => {
    await rowOf(first.patientId)
      .getByRole("cell", { name: patientName })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`[?&]patient=${first.patientId}(&|$)`),
    );
    await expect(rowOf(second.patientId)).toHaveCount(0);
    const rows = page.locator(
      '[data-slot="table-body"] [data-slot="table-row"]',
    );
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Lipid Panel");
  });

  await test.step("See Details opens the request under the location", async () => {
    await rowOf(first.patientId)
      .getByRole("button", { name: "See Details", exact: true })
      .click();
    await expect(page).toHaveURL(
      `/facility/${facilityId}/locations/${locationId}/service_requests/${order.id}`,
    );
    await expect(requestCard(page, order.title)).toBeVisible();
  });
});
