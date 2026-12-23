import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { addDays, set, subDays } from "date-fns";
import {
  consentCardDateTime,
  consentCards,
  consentCardValue,
  consentDetailDateTime,
  consentDetailValue,
  type ConsentEncounter,
  createConsentEncounter,
  createTestConsent,
  goToConsentsTab,
  openConsentDetail,
} from "tests/helper/consent";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Update a consent: the Edit Consent form changes only the status and the
 * note. Saving sends the saved category, decision, date and period again, so
 * they must not change.
 */

/** A whole-minute time `days` from now, so the UI and the API agree exactly. */
function at(days: number, hours: number, minutes: number) {
  const base =
    days < 0 ? subDays(new Date(), -days) : addDays(new Date(), days);
  return set(base, { hours, minutes, seconds: 0, milliseconds: 0 });
}

interface SeededConsent {
  encounter: ConsentEncounter;
  consentId: string;
  given: Date;
  validFrom: Date;
  validUntil: Date;
  note: string;
}

/** A Denied Research consent with a note and a full validity period. */
async function seedConsent(): Promise<SeededConsent> {
  const encounter = await createConsentEncounter("Consent Update");
  const given = at(-5, 15, 30);
  const validFrom = at(-4, 9, 15);
  const validUntil = at(30, 18, 45);
  const note = `Seeded note ${faker.string.alphanumeric(8)}`;
  const consentId = await createTestConsent(encounter, {
    category: "research",
    decision: "deny",
    date: given.toISOString(),
    period: { start: validFrom.toISOString(), end: validUntil.toISOString() },
    note,
  });
  return { encounter, consentId, given, validFrom, validUntil, note };
}

interface ConsentRead {
  status: string;
  category: string;
  decision: string;
  date: string;
  period: { start?: string | null; end?: string | null };
  note?: string | null;
}

function getConsent({ encounter, consentId }: SeededConsent) {
  return apiRequest<ConsentRead>(
    `/api/v1/patient/${encounter.patientId}/consent/${consentId}/`,
  );
}

function editSheet(page: Page) {
  return page.getByRole("dialog", { name: "Edit Consent" });
}

async function openEditSheet(page: Page) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(editSheet(page)).toBeVisible();
}

/** Choose a status in the open Edit Consent form. */
async function chooseStatus(page: Page, status: string) {
  await editSheet(page).getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: status, exact: true }).click();
  await expect(
    editSheet(page).getByRole("combobox", { name: "Status" }),
  ).toHaveText(status);
}

/** Save the Edit Consent form and wait for the update to land. */
async function saveEdit(page: Page, seeded: SeededConsent) {
  const updated = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      new URL(response.url()).pathname ===
        `/api/v1/patient/${seeded.encounter.patientId}/consent/${seeded.consentId}/`,
  );
  await editSheet(page).getByRole("button", { name: "Save" }).click();
  expect((await updated).status()).toBe(200);
  await expectToast(page, "Consent updated successfully");
  await expect(editSheet(page)).toBeHidden();
}

/** The Consent Details card shows the seeded values and this status. */
async function expectDetails(
  page: Page,
  seeded: SeededConsent,
  status: string,
) {
  await expect(consentDetailValue(page, "Status")).toHaveText(status);
  await expect(consentDetailValue(page, "Category")).toHaveText("Research");
  await expect(consentDetailValue(page, "Decision")).toHaveText("Denied");
  await expect(consentDetailValue(page, "Consent Given On")).toHaveText(
    consentDetailDateTime(seeded.given),
  );
  await expect(consentDetailValue(page, "Valid Period")).toHaveText(
    `${consentDetailDateTime(seeded.validFrom)} - ${consentDetailDateTime(seeded.validUntil)}`,
  );
  await expect(page.getByText(seeded.note)).toBeVisible();
}

/** The only card on the Consents tab shows the seeded values and this status. */
async function expectCard(page: Page, seeded: SeededConsent, status: string) {
  const card = consentCards(page);
  await expect(card).toHaveCount(1);
  await expect(card.getByText(status, { exact: true })).toBeVisible();
  await expect(card.getByText("RESEARCH", { exact: true })).toBeVisible();
  await expect(card.getByText("Denied", { exact: true })).toBeVisible();
  await expect(consentCardValue(card, "Consent Given On")).toHaveText(
    consentCardDateTime(seeded.given),
  );
  await expect(consentCardValue(card, "Valid Period")).toHaveText(
    `${consentCardDateTime(seeded.validFrom)} - ${consentCardDateTime(seeded.validUntil)}`,
  );
}

