import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";

import {
  createActivityDefinitionCategory,
  createActivityDefinitionViaApi,
  FIXTURE_BODY_SITE,
  openActivityDefinitionPicker,
  searchActivityDefinitionPicker,
} from "tests/facility/settings/activityDefinition/activityDefinition";
import {
  createChargeItemCategory,
  setChargeItemDefinitionStatus,
} from "tests/facility/settings/chargeItemDefinition/chargeItemDefinition";
import {
  accountListRow,
  openAccountListForPatient,
} from "tests/helper/accounts";
import { apiList, apiRequest } from "tests/helper/api";
import {
  createChargeItemDefinition,
  listChargeItems,
  type SeededDefinition,
} from "tests/helper/billing";
import {
  chargeItemRow,
  gotoAccountTab,
  inr,
  seedPatientAccount,
} from "tests/helper/chargeItems";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { submitAndExpectSuccess, submitForm } from "tests/helper/questionnaire";
import { questionBlock } from "tests/helper/questionnaireV2";
import { expectToast, selectFromCommand } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import { locationIdByName } from "./specimen";

/**
 * Ordering a service from an activity definition, and the charge items the
 * order creates. Docs:
 * flows/definitions/activity-definition/use-activity-definition-to-order-a-service.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

interface ServiceRequestRead {
  id: string;
  title: string;
  priority: string;
  status: string;
  body_site: { code: string } | null;
  /** Only the retrieve endpoint lists the locations. */
  locations: { id: string; name: string }[];
  requester: { username: string } | null;
}

/** The service requests of an encounter, read as admin. */
function listServiceRequests(encounterId: string) {
  return apiList<ServiceRequestRead>(
    `/api/v1/facility/${facilityId}/service_request/?encounter=${encounterId}&limit=50`,
  );
}

/** A new activity definition linked to `chargeItems`, in a new category. */
async function seedOrderable(
  title: string,
  chargeItems: SeededDefinition[],
  extra: Partial<Parameters<typeof createActivityDefinitionViaApi>[1]> = {},
) {
  const category = await createActivityDefinitionCategory(
    facilityId,
    `E2E Orders ${faker.string.alphanumeric(8)}`,
  );
  return createActivityDefinitionViaApi(facilityId, {
    title,
    category: category.slug,
    chargeItemDefinitions: chargeItems.map(({ slug }) => slug),
    ...extra,
  });
}

/** Charge item definitions with base prices, in a new category. */
async function seedPricedDefinitions(prefix: string, amounts: string[]) {
  const category = await createChargeItemCategory(facilityId);
  return Promise.all(
    amounts.map((amount) =>
      createChargeItemDefinition(facilityId, {
        title: `${prefix} ${amount} ${faker.string.alphanumeric(6)}`,
        amount,
        category: category.slug,
      }),
    ),
  );
}

/** Ticks activity definitions in the order picker and closes it. */
async function pickActivityDefinitions(
  page: Page,
  patientId: string,
  encounterId: string,
  titles: string[],
) {
  await openActivityDefinitionPicker(page, facilityId, patientId, encounterId);
  for (const title of titles) {
    const tree = await searchActivityDefinitionPicker(page, title);
    await tree.getByRole("checkbox", { name: title, exact: true }).check();
  }
  await page.getByRole("button", { name: /^Done\b/ }).click();
  const block = questionBlock(page, "Service Request");
  for (const title of titles) {
    await expect(
      block.locator('[data-slot="collapsible"]').filter({ hasText: title }),
    ).toBeVisible();
  }
  return block;
}

/** The accounts of a patient in the facility, read as admin. */
function listAccounts(patientId: string) {
  return apiList<{ id: string; name: string }>(
    `/api/v1/facility/${facilityId}/account/?patient=${patientId}&limit=50`,
  );
}

