import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  consentCards,
  consentDetailValue,
  createConsentEncounter,
  createTestConsent,
  openConsentDetail,
} from "tests/helper/consent";
import {
  createTestEncounter,
  type EncounterStatus,
  setEncounterStatus,
} from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { ApiError, apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Where Care lets you change consents. Add Consent (Consents tab), Edit and
 * Add Files (consent details) show only when the encounter was opened from a
 * facility, is the one in view, and is not closed
 * (canWriteSelectedEncounter in EncounterProvider). The backend refuses every
 * consent write on a closed encounter, even for a superuser. A Discharged
 * encounter is not closed.
 */

/** The consent API's message when a write is not allowed. */
const PERMISSION_DENIED = "You do not have permission to update encounter";

/** Encounter statuses that close an encounter for consents. */
const CLOSED_STATUSES: { status: EncounterStatus; label: string }[] = [
  { status: "completed", label: "Completed" },
  { status: "cancelled", label: "Cancelled" },
  { status: "discontinued", label: "Discontinued" },
  { status: "entered_in_error", label: "Entered in error" },
];

const addConsentButton = (page: Page) =>
  page.getByRole("button", { name: "Add Consent", exact: true });
const editButton = (page: Page) =>
  page.getByRole("button", { name: "Edit", exact: true });
const addFilesButton = (page: Page) =>
  page.getByRole("button", { name: "Add Files", exact: true });

/**
 * Open a Consents tab and wait for its consent cards. Add Consent may be
 * hidden here, so wait for the cards instead.
 */
async function openConsentsWithCards(page: Page, url: string, count = 1) {
  await page.goto(url);
  await expect(consentCards(page)).toHaveCount(count);
}

/** Expect `request` to be refused with this status and message. */
async function expectRefused(
  request: Promise<unknown>,
  status: number,
  message: string,
) {
  const error = await request.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error, "the request should be refused").toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(status);
  expect((error as ApiError).body).toContain(message);
}

/** A consent create request body for the API. */
function consentBody(encounterId: string, note?: string) {
  const date = new Date().toISOString();
  return {
    encounter: encounterId,
    status: "active",
    category: "treatment",
    decision: "permit",
    date,
    period: { start: date },
    ...(note !== undefined ? { note } : {}),
  };
}

test.describe("Consents on a closed encounter", () => {
  for (const { status, label } of CLOSED_STATUSES) {
    test(`${label} encounter lists its consents but hides Add Consent, Edit and Add Files, and refuses writes`, async ({
      page,
    }) => {
      const note = `Closed ${status} ${faker.string.alphanumeric(8)}`;
      const encounter = await createConsentEncounter("Consent Closed");
      const consentId = await createTestConsent(encounter, {
        category: "research",
        note,
      });
      await setEncounterStatus(encounter.encounterId, status);

      await test.step("The Consents tab lists the consent without Add Consent", async () => {
        await openConsentsWithCards(page, encounter.consentsUrl);
        const card = consentCards(page);
        await expect(card.getByText("RESEARCH", { exact: true })).toBeVisible();
        await expect(card.getByText("Active", { exact: true })).toBeVisible();
        await expect(addConsentButton(page)).toHaveCount(0);
      });

      await test.step("The consent details show no Edit or Add Files", async () => {
        await openConsentDetail(page);
        await expect(consentDetailValue(page, "Category")).toHaveText(
          "Research",
        );
        await expect(page.getByText(note)).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "No files attached" }),
        ).toBeVisible();
        await expect(editButton(page)).toHaveCount(0);
        await expect(addFilesButton(page)).toHaveCount(0);
      });

      await test.step("The backend refuses a new consent, an edit and a file", async () => {
        await expectRefused(
          apiRequest(`/api/v1/patient/${encounter.patientId}/consent/`, {
            body: consentBody(encounter.encounterId),
          }),
          403,
          PERMISSION_DENIED,
        );
        await expectRefused(
          apiRequest(
            `/api/v1/patient/${encounter.patientId}/consent/${consentId}/`,
            {
              method: "PUT",
              body: {
                ...consentBody(encounter.encounterId, "Changed note"),
                status: "inactive",
              },
            },
          ),
          403,
          PERMISSION_DENIED,
        );
        await expectRefused(
          apiRequest("/api/v1/files/", {
            body: {
              original_name: "refused.png",
              name: "Refused file",
              file_type: "consent",
              file_category: "consent_attachment",
              associating_id: consentId,
              mime_type: "image/png",
            },
          }),
          403,
          "Cannot View File",
        );
      });

      await test.step("After reload, the consent is unchanged and still alone", async () => {
        await page.reload();
        await expect(
          page.getByRole("heading", { name: "Consent Details" }),
        ).toBeVisible();
        await expect(consentDetailValue(page, "Status")).toHaveText("Active");
        await expect(page.getByText(note)).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "No files attached" }),
        ).toBeVisible();
        await openConsentsWithCards(page, encounter.consentsUrl);
      });
    });
  }
});

