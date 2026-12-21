import { faker } from "@faker-js/faker";
import { expect, test, type APIResponse } from "@playwright/test";
import { SEEDED_MEDICINES } from "tests/helper/inventory";
import { findSeededMedicine } from "tests/helper/medication";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Kept independent of src types: the spec states the API contract it relies on.
interface ProductRead {
  id: string;
  product_knowledge: { slug: string; name: string };
  charge_item_definition?: { slug: string } | null;
}

interface ProductKnowledgeRead {
  id: string;
  slug: string;
  name: string;
  product_type: string;
  base_unit: unknown;
  definitional?: unknown;
  category?: { slug: string } | null;
}

async function responseData<T>(response: APIResponse): Promise<T> {
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

const purchaseTag = (date: Date) =>
  date.toISOString().slice(0, 10).replaceAll("-", "");

test("auto-selects the earliest purchased lot when lots share an expiry date", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const apiUrl = getApiUrl();
  const headers = getApiHeaders();
  const suffix = faker.string.alphanumeric(8).toUpperCase();
  const medicineName = `Lot Order ${suffix}`;
  const sharedExpiry = "2031-06-30";

  // Lots are named with their purchase date so the expected order is readable
  // in the UI. Received in this order, so `created_date` follows purchase order.
  const today = new Date();
  const olderPurchase = new Date(today.getTime() - 60 * 24 * 60 * 60 * 1000);
  const olderLot = `LOT-${suffix}-PUR-${purchaseTag(olderPurchase)}`;
  const newerLot = `LOT-${suffix}-PUR-${purchaseTag(today)}-B`;

  const { pharmacyId, knowledge } =
    await test.step("Seed a medicine with two same-expiry lots in the Pharmacy", async () => {
      const locations = await responseData<{
        results: { id: string; name: string }[];
      }>(
        await page.request.get(
          `${apiUrl}/api/v1/facility/${facilityId}/location/?mode=kind&limit=100`,
          { headers },
        ),
      );
      const pharmacy = locations.results.find(
        ({ name }) => name === "Pharmacy",
      );
      expect(pharmacy, "The test facility must have a Pharmacy").toBeDefined();

      // Filtered by the medicine: specs add products, which can push the
      // fixture's past the first page.
      const paracetamol = await findSeededMedicine(
        SEEDED_MEDICINES.paracetamol,
        facilityId,
      );
      const products = await responseData<{ results: ProductRead[] }>(
        await page.request.get(
          `${apiUrl}/api/v1/facility/${facilityId}/product/?product_knowledge=${encodeURIComponent(paracetamol.slug)}&ordering=created_date&limit=100`,
          { headers },
        ),
      );
      const reference = products.results.find(
        ({ product_knowledge, charge_item_definition }) =>
          SEEDED_MEDICINES.paracetamol.name.test(product_knowledge.name) &&
          charge_item_definition,
      );
      expect(
        reference,
        "The test facility must have a priced Paracetamol product",
      ).toBeDefined();
      const referenceKnowledge = await responseData<ProductKnowledgeRead>(
        await page.request.get(
          `${apiUrl}/api/v1/product_knowledge/${reference!.product_knowledge.slug}/`,
          { headers },
        ),
      );

      // A fresh medicine, so no other lots can take part in the ordering.
      const knowledge = await responseData<ProductKnowledgeRead>(
        await page.request.post(`${apiUrl}/api/v1/product_knowledge/`, {
          headers,
          data: {
            status: "active",
            product_type: referenceKnowledge.product_type,
            name: medicineName,
            slug_value: faker.string.uuid(),
            facility: facilityId,
            category: referenceKnowledge.category?.slug,
            base_unit: referenceKnowledge.base_unit,
            definitional: referenceKnowledge.definitional ?? null,
            names: [],
            storage_guidelines: [],
          },
        }),
      );

      const supplier = await responseData<{ id: string }>(
        await page.request.post(`${apiUrl}/api/v1/organization/`, {
          headers,
          data: {
            name: `Lot order supplier ${suffix}`,
            org_type: "product_supplier",
          },
        }),
      );
      const order = await responseData<{ id: string }>(
        await page.request.post(
          `${apiUrl}/api/v1/facility/${facilityId}/order/delivery/`,
          {
            headers,
            data: {
              name: `Lot order delivery ${suffix}`,
              status: "draft",
              supplier: supplier.id,
              destination: pharmacy!.id,
              extensions: {},
            },
          },
        ),
      );

      for (const lotNumber of [olderLot, newerLot]) {
        const product = await responseData<{ id: string }>(
          await page.request.post(
            `${apiUrl}/api/v1/facility/${facilityId}/product/`,
            {
              headers,
              data: {
                status: "active",
                product_knowledge: knowledge.slug,
                charge_item_definition: reference!.charge_item_definition!.slug,
                batch: { lot_number: lotNumber },
                expiration_date: sharedExpiry,
                extensions: {},
              },
            },
          ),
        );
        // A completed delivery on an external order adds the stock directly.
        await responseData(
          await page.request.post(`${apiUrl}/api/v1/supply_delivery/`, {
            headers,
            data: {
              status: "completed",
              supplied_item_type: "product",
              supplied_item_condition: "normal",
              supplied_item: product.id,
              supplied_item_pack_quantity: 1,
              supplied_item_pack_size: 5,
              supplied_item_quantity: "5",
              order: order.id,
              extensions: {},
            },
          }),
        );
      }

      return { pharmacyId: pharmacy!.id, knowledge };
    });

  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  await page.goto(
    `/facility/${facilityId}/locations/${pharmacyId}/medication_requests/patient/${patientId}/bill/dispense/${encounterId}`,
  );

  const sheet = page.getByRole("dialog");

  await test.step("Add the medicine and capture the lot query", async () => {
    const lotQuery = page.waitForRequest(
      (request) =>
        request.method() === "GET" &&
        request.url().includes(`/location/${pharmacyId}/product/`) &&
        new URL(request.url()).searchParams.get("product_knowledge") ===
          knowledge.id,
    );
    await page
      .getByRole("combobox")
      .filter({ hasText: "Add Medication" })
      .click();
    await page
      .getByRole("option", { name: "Medications", exact: true })
      .click();
    await page.getByRole("option", { name: medicineName, exact: true }).click();

    // Lots sharing an expiry fall back to the oldest received first.
    const ordering = new URL((await lotQuery).url()).searchParams.get(
      "ordering",
    );
    expect(ordering).toBe("product__expiration_date,created_date");
  });

  await test.step("The earliest purchased lot is auto-selected", async () => {
    await expect(sheet.getByRole("spinbutton").first()).toHaveValue("1");
    // Auto-selected lots fade in character by character, so the button's
    // accessible name is spaced out; the label's title holds the lot number.
    const selectedLot = sheet.locator(`[title="${olderLot}"]`);
    await expect(selectedLot).toBeVisible();
    await expect(sheet.locator(`[title="${newerLot}"]`)).toHaveCount(0);
  });

  await test.step("The lot list shows the earliest purchase first", async () => {
    await sheet.locator(`[title="${olderLot}"]`).click();
    const rows = page.getByRole("row").filter({ hasText: `LOT-${suffix}-` });
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText(`#${olderLot}`);
    await expect(rows.nth(1)).toContainText(`#${newerLot}`);
  });
});
