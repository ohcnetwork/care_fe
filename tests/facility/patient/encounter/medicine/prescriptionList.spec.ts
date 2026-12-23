import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createTagConfig } from "tests/helper/billing";
import { type OrderOptions, prescribeViaApi } from "tests/helper/medication";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  cardDate,
  expectCardNotToContain,
  expectCardToContain,
  fixtureUser,
  loadedPrescriptionCards,
  openMedications,
  prescriptionsPanel,
  RX_MEDICINES,
} from "./prescriptionHelpers";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Prescriptions of an encounter", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
  });

  /** Prescribes in the encounter; orders with the same `rx` share a prescription. */
  function prescribe(
    medicine: (typeof RX_MEDICINES)[keyof typeof RX_MEDICINES],
    options: OrderOptions & { rx?: string; rxNote?: string } = {},
  ) {
    const { rx, rxNote, ...order } = options;
    return prescribeViaApi({
      patientId,
      encounterId,
      medication: medicine,
      ...order,
      ...(rx && { prescription: { alternateIdentifier: rx, note: rxNote } }),
    });
  }

  test("lists each prescription newest first with its prescriber, tags, note and medicines", async ({
    page,
  }) => {
    const doctor = await fixtureUser("care-doctor");
    const admin = await fixtureUser("admin");
    const tag = await createTagConfig(facilityId, {
      resource: "medication_request_prescription",
      display: `E2E Rx tag ${faker.string.alphanumeric(8)}`,
    });
    const rx = `E2E-${faker.string.alphanumeric(12)}`;
    const rxNote = `Review in a week ${faker.string.alphanumeric(6)}`;
    const medicineNote = `After food ${faker.string.alphanumeric(6)}`;
    const older = await prescribe(RX_MEDICINES.senna, {
      requester: doctor.id,
      note: medicineNote,
      rx,
      rxNote,
    });
    await prescribe(RX_MEDICINES.zinc, {
      requester: doctor.id,
      frequency: "BID",
      bounds: { bounds_duration: { value: "5", unit: "d" } },
      rx,
    });
    await apiRequest(
      "POST",
      `/api/v1/patient/${patientId}/medication/prescription/${older.prescriptionId}/set_tags/`,
      { tags: [{ tag: tag.id }] },
    );
    const latest = await prescribe(RX_MEDICINES.doxepin, {
      requester: admin.id,
    });
    // The card shows when the prescription was created.
    const { created_date } = await apiRequest<{ created_date: string }>(
      "GET",
      `/api/v1/patient/${patientId}/medication/prescription/${latest.prescriptionId}/`,
    );

    await openMedications(page, encounterUrl);
    const [newest, oldest] = await loadedPrescriptionCards(page, 2);

    await test.step("The newest prescription comes first", async () => {
      expectCardToContain(
        newest,
        `Prescribed by ${admin.name}`,
        `${cardDate(new Date(created_date))} · `,
        "(1 items)",
        RX_MEDICINES.doxepin.display,
      );
      expectCardNotToContain(newest, RX_MEDICINES.senna.display);
    });

    await test.step("Each card shows its prescriber, tags, note and medicines", async () => {
      expect(oldest).toMatch(
        new RegExp(
          `^Prescribed by ${doctor.name} \\d{2}/\\d{2}/\\d{4} · \\d{2}:\\d{2} [AP]M \\(2 items\\)`,
        ),
      );
      expectCardToContain(
        oldest,
        tag.display,
        `Note ${rxNote}`,
        "Medicine Dose · Schedule · Duration / Instructions",
        `${RX_MEDICINES.senna.display} 1 tablets × QD (Once a day) × 1 day ${medicineNote}`,
        `${RX_MEDICINES.zinc.display} 1 tablets × 1-0-1 (Twice a day) × 5 days`,
      );
      expectCardNotToContain(oldest, RX_MEDICINES.doxepin.display);
    });

    await test.step("Every card can be edited and has more actions", async () => {
      const panel = prescriptionsPanel(page);
      await expect(
        panel.getByRole("link", { name: "Edit", exact: true }),
      ).toHaveCount(2);
      await expect(
        panel.getByRole("button", { name: "More Actions" }),
      ).toHaveCount(2);
    });
  });

  test("an encounter without prescriptions says so", async ({ page }) => {
    await test.step("Open the encounter's medicines", async () => {
      await openMedications(page, encounterUrl);
    });

    await test.step("The panel says there are no prescriptions", async () => {
      const panel = prescriptionsPanel(page);
      await expect(
        panel.getByText("No prescriptions", { exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByText("No medications have been prescribed yet"),
      ).toBeVisible();
      await expect(
        panel.getByPlaceholder("Search", { exact: true }),
      ).toBeDisabled();
      await expect(panel.getByRole("link", { name: "Create" })).toBeVisible();
    });
  });

  test("search finds a medicine on any page; a page holds five prescriptions", async ({
    page,
  }) => {
    // Oldest first, so aspirin's prescription ends up alone on page 2.
    const medicines = [
      RX_MEDICINES.aspirin,
      RX_MEDICINES.senna,
      RX_MEDICINES.zinc,
      RX_MEDICINES.apixaban,
      RX_MEDICINES.doxepin,
      RX_MEDICINES.ibuprofen,
    ];
    for (const medicine of medicines) await prescribe(medicine);

    await openMedications(page, encounterUrl);
    const panel = prescriptionsPanel(page);

    await test.step("Page 1 has the five newest prescriptions", async () => {
      const cards = await loadedPrescriptionCards(page, 5);
      expectCardNotToContain(cards.join(" "), RX_MEDICINES.aspirin.display);
      expectCardToContain(cards[0], RX_MEDICINES.ibuprofen.display);
      await expect(
        page.getByRole("button", { name: "Go to page 2" }),
      ).toBeVisible();
    });

    await test.step("Searching finds the medicine on page 2", async () => {
      await panel.getByPlaceholder("Search", { exact: true }).fill("aspirin");
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(card, RX_MEDICINES.aspirin.display);
      await expect(
        page.getByRole("button", { name: "Go to page 2" }),
      ).toHaveCount(0);
    });

    await test.step("A search without matches says so", async () => {
      await panel.getByPlaceholder("Search", { exact: true }).fill("zzqx");
      await expect(
        panel.getByText("No matches found", { exact: true }),
      ).toBeVisible();
      await expect(panel.getByText("No medications match zzqx")).toBeVisible();
    });

    await test.step("Page 2 holds the oldest prescription", async () => {
      await panel.getByPlaceholder("Search", { exact: true }).fill("");
      await loadedPrescriptionCards(page, 5);
      await page.getByRole("button", { name: "Go to page 2" }).click();
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(card, RX_MEDICINES.aspirin.display);
    });
  });

  test("a search that fails to load says so and can be retried", async ({
    page,
  }) => {
    await prescribe(RX_MEDICINES.senna);

    await test.step("Open the encounter's prescriptions", async () => {
      await openMedications(page, encounterUrl);
      await loadedPrescriptionCards(page, 1);
    });

    const panel = prescriptionsPanel(page);

    // The search reads every order of the encounter; only the Active list
    // asks for medications_only.
    let failing = true;
    await page.route("**/medication/request/?*", async (route) => {
      if (failing && !route.request().url().includes("medications_only")) {
        await route.fulfill({ status: 500, json: { detail: "Server error" } });
      } else {
        await route.fallback();
      }
    });

    await test.step("A search that fails to load says so", async () => {
      await panel.getByPlaceholder("Search", { exact: true }).fill("senna");
      await expect(
        panel.getByText("Could not load the medications", { exact: true }),
      ).toBeVisible();
      await expect(panel.getByText("No matches found")).toHaveCount(0);
    });

    await test.step("Try again shows the matching prescription", async () => {
      failing = false;
      await panel.getByRole("button", { name: "Try again" }).click();
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(card, RX_MEDICINES.senna.display);
    });
  });

  test("entered-in-error medicines stay hidden until shown; other statuses show a badge", async ({
    page,
  }) => {
    const rx = `E2E-${faker.string.alphanumeric(12)}`;
    await prescribe(RX_MEDICINES.senna, { rx });
    await prescribe(RX_MEDICINES.zinc, { rx, status: "entered_in_error" });
    await prescribe(RX_MEDICINES.apixaban, { rx, status: "ended" });
    await prescribe(RX_MEDICINES.doxepin, { rx, status: "on_hold" });

    await openMedications(page, encounterUrl);
    const panel = prescriptionsPanel(page);
    const zinc = panel.getByText(RX_MEDICINES.zinc.display, { exact: true });

    await test.step("The removed medicine is hidden and not counted", async () => {
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(
        card,
        "(3 items)",
        `${RX_MEDICINES.apixaban.display} Ended`,
        `${RX_MEDICINES.doxepin.display} On Hold`,
        RX_MEDICINES.senna.display,
      );
      await expect(zinc).toHaveCount(0);
      await expect(
        panel.getByText(RX_MEDICINES.apixaban.display, { exact: true }),
      ).not.toHaveCSS("text-decoration-line", "line-through");
    });

    await test.step("Search does not find it either", async () => {
      await panel.getByPlaceholder("Search", { exact: true }).fill("zinc");
      await expect(
        panel.getByText("No matches found", { exact: true }),
      ).toBeVisible();
      await panel.getByPlaceholder("Search", { exact: true }).fill("");
      await loadedPrescriptionCards(page, 1);
    });

    await test.step("Show entered in error lists it struck through", async () => {
      await panel.getByRole("button", { name: "More Actions" }).click();
      await page
        .getByRole("menuitem", { name: "Show entered in error (1)" })
        .click();
      await expect(zinc).toBeVisible();
      await expect(zinc).toHaveCSS("text-decoration-line", "line-through");
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(
        card,
        "(4 items)",
        `${RX_MEDICINES.zinc.display} Entered in Error`,
      );
    });

    await test.step("Hide entered in error hides it again", async () => {
      await panel.getByRole("button", { name: "More Actions" }).click();
      await page
        .getByRole("menuitem", { name: "Hide entered in error" })
        .click();
      await expect(zinc).toHaveCount(0);
    });
  });

  test("the Active sub-tab lists the medicines in effect and filters them by status", async ({
    page,
  }) => {
    const doctor = await fixtureUser("care-doctor");
    const authoredOn = new Date();
    await prescribe(RX_MEDICINES.senna, {
      requester: doctor.id,
      authoredOn: authoredOn.toISOString(),
    });
    await prescribe(RX_MEDICINES.zinc, { status: "on_hold" });
    await prescribe(RX_MEDICINES.apixaban, { status: "ended" });
    await prescribe(RX_MEDICINES.doxepin, { status: "entered_in_error" });

    await openMedications(page, encounterUrl);
    await page.getByRole("tab", { name: "Active", exact: true }).click();
    const panel = page.getByRole("tabpanel", { name: "Active" });
    const row = (medicine: { display: string }) =>
      panel.getByRole("row").filter({ hasText: medicine.display });

    await test.step("Active and on-hold medicines show by default", async () => {
      await expect(row(RX_MEDICINES.senna)).toBeVisible();
      // The Prescribed column: the date and the prescriber.
      await expect(
        row(RX_MEDICINES.senna).getByRole("cell", {
          name: `${cardDate(authoredOn)} ${doctor.name}`,
        }),
      ).toBeVisible();
      await expect(
        row(RX_MEDICINES.zinc).getByText("On Hold", { exact: true }),
      ).toBeVisible();
      await expect(row(RX_MEDICINES.apixaban)).toHaveCount(0);
      await expect(row(RX_MEDICINES.doxepin)).toHaveCount(0);
      await expect(panel.getByRole("link", { name: "Print" })).toHaveAttribute(
        "href",
        new RegExp(`/${encounterId}/prescriptions/print$`),
      );
    });

    await test.step("Adding Ended to the status filter shows the ended medicine", async () => {
      await panel.getByRole("button", { name: "Filters 1" }).click();
      await page
        .getByRole("button", { name: "Status Active, On Hold" })
        .click();
      await page.getByRole("menuitemcheckbox", { name: "Ended" }).click();
      await page.getByRole("button", { name: "Done" }).click();
      await expect(
        row(RX_MEDICINES.apixaban).getByText("Ended", { exact: true }),
      ).toBeVisible();
      await expect(row(RX_MEDICINES.senna)).toBeVisible();
      await expect(row(RX_MEDICINES.doxepin)).toHaveCount(0);
    });

    await test.step("Search narrows the list", async () => {
      await panel.getByPlaceholder("Search Medications").fill("zinc");
      await expect(row(RX_MEDICINES.zinc)).toBeVisible();
      await expect(row(RX_MEDICINES.senna)).toHaveCount(0);
      await panel.getByPlaceholder("Search Medications").fill("zzqx");
      await expect(
        panel.getByText("No matches found", { exact: true }),
      ).toBeVisible();
    });
  });

  test("the organization view of an encounter is read-only", async ({
    page,
  }) => {
    await prescribe(RX_MEDICINES.senna);
    const patient = await apiRequest<{ geo_organization: { id: string } }>(
      "GET",
      `/api/v1/patient/${patientId}/`,
    );

    await test.step("Open the encounter from its organization", async () => {
      await page.goto(
        `/organization/${patient.geo_organization.id}/patient/${patientId}/encounter/${encounterId}/medicines`,
      );
    });

    await test.step("The prescriptions are read-only", async () => {
      const panel = prescriptionsPanel(page);
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(card, RX_MEDICINES.senna.display);
      await expect(panel.getByRole("link", { name: "Create" })).toHaveCount(0);
      await expect(panel.getByRole("link", { name: "Edit" })).toHaveCount(0);
      await expect(
        panel.getByRole("link", { name: /Print All Prescriptions/ }),
      ).toHaveCount(0);
      await expect(
        panel.getByRole("button", { name: "More Actions" }),
      ).toHaveCount(0);
    });
  });
});
