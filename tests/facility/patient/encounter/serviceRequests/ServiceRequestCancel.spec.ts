import { expect, type Page, test } from "@playwright/test";
import { apiList } from "tests/helper/api";
import {
  type ChargeItemRead,
  createInvoice,
  issueInvoice,
} from "tests/helper/billing";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  getServiceRequest,
  LAB_TESTS,
  type LabOrder,
  locationIdByName,
  openServiceRequest,
  orderLabTest,
  requestCard,
  specimensSection,
} from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

function listOrderChargeItems(order: LabOrder) {
  return apiList<ChargeItemRead>(
    `/api/v1/facility/${order.facilityId}/charge_item/?service_resource=service_request&service_resource_id=${order.id}`,
  );
}

async function cancelFromMenu(page: Page, action: string) {
  await page.getByRole("button", { name: "More Actions", exact: true }).click();
  for (const item of [
    "Mark as Completed",
    "Mark as entered in error",
    "Mark as revoked",
  ]) {
    await expect(
      page.getByRole("menuitem", { name: item, exact: true }),
    ).toBeVisible();
  }
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

test.describe("Cancel a service request", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  for (const { action, status, badge } of [
    { action: "Mark as revoked", status: "revoked", badge: "Revoked" },
    {
      action: "Mark as entered in error",
      status: "entered_in_error",
      badge: "Entered in Error",
    },
  ]) {
    test(`${action} cancels the request and aborts its charge items`, async ({
      page,
    }) => {
      const order = await orderLabTest(
        facilityId,
        encounterId,
        LAB_TESTS.urinalysis,
      );
      const card = requestCard(page, order.title);
      const chargeItems = card.getByRole("button", {
        name: "1 Charge Item",
        exact: true,
      });

      await test.step("The new request is active with a billable charge item", async () => {
        await openServiceRequest(page, order);
        await expect(card.getByText("Active", { exact: true })).toBeVisible();
        await chargeItems.click();
        await expect(card.getByText("Urinalysis Test")).toBeVisible();
        await expect(card.getByText("Billable", { exact: true })).toBeVisible();
      });

      await test.step(`${action} cancels it at once`, async () => {
        const cancelled = expectToast(page, "Service request cancelled");
        await cancelFromMenu(page, action);
        await cancelled;
        await expect(card.getByText(badge, { exact: true })).toBeVisible();
        await expect(card.getByText("Active", { exact: true })).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "More Actions", exact: true }),
        ).toHaveCount(0);
      });

      await test.step("After a reload the request is read-only and its charge item aborted", async () => {
        await page.reload();
        await expect(card.getByText(badge, { exact: true })).toBeVisible();
        await expect(
          page.getByRole("button", { name: "More Actions", exact: true }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: /^Mark as Complete\b/ }),
        ).toHaveCount(0);
        await expect(
          specimensSection(page).getByRole("button", {
            name: "Collect",
            exact: true,
          }),
        ).toBeDisabled();
        await expect(
          card.getByRole("button", { name: /^Add Charge Items/ }),
        ).toHaveCount(0);
        await chargeItems.click();
        await expect(card.getByText("Aborted", { exact: true })).toBeVisible();
        const [chargeItem] = await listOrderChargeItems(order);
        expect(chargeItem.status).toBe("aborted");
        expect((await getServiceRequest(facilityId, order.id)).status).toBe(
          status,
        );
      });

      await test.step("The lab no longer lists it as active", async () => {
        const locationId = await locationIdByName(facilityId);
        await page.goto(
          `/facility/${facilityId}/locations/${locationId}/service_requests`,
        );
        await expect(
          page.getByRole("tab", { name: "Active", exact: true }),
        ).toHaveAttribute("aria-selected", "true");
        // Wait for the list (or its empty state) before checking for the row.
        await expect(
          page
            .getByRole("table")
            .or(page.getByText("No service requests found"))
            .first(),
        ).toBeVisible();
        await expect(
          page.getByRole("row").filter({ hasText: patientId }),
        ).toHaveCount(0);
      });
    });
  }

  test("refuses to cancel when a charge item is on an issued invoice", async ({
    page,
  }) => {
    const order = await orderLabTest(
      facilityId,
      encounterId,
      LAB_TESTS.urinalysis,
    );
    const card = requestCard(page, order.title);

    await test.step("Bill the request's charge item on an issued invoice", async () => {
      const [chargeItem] = await listOrderChargeItems(order);
      const [account] = await apiList<{ id: string }>(
        `/api/v1/facility/${facilityId}/account/?patient=${patientId}&status=active`,
      );
      const invoice = await createInvoice(facilityId, {
        accountId: account.id,
        chargeItemIds: [chargeItem.id],
      });
      await issueInvoice(facilityId, invoice.id);
    });

    await test.step("Cancelling the request is refused", async () => {
      await openServiceRequest(page, order);
      await cancelFromMenu(page, "Mark as entered in error");
      await expectToast(
        page,
        "Cannot cancel charge item in a non-draft invoice",
      );
      await expect(card.getByText("Active", { exact: true })).toBeVisible();
      await expect(
        page.getByRole("button", { name: "More Actions", exact: true }),
      ).toBeVisible();
    });

    await test.step("After a reload the request and its charge item are unchanged", async () => {
      await page.reload();
      await expect(card.getByText("Active", { exact: true })).toBeVisible();
      expect((await getServiceRequest(facilityId, order.id)).status).toBe(
        "active",
      );
      const [unchanged] = await listOrderChargeItems(order);
      expect(unchanged.status).toBe("billed");
    });
  });
});
