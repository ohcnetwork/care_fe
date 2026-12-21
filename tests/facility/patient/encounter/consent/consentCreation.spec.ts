import { faker } from "@faker-js/faker";
import { expect, Page, test } from "@playwright/test";
import { addDays, format, subDays } from "date-fns";
import {
  consentCards,
  consentDetailValue,
  createConsentEncounter,
  goToConsentsTab,
  openConsentDetail,
} from "tests/helper/consent";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Each test gets its own patient and encounter, so the consent it creates is
// the only card on the Consents tab.
test.beforeEach(async ({ page }) => {
  const { consentsUrl } = await createConsentEncounter("Consent Creation");
  await goToConsentsTab(page, consentsUrl);
});

/**
 * The card of the consent the test just created. Saving shows its toast
 * before the list has refetched, so wait until the card is listed.
 */
async function createdConsentCard(page: Page) {
  const card = consentCards(page);
  await expect(card).toHaveCount(1);
  return card;
}

/** Open the details of the consent the test just created. */
async function openNewestConsentDetails(page: Page) {
  await openConsentDetail(page, await createdConsentCard(page));
}

/** Open the "Add Consent" sheet */
async function openAddConsentSheet(page: Page) {
  await page.getByRole("button", { name: /add.*consent/i }).click();
  await expect(
    page.getByRole("heading", { name: "Add Consent" }),
  ).toBeVisible();
}

/** Click Save button in the consent form sheet */
async function clickSave(page: Page) {
  await page.getByRole("button", { name: "Save" }).click();
}

