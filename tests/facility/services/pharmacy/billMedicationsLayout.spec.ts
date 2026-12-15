import { faker } from "@faker-js/faker";
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { createAccount } from "tests/helper/billing";
import { SEEDED_MEDICINES, type SeededMedicine } from "tests/helper/inventory";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** Sets up a new encounter whose bill opens in the seeded Pharmacy */
async function setUpBill(page: Page, request: APIRequestContext) {
  const facilityId = getFacilityId();
  const locationsResponse = await request.get(
    `${getApiUrl()}/api/v1/facility/${facilityId}/location/?mode=kind&limit=100`,
    { headers: getApiHeaders() },
  );
  expect(locationsResponse.ok()).toBe(true);
  const locations = (await locationsResponse.json()) as {
    results: { id: string; name: string }[];
  };
  const pharmacy = locations.results.find(
    (location) => location.name === "Pharmacy",
  );
  expect(pharmacy, "The seeded facility must have a Pharmacy").toBeDefined();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const billUrl = `/facility/${facilityId}/locations/${pharmacy!.id}/medication_requests/patient/${patientId}/bill`;
  return {
    facilityId,
    pharmacyId: pharmacy!.id,
    patientId,
    encounterId,
    openDispense: () => page.goto(`${billUrl}/dispense/${encounterId}`),
    openPrescription: (prescriptionId: string) =>
      page.goto(`${billUrl}/prescriptions/${prescriptionId}`),
  };
}

/**
 * Prescribes one tablet a day of a seeded medicine, which the bill
 * auto-selects a lot for, and returns the prescription's id
 */