test("a Discharged encounter still records a consent and shows Edit and Add Files", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const patientId = await createTestPatient("Consent Discharged");
  // Discharge applies to inpatient encounters.
  const encounterId = await createTestEncounter(facilityId, patientId, {
    encounterClass: "imp",
  });
  await setEncounterStatus(encounterId, "discharged");
  const consentsUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/consents`;
  const sheet = page.getByRole("dialog", { name: "Add Consent" });

  await test.step("Record a Deny / Research consent from Add Consent", async () => {
    await page.goto(consentsUrl);
    await expect(page.getByText("No Consents found")).toBeVisible();
    await addConsentButton(page).click();
    await expect(sheet).toBeVisible();
    await sheet.getByRole("radio", { name: "Deny" }).click();
    await sheet
      .getByRole("combobox")
      .filter({ hasText: /treatment/i })
      .click();
    await page.getByRole("option", { name: /^Research/ }).click();

    const created = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname ===
          `/api/v1/patient/${patientId}/consent/`,
    );
    await sheet.getByRole("button", { name: "Save" }).click();
    expect((await created).status()).toBe(200);
    await expectToast(page, "Consent created successfully");
    await expect(sheet).toBeHidden();
  });

  await test.step("The card shows the new consent", async () => {
    const card = consentCards(page);
    await expect(card).toHaveCount(1);
    await expect(card.getByText("RESEARCH", { exact: true })).toBeVisible();
    await expect(card.getByText("Denied", { exact: true })).toBeVisible();
    await expect(card.getByText("Active", { exact: true })).toBeVisible();
  });

  await test.step("The consent details show Edit and Add Files", async () => {
    await openConsentDetail(page);
    await expect(consentDetailValue(page, "Decision")).toHaveText("Denied");
    await expect(editButton(page)).toBeVisible();
    await expect(addFilesButton(page)).toBeVisible();
  });
});

test("an encounter opened from an organization shows its consents read-only", async ({
  page,
}) => {
  const note = `Organization view ${faker.string.alphanumeric(8)}`;
  const encounter = await createConsentEncounter("Consent Organization");
  await createTestConsent(encounter, { category: "dnr", note });
  const patient = await apiRequest<{ geo_organization: { id: string } }>(
    `/api/v1/patient/${encounter.patientId}/`,
  );
  const organizationUrl = `/organization/${patient.geo_organization.id}/patient/${encounter.patientId}/encounter/${encounter.encounterId}/consents`;

  await test.step("The Consents tab lists the consent without Add Consent", async () => {
    await openConsentsWithCards(page, organizationUrl);
    await expect(
      consentCards(page).getByText("DO NOT RESUSCITATE", { exact: true }),
    ).toBeVisible();
    await expect(addConsentButton(page)).toHaveCount(0);
  });

  await test.step("The consent details show no Edit or Add Files", async () => {
    await openConsentDetail(page);
    await expect(page).toHaveURL(
      new RegExp(
        `/organization/organizationId/patient/${encounter.patientId}/encounter/${encounter.encounterId}/consents/`,
      ),
    );
    await expect(consentDetailValue(page, "Category")).toHaveText(
      "Do Not Resuscitate",
    );
    await expect(page.getByText(note)).toBeVisible();
    await expect(editButton(page)).toHaveCount(0);
    await expect(addFilesButton(page)).toHaveCount(0);
  });

  await test.step("From the facility, the same encounter offers Add Consent", async () => {
    await openConsentsWithCards(page, encounter.consentsUrl);
    await expect(addConsentButton(page)).toBeVisible();
  });
});

test("another encounter selected lists its consents without Add Consent", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const patientId = await createTestPatient("Consent Selected");
  const encounterA = await createTestEncounter(facilityId, patientId);
  const encounterB = await createTestEncounter(facilityId, patientId);
  await createTestConsent(
    { patientId, encounterId: encounterA },
    { category: "research" },
  );
  await createTestConsent(
    { patientId, encounterId: encounterB },
    { category: "patient_privacy" },
  );
  const consentsUrlB = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterB}/consents`;

  await test.step("Encounter B in view lists its own consent with Add Consent", async () => {
    await openConsentsWithCards(page, consentsUrlB);
    await expect(
      consentCards(page).getByText("PRIVACY CONSENT", { exact: true }),
    ).toBeVisible();
    await expect(addConsentButton(page)).toBeVisible();
  });

  await test.step("With encounter A selected, the tab lists A's consent read-only", async () => {
    await openConsentsWithCards(
      page,
      `${consentsUrlB}?selectedEncounter=${encounterA}`,
    );
    const card = consentCards(page);
    await expect(card.getByText("RESEARCH", { exact: true })).toBeVisible();
    await expect(
      card.getByText("PRIVACY CONSENT", { exact: true }),
    ).toHaveCount(0);
    await expect(addConsentButton(page)).toHaveCount(0);
  });
});
