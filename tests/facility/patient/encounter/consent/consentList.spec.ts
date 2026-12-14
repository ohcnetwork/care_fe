import { expect, test, type Page } from "@playwright/test";
import { format, set, subDays, subHours } from "date-fns";
import {
  openEncounterActions,
  sidePanelTab,
} from "tests/facility/patient/encounter/encounterLifecycle";
import {
  ConsentEncounter,
  consentCardDateTime,
  consentCardValue,
  consentCards,
  createConsentEncounter,
  createConsentWithFiles,
  createTestConsent,
  goToConsentsTab,
  openConsentDetail,
} from "tests/helper/consent";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Must match CONSENTS_PER_PAGE in src/pages/Encounters/tabs/consents.tsx.
const CONSENTS_PER_PAGE = 12;

const PDF = "tests/fixtures/sample.pdf";
const PNG = "tests/fixtures/images/sample_img1.png";
const BLOOD_REPORT = "blood_report.pdf";
const XRAY = "xray_chest.png";

/** datetime-local value for the consent sheet's date inputs. */
function dateTimeLocal(date: Date) {
  return format(date, "yyyy-MM-dd'T'HH:mm");
}

let encounter: ConsentEncounter;

test.beforeEach(async ({ page }) => {
  // Own patient + encounter per test, so only this test's consents are listed.
  encounter = await createConsentEncounter("Consent List");
  await goToConsentsTab(page, encounter.consentsUrl);
});

