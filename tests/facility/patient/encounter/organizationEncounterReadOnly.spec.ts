import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { consentCards, createTestConsent } from "tests/helper/consent";
import { createTestEncounter } from "tests/helper/encounter";
import { createThreadViaApi } from "tests/helper/notes";
import {
  createSeededPatient,
  leafGovtOrganizationId,
} from "tests/helper/patientSeed";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// An encounter opened from an organization's patient list (Governance > an
// organization > Patients > the patient > Encounters > View Encounter) opens
// under /organization/…, outside any facility, so the super admin can read
// it but not change it: no Edit, Quick Actions or Actions tab, and no way to
// add consents, files, immunizations or messages. The same encounter opened
// from its facility offers each of them, which shows what is missing.

const WRITE_DENIED =
  "You do not have permission to send or edit messages in this discussion.";

const tabButton = (page: Page, name: string) =>
  page
    .getByRole("tablist", { name: "Encounter navigation" })
    .getByRole("tab", { name, exact: true });
const editLink = (page: Page) =>
  page.getByRole("link", { name: "Edit encounter" });
const quickActions = (page: Page) =>
  page.getByRole("region", { name: "Quick Actions", exact: true });
const actionsTab = (page: Page) =>
  page.getByRole("tab", { name: "Actions", exact: true });
const addConsent = (page: Page) =>
  page.getByRole("button", { name: "Add Consent", exact: true });
const addFiles = (page: Page) =>
  page.getByRole("button", { name: "Add Files", exact: true });
const recordImmunization = (page: Page) =>
  page.getByRole("button", { name: "Record immunization", exact: true });
const messageBox = (page: Page) =>
  page.getByRole("textbox", { name: "Message", exact: true });

async function openTab(page: Page, name: string) {
  await tabButton(page, name).click();
  await expect(tabButton(page, name)).toHaveAttribute("aria-selected", "true");
}

test("an encounter opened from an organization's patient list is read-only on every tab", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const organizationId = await leafGovtOrganizationId();
  const patient = await createSeededPatient({
    name: `Org Encounter ${faker.string.alphanumeric(10)}`,
  });
  const encounterId = await createTestEncounter(facilityId, patient.id);
  await createTestConsent(
    { patientId: patient.id, encounterId },
    { category: "research" },
  );
  const threadTitle = `Org thread ${faker.string.alphanumeric(8)}`;
  await createThreadViaApi(patient.id, threadTitle, { encounterId });
  const facilityPath = `/facility/${facilityId}/patient/${patient.id}/encounter/${encounterId}`;

  await test.step("From the facility, the encounter can be changed", async () => {
    await page.goto(`${facilityPath}/updates`);
    await expect(editLink(page)).toBeVisible();
    await expect(quickActions(page)).toBeVisible();
    await expect(actionsTab(page)).toBeVisible();
    await openTab(page, "Consents");
    await expect(consentCards(page)).toHaveCount(1);
    await expect(addConsent(page)).toBeVisible();
    await openTab(page, "Files");
    await expect(addFiles(page)).toBeVisible();
    await openTab(page, "Immunizations");
    await expect(recordImmunization(page)).toBeVisible();
    await openTab(page, "Notes");
    await expect(messageBox(page)).toBeEditable();
  });

  await test.step("Organization > Patients > the patient > Encounters > View Encounter", async () => {
    await page.goto(`/organization/${organizationId}/patients`);
    await page
      .getByRole("textbox", { name: "Search by patient name" })
      .fill(patient.name);
    await page
      .getByRole("link", { name: `Open ${patient.name}`, exact: true })
      .click();
    await expect(page).toHaveURL(`/patient/${patient.id}`);
    await page.getByRole("tab", { name: "Encounters", exact: true }).click();
    await page.getByRole("link", { name: "View Encounter" }).first().click();
    await expect(page).toHaveURL(
      new RegExp(
        `^[^?]*/organization/[^/]+/patient/${patient.id}/encounter/${encounterId}/updates`,
      ),
    );
    await expect(tabButton(page, "Overview")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  await test.step("Overview has no Edit, Quick Actions or Actions tab", async () => {
    await expect(
      page.getByRole("region", { name: "Encounter", exact: true }),
    ).toContainText("In Progress");
    await expect(editLink(page)).toHaveCount(0);
    await expect(quickActions(page)).toHaveCount(0);
    await expect(actionsTab(page)).toHaveCount(0);
  });

  await test.step("Consents lists the consent without Add Consent", async () => {
    await openTab(page, "Consents");
    await expect(consentCards(page)).toHaveCount(1);
    await expect(addConsent(page)).toHaveCount(0);
  });

  await test.step("Files has no Add Files", async () => {
    await openTab(page, "Files");
    await expect(
      page.getByRole("tabpanel", { name: "Files" }).getByRole("heading", {
        name: "Files",
      }),
    ).toBeVisible();
    await expect(addFiles(page)).toHaveCount(0);
  });

  await test.step("Immunizations has no Record immunization", async () => {
    await openTab(page, "Immunizations");
    await expect(
      page.getByRole("heading", { name: "Immunizations" }).first(),
    ).toBeVisible();
    await expect(recordImmunization(page)).toHaveCount(0);
  });

  await test.step("Notes shows the discussion but no way to write", async () => {
    await openTab(page, "Notes");
    await expect(
      page.getByRole("heading", { level: 2, name: threadTitle, exact: true }),
    ).toBeVisible();
    await expect(page.getByText(WRITE_DENIED, { exact: true })).toBeVisible();
    await expect(messageBox(page)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "New", exact: true }),
    ).toHaveCount(0);
  });
});
