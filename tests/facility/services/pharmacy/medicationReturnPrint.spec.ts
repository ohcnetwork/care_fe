import { faker } from "@faker-js/faker";
import { apiRequest } from "tests/helper/api";
import { setDeliveryOrderStatus } from "tests/helper/inventory";
import { readPrintedText } from "tests/helper/printPdf";
import { createProduct } from "tests/helper/supply";
import { expect, test } from "tests/test";

import {
  createPharmacyPatient,
  type MedicationReturnRead,
  seedMedicine,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

/** One more than the backend's default page size (14). */
const ITEM_COUNT = 15;

test("prints every item of a return with more items than one page of the API", async ({
  page,
}) => {
  test.slow();
  const patient = await createPharmacyPatient();
  const { productKnowledge } = await seedMedicine();

  // One batch per item, so each printed row has its own lot number. Short and
  // without hyphens, so the lot number stays on one line of the table.
  const stamp = faker.string.alphanumeric({ length: 6, casing: "upper" });
  const lotNumbers = Array.from(
    { length: ITEM_COUNT },
    (_, index) => `${stamp}${String(index + 1).padStart(2, "0")}`,
  );
  const productIds = await Promise.all(
    lotNumbers.map((lotNumber) =>
      createProduct({ productKnowledge, lotNumber, price: null }),
    ),
  );

  const medicationReturn = await apiRequest<MedicationReturnRead>(
    "POST",
    `/api/v1/facility/${patient.facilityId}/order/delivery/`,
    {
      name: `Medication Return - ${patient.name}`,
      status: "draft",
      destination: patient.pharmacy.id,
      patient: patient.id,
      extensions: {},
    },
  );
  await apiRequest("POST", `/api/v1/supply_delivery/upsert/`, {
    datapoints: productIds.map((productId) => ({
      status: "completed",
      supplied_item_type: "product",
      supplied_item_condition: "normal",
      supplied_item: productId,
      supplied_item_quantity: "1",
      order: medicationReturn.id,
      extensions: {},
    })),
  });
  await setDeliveryOrderStatus(
    patient.facilityId,
    medicationReturn.id,
    "completed",
  );

  await page.goto(
    `${patient.pharmacyPath}/medication_return/order/${medicationReturn.id}/print`,
  );
  await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
  await expect(page.getByText("PDF generation failed")).toHaveCount(0);

  const text = await readPrintedText(page);
  expect(lotNumbers.filter((lotNumber) => text.includes(lotNumber))).toEqual(
    lotNumbers,
  );
});