/** The saved consent keeps the seeded category, decision, date and period. */
async function expectSavedFieldsKept(seeded: SeededConsent, status: string) {
  const saved = await getConsent(seeded);
  expect(saved.status).toBe(status);
  expect(saved.category).toBe("research");
  expect(saved.decision).toBe("deny");
  expect(new Date(saved.date).getTime()).toBe(seeded.given.getTime());
  expect(new Date(saved.period.start ?? "").getTime()).toBe(
    seeded.validFrom.getTime(),
  );
  expect(new Date(saved.period.end ?? "").getTime()).toBe(
    seeded.validUntil.getTime(),
  );
  expect(saved.note).toBe(seeded.note);
}

test.describe("Update a consent", () => {
  test("Entered in Error keeps category, decision and dates, stays listed and can be reverted", async ({
    page,
  }) => {
    const seeded = await seedConsent();

    await test.step("The card and the details show the seeded consent", async () => {
      await goToConsentsTab(page, seeded.encounter.consentsUrl);
      await expectCard(page, seeded, "Active");
      await openConsentDetail(page);
      await expectDetails(page, seeded, "Active");
    });

    await test.step("Edit Consent opens with the current status and note", async () => {
      await openEditSheet(page);
      const sheet = editSheet(page);
      await expect(sheet.getByRole("combobox", { name: "Status" })).toHaveText(
        "Active",
      );
      await expect(sheet.getByLabel("Note", { exact: true })).toHaveValue(
        seeded.note,
      );
    });

    await test.step("Mark the consent as Entered in Error", async () => {
      await chooseStatus(page, "Entered in Error");
      await saveEdit(page, seeded);
    });

    await test.step("Only the status changed, on the page and on the server", async () => {
      await expectDetails(page, seeded, "Entered in Error");
      await expectSavedFieldsKept(seeded, "entered_in_error");
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Consent Details" }),
      ).toBeVisible();
      await expectDetails(page, seeded, "Entered in Error");
    });

    await test.step("Back on the Consents tab, the card stays listed with its badge", async () => {
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Add Consent", exact: true }),
      ).toBeVisible();
      await expectCard(page, seeded, "Entered in Error");
    });

    await test.step("Change the status back to Active", async () => {
      await openConsentDetail(page);
      await openEditSheet(page);
      await expect(
        editSheet(page).getByRole("combobox", { name: "Status" }),
      ).toHaveText("Entered in Error");
      await chooseStatus(page, "Active");
      await saveEdit(page, seeded);
      await expectDetails(page, seeded, "Active");
      await expectSavedFieldsKept(seeded, "active");
    });

    await test.step("The card shows Active again", async () => {
      await goToConsentsTab(page, seeded.encounter.consentsUrl);
      await expectCard(page, seeded, "Active");
    });
  });

  test("Cancel discards the changed status and note", async ({ page }) => {
    const seeded = await seedConsent();
    const changedNote = `Discarded note ${faker.string.alphanumeric(8)}`;
    const updates: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "PUT" &&
        request.url().includes(`/consent/${seeded.consentId}/`)
      ) {
        updates.push(request.url());
      }
    });

    await test.step("Change the status and the note, then Cancel", async () => {
      await goToConsentsTab(page, seeded.encounter.consentsUrl);
      await openConsentDetail(page);
      await openEditSheet(page);
      await chooseStatus(page, "Inactive");
      await editSheet(page)
        .getByLabel("Note", { exact: true })
        .fill(changedNote);
      await editSheet(page).getByRole("button", { name: "Cancel" }).click();
      await expect(editSheet(page)).toBeHidden();
    });

    await test.step("The details still show the saved status and note", async () => {
      await expectDetails(page, seeded, "Active");
      await expect(page.getByText(changedNote)).toHaveCount(0);
    });

    await test.step("Edit Consent opens again with the saved values", async () => {
      await openEditSheet(page);
      const sheet = editSheet(page);
      await expect(sheet.getByRole("combobox", { name: "Status" })).toHaveText(
        "Active",
      );
      await expect(sheet.getByLabel("Note", { exact: true })).toHaveValue(
        seeded.note,
      );
      await sheet.getByRole("button", { name: "Cancel" }).click();
      await expect(sheet).toBeHidden();
    });

    await test.step("Nothing was sent, and the server keeps the consent", async () => {
      expect(updates).toEqual([]);
      await expectSavedFieldsKept(seeded, "active");
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Consent Details" }),
      ).toBeVisible();
      await expectDetails(page, seeded, "Active");
    });
  });
});