test.describe("Ordering from an activity definition", () => {
  test("creates one charge item per linked definition, a retired one too, on the open account", async ({
    page,
  }) => {
    const [kept, retired] = await seedPricedDefinitions("E2E Order fee", [
      "150",
      "75",
    ]);
    const definition = await seedOrderable(
      `E2E Billed order ${faker.string.alphanumeric(8)}`,
      [kept, retired],
    );
    // Retired after linking: the activity definition still lists it.
    await setChargeItemDefinitionStatus(facilityId, retired.slug, "retired");
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Order billing",
    );
    const encounterId = await createTestEncounter(facilityId, patientId);

    await test.step("Order the service", async () => {
      const block = await pickActivityDefinitions(
        page,
        patientId,
        encounterId,
        [definition.title],
      );
      // The card shows the base prices of both linked definitions.
      await expect(
        block.locator('[data-slot="collapsible"]').filter({
          hasText: definition.title,
        }),
      ).toContainText(inr(225));
      await submitAndExpectSuccess(page);
    });

    await test.step("The open account has one charge item per definition", async () => {
      const panel = await gotoAccountTab(
        page,
        facilityId,
        account.id,
        "charge_items",
      );
      await expect(chargeItemRow(panel, kept.title)).toContainText(inr(150));
      await expect(chargeItemRow(panel, retired.title)).toContainText(inr(75));

      const items = await listChargeItems(facilityId, account.id);
      expect(
        items
          .map((item) => ({
            definition: item.charge_item_definition?.slug,
            total: Number(item.total_price),
            status: item.status,
            resource: item.service_resource,
          }))
          .sort((a, b) => b.total - a.total),
      ).toEqual([
        {
          definition: kept.slug,
          total: 150,
          status: "billable",
          resource: "service_request",
        },
        {
          definition: retired.slug,
          total: 75,
          status: "billable",
          resource: "service_request",
        },
      ]);
      expect((await listAccounts(patientId)).map(({ id }) => id)).toEqual([
        account.id,
      ]);
    });
  });

  test("a patient without an open account gets one named after the patient and date", async ({
    page,
  }) => {
    const [fee] = await seedPricedDefinitions("E2E New account fee", ["60"]);
    const definition = await seedOrderable(
      `E2E First order ${faker.string.alphanumeric(8)}`,
      [fee],
    );
    const patientId = await createTestPatient("Order account");
    const { name: patientName } = await apiRequest<{ name: string }>(
      "GET",
      `/api/v1/patient/${patientId}/`,
    );
    const encounterId = await createTestEncounter(facilityId, patientId);
    expect(await listAccounts(patientId)).toEqual([]);

    // The backend names the account with the UTC date of the order.
    const dayBefore = new Date().toISOString().slice(0, 10);
    await pickActivityDefinitions(page, patientId, encounterId, [
      definition.title,
    ]);
    await submitAndExpectSuccess(page);
    const dayAfter = new Date().toISOString().slice(0, 10);

    const accounts = await listAccounts(patientId);
    expect(accounts).toHaveLength(1);
    expect([
      `${patientName} ${dayBefore}`,
      `${patientName} ${dayAfter}`,
    ]).toContain(accounts[0].name);

    await openAccountListForPatient(page, facilityId, {
      id: patientId,
      name: patientName,
    });
    await expect(accountListRow(page, accounts[0].name)).toBeVisible();
    const panel = await gotoAccountTab(
      page,
      facilityId,
      accounts[0].id,
      "charge_items",
    );
    await expect(chargeItemRow(panel, fee.title)).toContainText(inr(60));
  });

  test("a negative base price blocks the order and saves nothing", async ({
    page,
  }) => {
    const [negative] = await seedPricedDefinitions("E2E Negative fee", ["-10"]);
    const definition = await seedOrderable(
      `E2E Negative order ${faker.string.alphanumeric(8)}`,
      [negative],
    );
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Order negative",
    );
    const encounterId = await createTestEncounter(facilityId, patientId);

    await pickActivityDefinitions(page, patientId, encounterId, [
      definition.title,
    ]);
    await submitForm(page);
    await expectToast(page, "Failed to submit questionnaire");
    await expect(
      page.getByText("Total price is less than 0").first(),
    ).toBeVisible();
    // Still on the form, with the order in it.
    await expect(page).toHaveURL(/\/questionnaire\//);
    await expect(
      questionBlock(page, "Service Request")
        .locator('[data-slot="collapsible"]')
        .filter({ hasText: definition.title }),
    ).toBeVisible();

    expect(await listServiceRequests(encounterId)).toEqual([]);
    expect(await listChargeItems(facilityId, account.id)).toEqual([]);
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/service_requests`,
    );
    await expect(page.getByText(definition.title)).toHaveCount(0);
  });

  test("the card is pre-filled from the definition and Apply to All sets one requester", async ({
    page,
  }) => {
    const [fee] = await seedPricedDefinitions("E2E Prefill fee", ["40"]);
    const labId = await locationIdByName(facilityId);
    const token = faker.string.alphanumeric(8);
    const withSite = await seedOrderable(
      `E2E Prefilled order ${token}`,
      [fee],
      {
        bodySite: FIXTURE_BODY_SITE,
        locations: [labId],
      },
    );
    const plain = await seedOrderable(`E2E Plain order ${token}`, []);
    const patientId = await createTestPatient("Order prefill");
    const encounterId = await createTestEncounter(facilityId, patientId);
    const doctor = await apiRequest<{ first_name: string; last_name: string }>(
      "GET",
      "/api/v1/users/care-doctor/",
    );
    const doctorName = `${doctor.first_name} ${doctor.last_name}`;

    const block = await pickActivityDefinitions(page, patientId, encounterId, [
      withSite.title,
      plain.title,
    ]);
    const card = (title: string) =>
      block.locator('[data-slot="collapsible"]').filter({ hasText: title });

    await test.step("The card copies the definition: Routine, body site, me as requester", async () => {
      await expect(card(withSite.title)).toContainText("Admin User");
      await expect(card(plain.title)).toContainText("Admin User");
      await card(withSite.title)
        .locator('[data-slot="collapsible-trigger"]')
        .click();
      await expect(
        card(withSite.title).getByRole("radio", { name: "Routine" }),
      ).toBeChecked();
      await expect(card(withSite.title)).toContainText(
        FIXTURE_BODY_SITE.display,
      );
    });

    await test.step("Apply to All sets the requester on both cards", async () => {
      await selectFromCommand(
        page,
        block.getByRole("button", { name: "Apply to All" }),
        { search: "care-doctor" },
      );
      await expect(card(withSite.title)).toContainText(doctorName);
      await expect(card(plain.title)).toContainText(doctorName);
      await expect(block).not.toContainText("Admin User");
    });

    await test.step("The saved orders keep the copied values", async () => {
      await submitAndExpectSuccess(page);
      const requests = await listServiceRequests(encounterId);
      const byTitle = Object.fromEntries(requests.map((r) => [r.title, r]));
      expect(Object.keys(byTitle).sort()).toEqual(
        [withSite.title, plain.title].sort(),
      );
      for (const request of requests) {
        expect(request.priority).toBe("routine");
        expect(request.requester?.username).toBe("care-doctor");
      }
      expect(byTitle[withSite.title].body_site?.code).toBe(
        FIXTURE_BODY_SITE.code,
      );
      const retrieved = await apiRequest<ServiceRequestRead>(
        "GET",
        `/api/v1/facility/${facilityId}/service_request/${byTitle[withSite.title].id}/`,
      );
      expect(retrieved.locations.map(({ id }) => id)).toEqual([labId]);
      expect(byTitle[plain.title].body_site).toBeNull();
    });
  });
});