async function prescribe(
  request: APIRequestContext,
  bill: { facilityId: string; patientId: string; encounterId: string },
  medicine: SeededMedicine,
) {
  const headers = getApiHeaders();
  const productsResponse = await request.get(
    `${getApiUrl()}/api/v1/product_knowledge/`,
    {
      headers,
      // include_instance also lists products shared by all facilities
      params: {
        facility: bill.facilityId,
        include_instance: true,
        name: medicine.search,
      },
    },
  );
  expect(productsResponse.ok()).toBe(true);
  const products = (await productsResponse.json()) as {
    results: { id: string; name: string }[];
  };
  const product = products.results.find((p) => medicine.name.test(p.name));
  expect(
    product,
    `The seeded facility must have ${medicine.search}`,
  ).toBeDefined();

  const response = await request.post(
    `${getApiUrl()}/api/v1/patient/${bill.patientId}/medication/request/upsert/`,
    {
      headers,
      data: {
        datapoints: [
          {
            status: "active",
            intent: "order",
            category: "outpatient",
            priority: "routine",
            do_not_perform: false,
            requested_product: product!.id,
            authored_on: new Date().toISOString(),
            encounter: bill.encounterId,
            dosage_instruction: [
              {
                as_needed_boolean: false,
                timing: {
                  code: {
                    code: "QD",
                    system:
                      "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                    display: "Once a day",
                  },
                  repeat: {
                    frequency: 1,
                    period: 1,
                    period_unit: "d",
                    bounds_duration: { value: 1, unit: "d" },
                  },
                },
                dose_and_rate: {
                  type: "ordered",
                  dose_quantity: {
                    value: 1,
                    unit: {
                      code: "{tbl}",
                      system: "http://unitsofmeasure.org",
                      display: "tablets",
                    },
                  },
                },
              },
            ],
            create_prescription: {
              status: "active",
              alternate_identifier: `${bill.encounterId}-${faker.string.uuid()}`,
            },
          },
        ],
      },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
  const [created] = (await response.json()) as {
    prescription: { id: string };
  }[];
  return created.prescription.id;
}

/** Picks a medicine in Add Medication and returns the sheet */
async function pickMedication(page: Page, name: string | RegExp) {
  await page
    .getByRole("combobox")
    .filter({ hasText: "Add Medication" })
    .click();
  await page.getByRole("option", { name: "Medications", exact: true }).click();
  await page.getByRole("option", { name, exact: true }).click();
  return page.getByRole("dialog");
}

/**
 * Edits the JSON of matching API responses and passes any other response
 * through unchanged. The page cancels superseded requests (e.g. earlier
 * searches), so fetching or answering those can fail; they need no answer.
 */
async function rewriteResponses<T>(
  page: Page,
  matches: (url: URL) => boolean,
  edit: (body: T) => void,
) {
  await page.route(matches, async (route) => {
    const response = await route.fetch().catch(() => null);
    if (!response) {
      await route.abort().catch(() => {});
      return;
    }
    const body = response.ok()
      ? ((await response.json().catch(() => null)) as T | null)
      : null;
    if (body) edit(body);
    await route
      .fulfill(body ? { response, json: body } : { response })
      .catch(() => {});
  });
}

/** Gives every lot in the pharmacy's stock the same lot number */
async function useLotNumber(page: Page, pharmacyId: string, lot: string) {
  await rewriteResponses<{
    results: { product: { batch?: { lot_number?: string } } }[];
  }>(
    page,
    (url) =>
      url.pathname.endsWith(`/location/${pharmacyId}/product/`) &&
      url.searchParams.has("product_knowledge"),
    (body) => {
      for (const item of body.results) {
        item.product.batch = { ...item.product.batch, lot_number: lot };
      }
    },
  );
}

async function expectToFitInside(inner: Locator, outer: Locator) {
  const innerBox = await inner.boundingBox();
  const outerBox = await outer.boundingBox();
  expect(innerBox).not.toBeNull();
  expect(outerBox).not.toBeNull();
  // 1px of slack for sub-pixel rounding
  expect(innerBox!.x).toBeGreaterThanOrEqual(outerBox!.x - 1);
  expect(innerBox!.y).toBeGreaterThanOrEqual(outerBox!.y - 1);
  expect(innerBox!.x + innerBox!.width).toBeLessThanOrEqual(
    outerBox!.x + outerBox!.width + 1,
  );
  expect(innerBox!.y + innerBox!.height).toBeLessThanOrEqual(
    outerBox!.y + outerBox!.height + 1,
  );
}

/** Checks that a lot number fits inside the lot picker showing it */
async function expectLotToFit(scope: Page | Locator, page: Page, lot: string) {
  const lotText = scope.getByTitle(lot);
  await expect(lotText).toBeVisible();
  await expectToFitInside(
    lotText,
    scope.getByRole("button").filter({ has: page.getByTitle(lot) }),
  );
  // Truncated to one line, not wrapped onto several
  const lines = await lotText.evaluate((element) =>
    Math.round(
      element.getBoundingClientRect().height /
        parseFloat(getComputedStyle(element).lineHeight),
    ),
  );
  expect(lines).toBe(1);
}

// One unbroken lot number, as some suppliers print them
const longLotNumber = () =>
  faker.string.alphanumeric({ length: 43, casing: "upper" });

test.describe("Bill Medications layout", () => {
  test("a prescription's auto-selected lot with a long number stays inside the lot picker", async ({
    page,
    request,
  }) => {
    const longLot = longLotNumber();
    const bill = await setUpBill(page, request);

    await test.step("Prescribe Paracetamol, whose stock has a long lot number", async () => {
      const prescriptionId = await prescribe(
        request,
        bill,
        SEEDED_MEDICINES.paracetamol,
      );
      // Without an account, billing a prescription asks to create one first
      await createAccount(bill.facilityId, bill.patientId, {
        name: `Account ${faker.string.alphanumeric(8)}`,
      });
      await useLotNumber(page, bill.pharmacyId, longLot);
      await bill.openPrescription(prescriptionId);
    });

    await test.step("The auto-selected lot stays on one line", async () => {
      // Auto-selected lots fade in character by character (FadeInText)
      await expectLotToFit(page, page, longLot);
    });
  });

  test("a long lot number stays inside the lot picker in Add Medication", async ({
    page,
    request,
  }) => {
    const longLot = longLotNumber();
    const bill = await setUpBill(page, request);

    await test.step("Give the pharmacy's stock a long lot number", async () => {
      await useLotNumber(page, bill.pharmacyId, longLot);
      await bill.openDispense();
    });

    await test.step("The auto-selected lot stays on one line", async () => {
      const sheet = await pickMedication(
        page,
        SEEDED_MEDICINES.paracetamol.name,
      );
      await expectLotToFit(sheet, page, longLot);
      // The lot's quantity box sits beside it, inside the sheet
      await expectToFitInside(sheet.getByRole("spinbutton"), sheet);
      await sheet.getByRole("button", { name: /^Add Medication/ }).click();
      await expect(sheet).toHaveCount(0);
    });

    await test.step("The added lot stays on one line", async () => {
      // Lots added from the sheet are no longer auto-selected: plain text
      await expectLotToFit(page, page, longLot);
    });
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test("the footer's total and buttons fit the screen", async ({
      page,
      request,
    }) => {
      const bill = await setUpBill(page, request);

      await test.step("Open Bill Medications", async () => {
        await bill.openDispense();
      });

      await test.step("The footer's buttons are on screen", async () => {
        const billSelected = page.getByRole("button", {
          name: /^Bill Selected/,
        });
        await expect(billSelected).toBeInViewport({ ratio: 1 });
        await expect(
          billSelected
            .locator("..")
            .getByRole("button", { name: "Cancel", exact: true }),
        ).toBeInViewport({ ratio: 1 });
      });

      await test.step("The total's note is readable", async () => {
        // It used to be squeezed into a column a word or two wide
        const note = page.getByText(
          "(Final amount is calculated after invoice generation)",
        );
        await expect(note).toBeVisible();
        const noteBox = await note.boundingBox();
        expect(noteBox).not.toBeNull();
        expect(noteBox!.width).toBeGreaterThan(375 / 2);
      });
    });
  });

  test.describe("on a phone held sideways", () => {
    // Short enough that the bill is taller than the screen and scrolls
    test.use({ viewport: { width: 667, height: 375 } });

    test("the end of the page scrolls clear of the footer", async ({
      page,
      request,
    }) => {
      const bill = await setUpBill(page, request);

      await test.step("Open Bill Medications", async () => {
        await bill.openDispense();
      });

      await test.step("Scroll to the end and find the last control uncovered", async () => {
        const addMedication = page
          .getByRole("combobox")
          .filter({ hasText: "Add Medication" });
        await expect(addMedication).toBeVisible();
        await addMedication.evaluate((element) => {
          let scroller = element.parentElement;
          while (
            scroller &&
            !(
              scroller.scrollHeight > scroller.clientHeight &&
              /auto|scroll/.test(getComputedStyle(scroller).overflowY)
            )
          ) {
            scroller = scroller.parentElement;
          }
          (scroller ?? document.scrollingElement)?.scrollTo({
            top: Number.MAX_SAFE_INTEGER,
            behavior: "instant",
          });
        });
        // The footer is fixed, so it covers whatever the page can't scroll
        // past it: the bottom edge of the last control must not be covered
        await expect
          .poll(() =>
            addMedication.evaluate((element) => {
              const { left, width, bottom } = element.getBoundingClientRect();
              return element.contains(
                document.elementFromPoint(left + width / 2, bottom - 2),
              );
            }),
          )
          .toBe(true);
      });
    });
  });

  test.describe("on a small phone", () => {
    test.use({ viewport: { width: 320, height: 568 } });

    test("the lot's quantity box keeps its width in Add Medication", async ({
      page,
      request,
    }) => {
      const longLot = longLotNumber();
      const bill = await setUpBill(page, request);

      await test.step("Give the pharmacy's stock a long lot number", async () => {
        await useLotNumber(page, bill.pharmacyId, longLot);
        await bill.openDispense();
      });

      await test.step("The lot picker gives way to the quantity box", async () => {
        const sheet = await pickMedication(
          page,
          SEEDED_MEDICINES.paracetamol.name,
        );
        const quantity = sheet.getByRole("spinbutton");
        // The lots are at the end of the sheet, below what a phone shows
        await quantity.scrollIntoViewIfNeeded();
        await expectLotToFit(sheet, page, longLot);
        await expectToFitInside(quantity, sheet);
        // It used to be squeezed too narrow to show the quantity
        const quantityBox = await quantity.boundingBox();
        expect(quantityBox!.width).toBeGreaterThanOrEqual(96);
      });
    });
  });

  test("the substitution sheet wraps a long medicine name", async ({
    page,
    request,
  }) => {
    const longName = `Paracetamol 650 mg ${faker.string.alphanumeric({
      length: 60,
      casing: "upper",
    })} Extended Release Film-Coated Tablet`;
    const bill = await setUpBill(page, request);

    await test.step("Give Paracetamol a long name", async () => {
      await rewriteResponses<{ results?: { name: string }[] }>(
        page,
        (url) => url.pathname === "/api/v1/product_knowledge/",
        (body) => {
          for (const item of body.results ?? []) {
            if (SEEDED_MEDICINES.paracetamol.name.test(item.name))
              item.name = longName;
          }
        },
      );
      await bill.openDispense();
    });

    await test.step("Add it to the bill", async () => {
      const sheet = await pickMedication(page, longName);
      await expect(sheet.getByRole("spinbutton")).toHaveValue("1");
      await sheet.getByRole("button", { name: /^Add Medication/ }).click();
      await expect(sheet).toHaveCount(0);
    });

    await test.step("The name stays inside the sheet", async () => {
      await page.getByRole("button", { name: "Sub.", exact: true }).click();
      const sheet = page.getByRole("dialog");
      const name = sheet.getByText(longName, { exact: true });
      await expect(name).toBeVisible();
      await expectToFitInside(name, sheet);
      // The badge clips what overflows it, so the name must wrap, not overflow
      const cutOff = await name.evaluate(
        (element) =>
          element.scrollWidth > element.clientWidth ||
          element.scrollHeight > element.clientHeight,
      );
      expect(cutOff, "The medicine name is cut off").toBe(false);
    });
  });
});