test.describe("Consent Creation", () => {
  test("create consent with defaults → card shows active, treatment, permit", async ({
    page,
  }) => {
    await openAddConsentSheet(page);

    // Just click save with defaults (permit, treatment, active)
    await clickSave(page);
    await expectToast(page, /consent created successfully/i);

    // Verify the newly created card shows its default badges
    const card = await createdConsentCard(page);
    await expect(card.getByText("TREATMENT", { exact: true })).toBeVisible();
    await expect(card.getByText("Permitted", { exact: true })).toBeVisible();
    await expect(card.getByText("Active", { exact: true })).toBeVisible();
  });

  test("create consent → See Details → sidebar shows correct fields", async ({
    page,
  }) => {
    await openAddConsentSheet(page);

    const created = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        /\/api\/v1\/patient\/[^/]+\/consent\/$/.test(
          new URL(request.url()).pathname,
        ),
    );
    await clickSave(page);
    // The form fills in the time it opened for Consent Given On and Consent
    // Valid From, and leaves Consent Valid Until empty.
    const saved = (await created).postDataJSON() as {
      date: string;
      period: { start: string };
    };
    await expectToast(page, /consent created successfully/i);

    // Click See Details on the newest card
    await openNewestConsentDetails(page);

    // Verify each field renders its expected value (not merely that the text
    // appears somewhere on the page)
    await expect(
      page.getByRole("heading", { name: "Consent Details" }),
    ).toBeVisible();
    // Valid Period has two spaces after the comma; a RegExp does not
    // collapse whitespace as a string does.
    const shownOn = (iso: string) =>
      `${format(new Date(iso), "MMMM d, yyyy")} ,\\s+\\d{1,2}:\\d{2} [AP]M`;
    await expect(consentDetailValue(page, "Category")).toHaveText("Treatment");
    await expect(consentDetailValue(page, "Consent Given On")).toHaveText(
      new RegExp(`^${shownOn(saved.date)}$`),
    );
    await expect(consentDetailValue(page, "Valid Period")).toHaveText(
      new RegExp(`^${shownOn(saved.period.start)} - N/A$`),
    );
    await expect(consentDetailValue(page, "Decision")).toHaveText("Permitted");
    await expect(consentDetailValue(page, "Status")).toHaveText("Active");
  });

  test("create consent with Deny decision → card shows Denied badge", async ({
    page,
  }) => {
    await openAddConsentSheet(page);

    // Select Deny decision
    await page.getByRole("radio", { name: "Deny" }).click();

    await clickSave(page);
    await expectToast(page, /consent created successfully/i);

    // Verify the newly created card shows Denied
    await expect(
      (await createdConsentCard(page)).getByText("Denied", { exact: true }),
    ).toBeVisible();
  });

  const consentCategories = [
    { value: "Research", badge: "RESEARCH" },
    { value: "Privacy Consent", badge: "PRIVACY CONSENT" },
    { value: "Do Not Resuscitate", badge: "DO NOT RESUSCITATE" },
    { value: "Advance Directive", badge: "ADVANCE DIRECTIVE" },
    { value: "Advance Care Directive", badge: "ADVANCE CARE DIRECTIVE" },
  ];

  // One test per category so failures are individually reportable
  for (const { value, badge } of consentCategories) {
    test(`create consent with ${value} category → ${badge} badge on card`, async ({
      page,
    }) => {
      await openAddConsentSheet(page);

      // Open category dropdown and select
      await page
        .getByRole("combobox")
        .filter({ hasText: /treatment/i })
        .click();
      await page
        .getByRole("option", { name: new RegExp(`^${value}`, "i") })
        .first()
        .click();

      await clickSave(page);
      await expectToast(page, /consent created successfully/i);

      // Verify the newly created card shows the category badge
      await expect(
        (await createdConsentCard(page)).getByText(badge, { exact: true }),
      ).toBeVisible();
    });
  }

  test("create consent with note → See Details → note visible", async ({
    page,
  }) => {
    const noteText = `Test note ${faker.string.alphanumeric(10)}`;

    await openAddConsentSheet(page);

    // Fill note
    await page.getByLabel("Note", { exact: true }).fill(noteText);

    await clickSave(page);
    await expectToast(page, /consent created successfully/i);

    // Navigate to detail page
    await openNewestConsentDetails(page);

    // Verify note is visible
    await expect(page.getByText(noteText)).toBeVisible();
  });

  test("create consent without note → See Details → no note section", async ({
    page,
  }) => {
    await openAddConsentSheet(page);

    // Leave note empty, just save
    await clickSave(page);
    await expectToast(page, /consent created successfully/i);

    // Navigate to detail page
    await openNewestConsentDetails(page);

    // The Note heading should not be visible (it only shows when note exists)
    await expect(page.getByRole("heading", { name: "Note" })).toBeHidden();
  });

  test("create consent with custom Valid From and Valid Until → dates on card and detail", async ({
    page,
  }) => {
    const validFrom = addDays(new Date(), 1);
    const validUntil = addDays(new Date(), 30);

    await openAddConsentSheet(page);

    // Fill Valid From
    await page
      .getByLabel("Consent Valid From", { exact: true })
      .fill(format(validFrom, "yyyy-MM-dd'T'HH:mm"));

    // Fill Valid Until
    await page
      .getByLabel("Consent Valid Until", { exact: true })
      .fill(format(validUntil, "yyyy-MM-dd'T'HH:mm"));

    await clickSave(page);
    await expectToast(page, /consent created successfully/i);

    // Go to detail page and verify both dates saved (rendered, not N/A)
    await openNewestConsentDetails(page);

    const validPeriod = consentDetailValue(page, "Valid Period");
    await expect(validPeriod).toContainText(format(validFrom, "MMMM d, yyyy"));
    await expect(validPeriod).toContainText(format(validUntil, "MMMM d, yyyy"));
  });

  test("set Valid Until before Valid From → validation error", async ({
    page,
  }) => {
    const now = new Date();
    const validFrom = addDays(now, 10);
    const validUntil = addDays(now, 1); // Before Valid From

    await openAddConsentSheet(page);

    // Fill Valid From (after consent date)
    await page
      .getByLabel("Consent Valid From", { exact: true })
      .fill(format(validFrom, "yyyy-MM-dd'T'HH:mm"));

    // Fill Valid Until (before Valid From)
    await page
      .getByLabel("Consent Valid Until", { exact: true })
      .fill(format(validUntil, "yyyy-MM-dd'T'HH:mm"));

    await clickSave(page);

    // Should show validation error (only its i18n key,
    // valid_from_after_valid_untill, is misspelled)
    await expect(
      page.getByText("Valid From must be before Valid Until", { exact: true }),
    ).toBeVisible();
  });

  test("set Valid From before Consent Given On → validation error", async ({
    page,
  }) => {
    const consentDate = new Date();
    const validFrom = subDays(consentDate, 5); // Before consent given on

    await openAddConsentSheet(page);

    // Fill Valid From to a date before consent date
    await page
      .getByLabel("Consent Valid From", { exact: true })
      .fill(format(validFrom, "yyyy-MM-dd'T'HH:mm"));

    await clickSave(page);

    // Should show validation error
    await expect(
      page.getByText(/valid from date cannot be before/i),
    ).toBeVisible();
  });
});

