import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createTagConfig } from "tests/helper/billing";
import { setEncounterStatus } from "tests/helper/encounter";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { selectFromFilterSelect } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  LAB_SERVICE,
  LAB_TESTS,
  locationIdByName,
  orderLabTest,
  requestCard,
} from "./specimen";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("View service requests", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let tabPath: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    tabPath = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/service_requests`;
  });

  test("filters the encounter list and shows request details", async ({
    page,
  }) => {
    const instruction = `Drink water before the test ${faker.string.alphanumeric(6)}`;
    const note = `Repeat if cloudy ${faker.string.alphanumeric(6)}`;
    const urinalysis = await orderLabTest(
      facilityId,
      encounterId,
      LAB_TESTS.urinalysis,
      { priority: "urgent", note, patientInstruction: instruction },
    );
    await orderLabTest(facilityId, encounterId, LAB_TESTS.lipidPanel);
    const tag = await createTagConfig(facilityId, {
      resource: "service_request",
      display: `SR tag ${faker.string.alphanumeric(8)}`,
    });
    const rows = page.locator(
      '[data-slot="table-body"] [data-slot="table-row"]',
    );
    const search = page.getByRole("textbox", {
      name: "Search requests...",
      exact: true,
    });

    await test.step("Both requests are listed", async () => {
      await page.goto(tabPath);
      await expect(rows).toHaveCount(2);
      await expect(rows.filter({ hasText: "Urinalysis" })).toContainText(
        "ActiveUrgent",
      );
      await expect(rows.filter({ hasText: "Lipid Panel" })).toContainText(
        "ActiveRoutine",
      );
    });

    await test.step("Search narrows the list by title", async () => {
      await search.fill("Urin");
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText("Urinalysis");
      await search.fill(`No such test ${faker.string.alphanumeric(6)}`);
      await expect(rows).toHaveCount(0);
      await expect(
        page.getByText("No service requests found", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Try adjusting your filters or search term", {
          exact: true,
        }),
      ).toBeVisible();
      await search.clear();
      await expect(rows).toHaveCount(2);
    });

    await test.step("The priority filter narrows the list", async () => {
      await selectFromFilterSelect(page, "Priority", "Urgent");
      await expect(page).toHaveURL(/[?&]priority=urgent/);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText("Urinalysis");
      await selectFromFilterSelect(page, "Priority", "Stat");
      await expect(rows).toHaveCount(0);
      await expect(
        page.getByText("No service requests found", { exact: true }),
      ).toBeVisible();
      await selectFromFilterSelect(page, "Priority", "^All$");
      await expect(rows).toHaveCount(2);
    });

    const card = requestCard(page, urinalysis.title);

    await test.step("See Details shows the request", async () => {
      await rows
        .filter({ hasText: "Urinalysis" })
        .getByRole("button", { name: "See Details", exact: true })
        .click();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/service_requests/${urinalysis.id}`,
      );
      await expect(
        card.getByRole("heading", { name: "Urinalysis", level: 2 }),
      ).toBeVisible();
      await expect(card).toContainText(
        new RegExp(`Healthcare Service:\\s*${LAB_SERVICE}`),
      );
      for (const badge of ["Urgent", "Active", "Order"]) {
        await expect(card.getByText(badge, { exact: true })).toBeVisible();
      }
      await expect(card).toContainText(/Requested by\s*Admin User/);
      await expect(card).toContainText(`Patient Instruction: ${instruction}`);
      await expect(card).toContainText(`Note: ${note}`);
      await card
        .getByRole("button", { name: "Request ID", exact: true })
        .click();
      await expect(
        page.getByRole("dialog").getByText(urinalysis.id, { exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
    });

    await test.step("A tag added on the page stays after a reload", async () => {
      await card.getByRole("button", { name: "Add Tags", exact: true }).click();
      await page.getByText(tag.display, { exact: true }).click();
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .getByText("Tags updated successfully"),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await page.reload();
      await expect(
        card.getByRole("button", { name: "Manage Tags", exact: true }),
      ).toBeVisible();
      await expect(card.getByText(tag.display, { exact: true })).toBeVisible();
    });
  });

  test("a closed encounter lists requests without See Details", async ({
    page,
  }) => {
    const order = await orderLabTest(
      facilityId,
      encounterId,
      LAB_TESTS.lipidPanel,
    );
    await setEncounterStatus(encounterId, "completed");
    const rows = page.locator(
      '[data-slot="table-body"] [data-slot="table-row"]',
    );

    await test.step("The encounter's tab lists the request read-only", async () => {
      await page.goto(tabPath);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText("Lipid Panel");
      await expect(
        page.getByRole("columnheader", { name: "Actions" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "See Details", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Create Service Request" }),
      ).toHaveCount(0);
    });

    await test.step("The request still opens from the lab's list", async () => {
      const locationId = await locationIdByName(facilityId);
      await page.goto(
        `/facility/${facilityId}/locations/${locationId}/service_requests?patient=${patientId}`,
      );
      await expect(
        page.getByRole("heading", { name: "Service Requests", level: 1 }),
      ).toBeVisible();
      await page
        .getByRole("row")
        .filter({ hasText: patientId })
        .getByRole("button", { name: "See Details", exact: true })
        .click();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/locations/${locationId}/service_requests/${order.id}`,
      );
      await expect(requestCard(page, order.title)).toBeVisible();
    });
  });
});