test.describe("Consent list", () => {
  test('create consent with Valid Until in the past → card shows "Expired" badge alongside other badges', async ({
    page,
  }) => {
    const now = new Date();

    await test.step("Create a consent whose validity ended yesterday", async () => {
      await page.getByRole("button", { name: /add.*consent/i }).click();
      const sheet = page.getByRole("dialog", { name: "Add Consent" });
      await expect(sheet).toBeVisible();

      // Valid From may not precede Consent Given On, so move both back first.
      await sheet
        .getByLabel(/Consent Given On/)
        .fill(dateTimeLocal(subDays(now, 10)));
      await sheet
        .getByLabel("Consent Valid From", { exact: true })
        .fill(dateTimeLocal(subDays(now, 9)));
      await sheet
        .getByLabel("Consent Valid Until", { exact: true })
        .fill(dateTimeLocal(subHours(subDays(now, 1), 1)));

      await sheet.getByRole("button", { name: "Save" }).click();
      await expectToast(page, /consent created successfully/i);
    });

    await test.step("Verify the card shows Expired with its other badges", async () => {
      const card = consentCards(page);
      await expect(card).toHaveCount(1);
      await expect(card.getByText("Expired", { exact: true })).toBeVisible();
      await expect(card.getByText("TREATMENT", { exact: true })).toBeVisible();
      await expect(card.getByText("Permitted", { exact: true })).toBeVisible();
      await expect(card.getByText("Active", { exact: true })).toBeVisible();
    });
  });

  test("more consents than one page → pagination appears and the next page shows the rest", async ({
    page,
  }) => {
    const total = CONSENTS_PER_PAGE + 1;

    await test.step(`Create ${total} consents`, async () => {
      // Setup only (pagination is under test), so create them via the API.
      for (let i = 0; i < total; i++) {
        await createTestConsent(encounter);
      }
      await goToConsentsTab(page, encounter.consentsUrl);
    });

    await test.step("Verify the first page is full and pagination is shown", async () => {
      await expect(consentCards(page)).toHaveCount(CONSENTS_PER_PAGE);
      await expect(
        page.getByRole("button", { name: "Go to page 2" }),
      ).toBeVisible();
    });

    await test.step("Go to the next page and verify the remaining consent", async () => {
      await page
        .getByRole("button", { name: "Go to next page" })
        .filter({ visible: true })
        .click();
      await expect(consentCards(page)).toHaveCount(total - CONSENTS_PER_PAGE);
    });
  });

  test.describe("search by file name", () => {
    test.beforeEach(async ({ page }) => {
      await createConsentWithFiles(page, [{ path: PDF, name: BLOOD_REPORT }]);
      await createConsentWithFiles(page, [{ path: PNG, name: XRAY }]);
      await expect(consentCards(page)).toHaveCount(2);
    });

    test('type "blood" → only the consent with blood_report.pdf is shown', async ({
      page,
    }) => {
      await test.step('Search for "blood"', async () => {
        await page.getByPlaceholder("Search existing consent").fill("blood");
      });

      await test.step("Verify only the matching consent is listed", async () => {
        const cards = consentCards(page);
        await expect(cards).toHaveCount(1);
        await expect(cards.getByText(BLOOD_REPORT)).toBeVisible();
        await expect(page.getByText(XRAY)).toHaveCount(0);
      });
    });

    test("type a file name that doesn't exist → empty state, no consent cards", async ({
      page,
    }) => {
      await test.step("Search for a non-existent file name", async () => {
        await page
          .getByPlaceholder("Search existing consent")
          .fill("no_such_file_xyz");
      });

      await test.step("Verify the empty state is shown", async () => {
        await expect(page.getByText("No Consents found")).toBeVisible();
        await expect(consentCards(page)).toHaveCount(0);
      });
    });

    test("search, then clear the input → full list restores", async ({
      page,
    }) => {
      const search = page.getByPlaceholder("Search existing consent");

      await test.step('Search for "blood"', async () => {
        await search.fill("blood");
        await expect(consentCards(page)).toHaveCount(1);
      });

      await test.step("Clear the search and verify both consents return", async () => {
        await search.clear();
        const cards = consentCards(page);
        await expect(cards).toHaveCount(2);
        await expect(cards.getByText(BLOOD_REPORT)).toBeVisible();
        await expect(cards.getByText(XRAY)).toBeVisible();
      });
    });

    test('search "BLOOD" → matches blood_report.pdf (case-insensitive)', async ({
      page,
    }) => {
      await test.step('Search for "BLOOD"', async () => {
        await page.getByPlaceholder("Search existing consent").fill("BLOOD");
      });

      await test.step("Verify the lowercase file name still matches", async () => {
        const cards = consentCards(page);
        await expect(cards).toHaveCount(1);
        await expect(cards.getByText(BLOOD_REPORT)).toBeVisible();
      });
    });

    // fill() sets the whole value at once, so it hides what happens to a
    // user who types. The first key resets the list to page 1 (updateQuery),
    // the list query reloads and <Loading/> replaces the tab, so the search
    // box unmounts and loses focus: the other keys go nowhere.
    test.fixme(
      'type "blood" key by key → the box keeps the text and filters',
      // Expected: the box shows "blood" and one card. Actual: it shows "b"
      // (src/pages/Encounters/tabs/consents.tsx:183-186 resets the page,
      // and :188-190 renders <Loading/> in place of the box while the list
      // reloads).
      async ({ page }) => {
        const search = page.getByPlaceholder("Search existing consent");

        await test.step('Type "blood" one key at a time', async () => {
          await search.click();
          await search.pressSequentially("blood");
        });

        await test.step("The box keeps the text and only the match is listed", async () => {
          await expect(search).toHaveValue("blood");
          await expect(search).toBeFocused();
          const cards = consentCards(page);
          await expect(cards).toHaveCount(1);
          await expect(cards.getByText(BLOOD_REPORT)).toBeVisible();
        });
      },
    );
  });

  test("card shows Consent Given On with its time, and N/A for an unset Valid Period date", async ({
    page,
  }) => {
    const given = set(subDays(new Date(), 3), {
      hours: 15,
      minutes: 30,
      seconds: 0,
      milliseconds: 0,
    });

    await test.step("Seed a consent with no end, and one with no period", async () => {
      await createTestConsent(encounter, {
        category: "research",
        date: given.toISOString(),
        period: { start: given.toISOString() },
      });
      await createTestConsent(encounter, {
        category: "dnr",
        date: given.toISOString(),
        period: {},
      });
      await goToConsentsTab(page, encounter.consentsUrl);
      await expect(consentCards(page)).toHaveCount(2);
    });

    await test.step("The open-ended consent shows its start and N/A", async () => {
      const card = consentCards(page).filter({ hasText: "RESEARCH" });
      await expect(consentCardValue(card, "Consent Given On")).toHaveText(
        consentCardDateTime(given),
      );
      await expect(consentCardValue(card, "Valid Period")).toHaveText(
        `${consentCardDateTime(given)} - N/A`,
      );
      await expect(card.getByText("Expired", { exact: true })).toHaveCount(0);
    });

    await test.step("The consent without a period shows N/A for both dates", async () => {
      const card = consentCards(page).filter({
        hasText: "DO NOT RESUSCITATE",
      });
      await expect(consentCardValue(card, "Consent Given On")).toHaveText(
        consentCardDateTime(given),
      );
      await expect(consentCardValue(card, "Valid Period")).toHaveText(
        "N/A - N/A",
      );
    });
  });

  test("Consents tab opens from g c, Encounter Actions and Manage Consents, and Back returns from details", async ({
    page,
  }) => {
    const overviewUrl = encounter.consentsUrl.replace(
      /\/consents$/,
      "/updates",
    );
    const consentsTab = page.getByRole("tab", {
      name: "Consents",
      exact: true,
    });

    /** Open the encounter on its Overview tab. */
    async function openOverview() {
      await page.goto(overviewUrl);
      await expect(
        page.getByRole("tab", { name: "Overview", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
    }

    /** The Consents tab is open and lists the seeded consent. */
    async function expectConsentsTab(p: Page) {
      await expect(p).toHaveURL(new RegExp(`${encounter.consentsUrl}$`));
      await expect(consentsTab).toHaveAttribute("aria-selected", "true");
      await expect(consentCards(p)).toHaveCount(1);
      await expect(
        p.getByRole("button", { name: "Add Consent", exact: true }),
      ).toBeVisible();
    }

    await createTestConsent(encounter, { category: "acd" });

    await test.step("g c on the encounter page", async () => {
      await openOverview();
      await page.keyboard.press("g");
      await page.keyboard.press("c");
      await expectConsentsTab(page);
    });

    await test.step("Encounter Actions → Go to → Consents", async () => {
      await openOverview();
      const dialog = await openEncounterActions(page);
      await dialog
        .getByRole("group", { name: "Go to", exact: true })
        .getByRole("option", { name: /^Consents/ })
        .click();
      await expectConsentsTab(page);
    });

    await test.step("Overview → Actions → Manage Consents", async () => {
      await openOverview();
      await sidePanelTab(page, "Actions").click();
      await page
        .getByRole("tabpanel", { name: "Actions", exact: true })
        .getByRole("button", { name: "Manage Consents" })
        .click();
      await expectConsentsTab(page);
    });

    await test.step("Back on the consent details returns to the Consents tab", async () => {
      await openConsentDetail(page);
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expectConsentsTab(page);
      await expect(
        consentCards(page).getByText("ADVANCE DIRECTIVE", { exact: true }),
      ).toBeVisible();
    });
  });
});