test.describe("Consent Editing", () => {
  test("create consent → See Details → Edit → only Status and Note visible", async ({
    page,
  }) => {
    await openAddConsentSheet(page);
    await clickSave(page);
    await expectToast(page, /consent created successfully/i);

    // Navigate to detail page
    await openNewestConsentDetails(page);
    await expect(page.getByText("Consent Details")).toBeVisible();

    // Click Edit
    await page.getByRole("button", { name: "Edit" }).click();
    const editSheet = page.getByRole("dialog");
    await expect(editSheet.getByText("Edit Consent")).toBeVisible();

    // Status and Note should be visible within the edit sheet
    await expect(editSheet.getByText("Status")).toBeVisible();
    await expect(editSheet.getByText("Note")).toBeVisible();

    // Creation-only fields should NOT be present in the edit sheet.
    // (Scoped to the sheet: the detail page behind it still shows these.)
    await expect(
      editSheet.getByText("Consent Given On", { exact: true }),
    ).toBeHidden();
    await expect(
      editSheet.getByText("Consent Decision", { exact: true }),
    ).toBeHidden();
  });

  test("edit note → save → updated note on detail page", async ({ page }) => {
    const originalNote = `Original ${faker.string.alphanumeric(8)}`;
    const updatedNote = `Updated ${faker.string.alphanumeric(8)}`;

    await openAddConsentSheet(page);

    // Create with original note
    await page.getByLabel("Note", { exact: true }).fill(originalNote);
    await clickSave(page);
    await expectToast(page, /consent created successfully/i);

    // Navigate to detail
    await openNewestConsentDetails(page);
    await expect(page.getByText(originalNote)).toBeVisible();

    // Edit
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Note", { exact: true }).fill(updatedNote);
    await clickSave(page);
    await expectToast(page, /consent updated successfully/i);

    // Sheet closes after save; verify updated note on the detail page
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByText(updatedNote)).toBeVisible();
    await expect(page.getByText(originalNote)).toBeHidden();
  });

  // One test per status (mirrors the split category tests): each creates its
  // own consent so the cases stay isolated and individually reportable, and
  // there's no toast stacking from repeated saves within a loop.
  const editableStatuses = [
    "Inactive",
    "Draft",
    "Not Done",
    "Entered in Error",
  ];
  for (const status of editableStatuses) {
    test(`edit status to ${status} → saves and shows on detail`, async ({
      page,
    }) => {
      await openAddConsentSheet(page);
      await clickSave(page);
      await expectToast(page, /consent created successfully/i);

      // Navigate to detail
      await openNewestConsentDetails(page);
      await expect(
        page.getByRole("heading", { name: "Consent Details" }),
      ).toBeVisible();

      // Edit status via the edit sheet's single combobox
      await page.getByRole("button", { name: "Edit" }).click();
      const editSheet = page.getByRole("dialog");
      await editSheet.getByRole("combobox").click();
      await page
        .getByRole("option", { name: status, exact: true })
        .first()
        .click();

      await clickSave(page);
      await expectToast(page, /consent updated successfully/i);

      // Sheet closes after save; the detail Status value reflects the change
      await expect(editSheet).toBeHidden();
      await expect(consentDetailValue(page, "Status")).toHaveText(status);
    });
  }
});
