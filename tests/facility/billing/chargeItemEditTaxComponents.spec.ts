import { faker } from "@faker-js/faker";
import { createAccount, createChargeItem } from "tests/helper/billing";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Edit Charge Item Tax Components", () => {
  test("saves note on charge item with numeric tax factor and conditions", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const suffix = faker.string.alphanumeric(6);
    const patientId = await createTestPatient("Tax Note");
    const account = await createAccount(facilityId, patientId, {
      name: `Tax Account ${suffix}`,
    });
    const itemTitle = `Fasting Blood Glucose ${suffix}`;
    const chargeItem = await createChargeItem(facilityId, {
      patientId,
      accountId: account.id,
      title: itemTitle,
    });

    await page.route(
      `**/api/v1/facility/${facilityId}/charge_item/*`,
      async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const response = await route.fetch();
        const data = await response.json();
        if (Array.isArray(data.results)) {
          data.results = data.results.map(
            (item: {
              id?: string;
              unit_price_components?: Array<Record<string, unknown>>;
              charge_item_definition?: Record<string, unknown>;
            }) =>
              item.id === chargeItem.id
                ? {
                    ...item,
                    unit_price_components: [
                      ...(item.unit_price_components ?? []),
                      {
                        monetary_component_type: "discount",
                        code: {
                          code: "STAFF",
                          system: "discount",
                          display: "Staff Discount",
                        },
                        factor: "0.125",
                        conditions: [],
                      },
                    ],
                    charge_item_definition: {
                      ...(item.charge_item_definition ?? {}),
                      id: "cid-tax-test",
                      slug: "tax-test",
                      title: itemTitle,
                      status: "active",
                      can_edit_charge_item: true,
                      price_components: [
                        {
                          monetary_component_type: "base",
                          amount: "100.00",
                          conditions: [],
                        },
                        {
                          monetary_component_type: "tax",
                          code: {
                            code: "GST",
                            system: "tax",
                            display: "GST",
                          },
                          factor: 0.125,
                          conditions: [
                            {
                              metric: "patient_gender",
                              operation: "equality",
                              value: "male",
                            },
                          ],
                        },
                      ],
                    },
                  }
                : item,
          );
        }
        await route.fulfill({ response, json: data });
      },
    );

    await page.goto(
      `/facility/${facilityId}/billing/account/${account.id}/charge_items`,
    );

    const row = page.getByRole("row", { name: itemTitle }).first();
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "More Actions" }).click();
    await page.getByRole("menuitem", { name: "Edit" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    const note = "Sample test note";
    await dialog.getByRole("button", { name: "Note" }).first().click();
    await page.getByPlaceholder("Add notes").fill(note);
    await page.keyboard.press("Escape");

    const upsertRequestPromise = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        request
          .url()
          .includes(`/api/v1/facility/${facilityId}/charge_item/upsert/`),
    );
    await dialog.getByRole("button", { name: /save/i }).click();

    const upsertRequest = await upsertRequestPromise;
    const payload = upsertRequest.postDataJSON() as {
      datapoints: Array<{
        id: string;
        note: string;
        unit_price_components: Array<Record<string, unknown>>;
      }>;
    };
    const updatedItem = payload.datapoints.find(
      (item) => item.id === chargeItem.id,
    );
    expect(updatedItem).toBeDefined();
    expect(updatedItem?.note).toBe(note);
    expect(updatedItem?.unit_price_components).toContainEqual(
      expect.objectContaining({
        monetary_component_type: "tax",
        code: { code: "GST", system: "tax", display: "GST" },
        factor: "0.125",
        conditions: [
          expect.objectContaining({
            metric: "patient_gender",
            operation: "equality",
            value: "male",
          }),
        ],
      }),
    );
    expect(updatedItem?.unit_price_components).toContainEqual(
      expect.objectContaining({
        monetary_component_type: "discount",
        code: {
          code: "STAFF",
          system: "discount",
          display: "Staff Discount",
        },
        factor: "0.125",
      }),
    );

    await expectToast(page, "Invoice updated successfully");
    await expect(dialog).toBeHidden();
  });
});
