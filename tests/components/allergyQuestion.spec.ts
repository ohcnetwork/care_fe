import path from "node:path";
import { expect, test, type Page } from "tests/test";

const BASE = "/__allergy-question-test/";
const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

test.describe.configure({ mode: "default" });

test.beforeAll(async () => {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const { default: tailwindcss } = await import("@tailwindcss/vite");
  const result = await build({
    configFile: false,
    root: path.resolve("tests/fixtures/allergy-question"),
    base: BASE,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@careConfig": path.resolve("care.config.ts"),
        "@": path.resolve("src"),
      },
    },
    logLevel: "error",
    build: { write: false, target: "esnext" },
  });
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!("output" in bundle))
      throw new Error("Expected an in-memory Vite build");
    for (const file of bundle.output) {
      assets.set(`${BASE}${file.fileName}`, {
        body: file.type === "chunk" ? file.code : Buffer.from(file.source),
        contentType: file.fileName.endsWith(".html")
          ? "text/html"
          : file.fileName.endsWith(".css")
            ? "text/css"
            : "application/javascript",
      });
    }
  }
});

const SUBSTANCES = ["Penicillin", "Pollen"].map((display) => ({
  code: display.toLowerCase(),
  display,
  system: "http://snomed.info/sct",
}));

test.beforeEach(async ({ page }) => {
  // Wednesday, 16 Dec 2026.
  await page.clock.install({ time: new Date(2026, 11, 16, 12) });
  await page.route(`**${BASE}**`, (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
  // The substance search; favourites, recents and other calls are empty.
  await page.route("**/api/v1/**", (route) => {
    const url = route.request().url();
    if (url.includes("/valueset/expand_slug/")) {
      const search = String(
        route.request().postDataJSON()?.search ?? "",
      ).toLowerCase();
      return route.fulfill({
        json: {
          valueset: { id: "vs1", slug: "system-allergy-code" },
          results: SUBSTANCES.filter((s) =>
            s.display.toLowerCase().includes(search),
          ),
        },
      });
    }
    if (/\/(favourites|recent_views)/.test(url)) {
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ json: { count: 0, results: [] } });
  });
});

interface Answer {
  id?: string;
  code: { display: string };
  category?: string;
  verification_status: string;
  last_occurrence?: string;
  note?: string;
}

const answer = async (page: Page): Promise<Answer[]> =>
  JSON.parse((await page.locator("#answer").textContent()) ?? "[]");
const answerFor = async (page: Page, display: string) =>
  (await answer(page)).find((a) => a.code.display === display);

const addSearch = (page: Page) =>
  page.getByPlaceholder(/^Add (another )?Allergy$/);

async function pickSubstance(page: Page, name: string) {
  await addSearch(page).fill(name);
  await page.getByRole("option", { name, exact: true }).click();
}

test.describe("desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  const row = (page: Page, name: string) =>
    page.locator("tbody[data-row-key]").filter({ hasText: name });

  test("an empty question opens its substance list", async ({ page }) => {
    await page.goto(`${BASE}index.html?empty`);
    await expect(
      page.getByRole("option", { name: "Penicillin", exact: true }),
    ).toBeVisible();
    await expect(addSearch(page)).toBeFocused();
  });

  test("saved allergies show their category as locked text", async ({
    page,
  }) => {
    await page.goto(`${BASE}index.html`);
    const table = page.getByRole("table", { name: "Allergy Intolerance" });
    await expect(
      table.getByRole("columnheader", { name: "Category" }),
    ).toBeVisible();
    await expect(
      row(page, "Peanut").locator('[data-col="category"]'),
    ).toHaveText(/Food/);
    await expect(
      row(page, "Latex").locator('[data-col="category"]'),
    ).toHaveText(/Environment/);
    await expect(
      row(page, "Peanut").getByRole("combobox", { name: /^Category/ }),
    ).toHaveCount(0);
  });

  test("picking a substance adds its row and opens its category list", async ({
    page,
  }) => {
    await page.goto(`${BASE}index.html`);
    await pickSubstance(page, "Penicillin");

    const penicillin = row(page, "Penicillin");
    await expect(penicillin).toHaveAttribute("data-active", "true");
    // Added at once, with no category assumed (no more default Medication).
    expect(await answerFor(page, "Penicillin")).toMatchObject({
      verification_status: "confirmed",
    });
    expect((await answerFor(page, "Penicillin"))?.category).toBeUndefined();

    // Its category list is open: one click chooses it.
    await page.getByRole("option", { name: "Medication", exact: true }).click();
    await expect
      .poll(async () => (await answerFor(page, "Penicillin"))?.category)
      .toBe("medication");
    await expect(
      penicillin.getByRole("combobox", { name: /^Category/ }),
    ).toHaveText(/Medication/);
    // Back in the search, ready for the next allergy.
    await expect(page.getByPlaceholder("Add another Allergy")).toBeFocused();
  });

  test("the active row shows its note field; leaving hides it", async ({
    page,
  }) => {
    await page.goto(`${BASE}index.html`);
    const peanut = row(page, "Peanut");
    await expect(peanut.getByPlaceholder("Add note")).toHaveCount(0);

    await peanut.getByRole("combobox", { name: /^Status/ }).focus();
    await expect(peanut).toHaveAttribute("data-active", "true");
    const note = peanut.getByRole("textbox", { name: "Note for Peanut" });
    await note.fill("Hives within minutes");
    await expect
      .poll(async () => (await answerFor(page, "Peanut"))?.note)
      .toBe("Hives within minutes");

    // Focus moving out of the table ends the active row.
    await page.getByRole("button", { name: "Validate" }).focus();
    await expect(peanut).not.toHaveAttribute("data-active");
    await expect(note).toHaveCount(0);
    await expect(
      peanut.getByRole("button", { name: /Note: Hives within minutes/ }),
    ).toBeVisible();
    // Latex has no note, so shows none.
    await expect(row(page, "Latex").getByText(/^Note/)).toHaveCount(0);

    // The note text reopens the field.
    await peanut.getByRole("button", { name: /Note: Hives/ }).click();
    await expect(
      peanut.getByRole("textbox", { name: "Note for Peanut" }),
    ).toBeFocused();
    // Esc leaves for the search.
    await page.keyboard.press("Escape");
    await expect(page.getByPlaceholder("Add another Allergy")).toBeFocused();
    await expect(peanut).not.toHaveAttribute("data-active");
  });

  test("submitting without a category flags the row", async ({ page }) => {
    await page.goto(`${BASE}index.html`);
    await pickSubstance(page, "Pollen");
    await expect(
      page.getByRole("option", { name: "Food", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Validate" }).click();

    const pollen = row(page, "Pollen");
    const category = pollen.getByRole("combobox", { name: /^Category/ });
    await expect(category).toHaveAttribute("aria-invalid", "true");
    await expect(
      pollen.getByText("Choose a category for this allergy"),
    ).toBeVisible();
    await category.click();
    await page
      .getByRole("option", { name: "Environment", exact: true })
      .click();
    await expect(
      pollen.getByText("Choose a category for this allergy"),
    ).toHaveCount(0);
  });

  test("leaving a new row without a category flags it at once", async ({
    page,
  }) => {
    await page.goto(`${BASE}index.html`);
    await pickSubstance(page, "Pollen");
    await expect(
      page.getByRole("option", { name: "Food", exact: true }),
    ).toBeVisible();
    const pollen = row(page, "Pollen");
    await expect(
      pollen.getByText("Choose a category for this allergy"),
    ).toHaveCount(0);

    // Esc closes the list and leaves the row, back to the search.
    await page.keyboard.press("Escape");
    await expect(page.getByPlaceholder("Add another Allergy")).toBeFocused();
    await expect(pollen).not.toHaveAttribute("data-active");
    await expect(
      pollen.getByRole("combobox", { name: /^Category/ }),
    ).toHaveAttribute("aria-invalid", "true");
    await expect(
      pollen.getByText("Choose a category for this allergy"),
    ).toBeVisible();
  });

  test("occurrence edits the record", async ({ page }) => {
    await page.goto(`${BASE}index.html`);
    await row(page, "Peanut")
      .getByRole("button", { name: /^Occurrence/ })
      .click();
    const input = page.locator("input[data-date-input]");
    await input.fill("3d");
    await input.press("Enter");
    await expect
      .poll(async () => (await answerFor(page, "Peanut"))?.last_occurrence)
      .toBe("2026-12-13");
  });

  test("saved records are marked in error; new ones are removed", async ({
    page,
  }) => {
    await page.goto(`${BASE}index.html`);
    await row(page, "Peanut").getByRole("button", { name: "Actions" }).click();
    await page
      .getByRole("menuitem", { name: "Mark as entered in error" })
      .click();
    await expect
      .poll(async () => (await answerFor(page, "Peanut"))?.verification_status)
      .toBe("entered_in_error");

    await pickSubstance(page, "Pollen");
    await page
      .getByRole("option", { name: "Environment", exact: true })
      .click();
    await row(page, "Pollen").getByRole("button", { name: "Actions" }).click();
    await page.getByRole("menuitem", { name: "Remove allergy" }).click();
    await expect(row(page, "Pollen")).toHaveCount(0);
    expect(await answerFor(page, "Pollen")).toBeUndefined();
  });

  test("a substance already added can't be added again", async ({ page }) => {
    await page.goto(`${BASE}index.html`);
    await pickSubstance(page, "Pollen");
    await page
      .getByRole("option", { name: "Environment", exact: true })
      .click();
    await addSearch(page).fill("Pollen");
    await expect(page.getByRole("option", { name: /Pollen/ })).toContainText(
      "Already added",
    );

    // Picking it again lights up the row already there, which fades back.
    await page.getByRole("option", { name: /Pollen/ }).click();
    await expect(row(page, "Pollen")).toHaveCount(1);
    await expect(row(page, "Pollen")).toHaveClass(/bg-primary-100!/);
    await expect(page.getByText("Pollen is already added")).toBeAttached();
    await expect(row(page, "Pollen")).not.toHaveClass(/bg-primary-100!/);
    expect(
      (await answer(page)).filter((a) => a.code.display === "Pollen"),
    ).toHaveLength(1);
  });
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true });

  const list = (page: Page) => page.getByRole("list", { name: "Allergies" });

  test("rows show the category as text and open as cards", async ({ page }) => {
    await page.goto(`${BASE}index.html`);
    await expect(list(page).getByRole("listitem")).toHaveText([
      /Peanut\s*Active\s*Food/,
      /Latex\s*Active\s*Environment/,
    ]);
    await list(page)
      .getByRole("button", { name: /Peanut/ })
      .click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("heading", { name: "Peanut" })).toBeVisible();
    await expect(drawer).toContainText(/Category\s*Food/);
    await expect(
      drawer.getByRole("button", { name: "Previous" }),
    ).toBeDisabled();
    await drawer.getByRole("button", { name: "Next" }).click();
    await expect(drawer.getByRole("heading", { name: "Latex" })).toBeVisible();
    await drawer.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("all choices sit beside their radio only when every label in the card fits", async ({
    page,
  }) => {
    const groups = ["Status", "Criticality", "Verification"];
    const layouts = async () => {
      const drawer = page.getByRole("dialog");
      return Promise.all(
        groups.map((name) =>
          drawer.getByRole("radiogroup", { name }).getAttribute("data-layout"),
        ),
      );
    };
    const radioAndText = async (group: string, option: string) => {
      const card = page
        .getByRole("dialog")
        .getByRole("radiogroup", { name: group })
        .locator("label")
        .filter({ hasText: option });
      return {
        radio: (await card.getByRole("radio").boundingBox())!,
        text: (await card.getByText(option, { exact: true }).boundingBox())!,
      };
    };

    await page.goto(`${BASE}index.html`);
    await list(page)
      .getByRole("button", { name: /Peanut/ })
      .click();
    // "Unable to Assess" doesn't fit beside its radio at 375px, so every
    // group in the card stacks, even those whose labels would fit.
    await expect.poll(layouts).toEqual(["stacked", "stacked", "stacked"]);
    const stacked = await radioAndText("Verification", "Refuted");
    expect(stacked.text.y).toBeGreaterThan(
      stacked.radio.y + stacked.radio.height,
    );

    // Wider, every label fits, so every group puts its radio beside it.
    await page.setViewportSize({ width: 700, height: 800 });
    await expect.poll(layouts).toEqual(["inline", "inline", "inline"]);
    const inline = await radioAndText("Criticality", "Unable to Assess");
    expect(inline.text.x).toBeGreaterThan(inline.radio.x + inline.radio.width);
  });

  test("adding opens the new card; a category is one tap", async ({ page }) => {
    await page.goto(`${BASE}index.html`);
    await page.getByRole("combobox", { name: "Add another Allergy" }).click();
    await pickSubstance(page, "Penicillin");

    const drawer = page.getByRole("dialog");
    await expect(
      drawer.getByRole("heading", { name: "Penicillin" }),
    ).toBeVisible();
    const categories = drawer.getByRole("radiogroup", { name: "Category" });
    await expect(categories.getByRole("radio", { checked: true })).toHaveCount(
      0,
    );
    await categories.getByText("Biologic").click();
    await drawer.getByRole("textbox", { name: "Note" }).fill("Rash");
    await drawer.getByRole("button", { name: "Done" }).click();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(list(page).getByRole("listitem").last()).toHaveText(
      /Penicillin\s*Active\s*New\s*Biologic/,
    );
    expect(await answerFor(page, "Penicillin")).toMatchObject({
      category: "biologic",
      note: "Rash",
    });
  });

  test("a saved allergy marked in error from the card can be taken back", async ({
    page,
  }) => {
    await page.goto(`${BASE}index.html`);
    await list(page)
      .getByRole("button", { name: /Peanut/ })
      .click();
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("button", { name: "More Actions" }).click();
    await page
      .getByRole("menuitem", { name: "Mark as entered in error" })
      .click();
    const verification = drawer.getByRole("radiogroup", {
      name: "Verification",
    });
    await expect(
      verification.getByRole("radio", { name: "Entered in Error" }),
    ).toBeChecked();
    expect(await answerFor(page, "Peanut")).toMatchObject({
      verification_status: "entered_in_error",
    });

    await verification.getByText("Confirmed", { exact: true }).click();
    expect(await answerFor(page, "Peanut")).toMatchObject({
      verification_status: "confirmed",
    });
  });

  test("occurrence opens quick picks in a drawer over the card", async ({
    page,
  }) => {
    await page.goto(`${BASE}index.html`);
    await list(page)
      .getByRole("button", { name: /Peanut/ })
      .click();
    const card = page.getByRole("dialog", { name: "Peanut" });
    await card.getByRole("button", { name: /^Occurrence/ }).click();

    const picker = page.getByRole("dialog", { name: "Occurrence" });
    // A stored date that isn't a quick pick is listed, shown as chosen.
    await expect(
      picker.getByRole("button", { name: /^Chosen date/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      picker.getByRole("button", { name: "Other date" }),
    ).toBeVisible();
    await picker.getByRole("button", { name: /^Yesterday/ }).click();
    await expect(picker).toHaveCount(0);
    await expect(card).toBeVisible();

    await expect
      .poll(async () => (await answerFor(page, "Peanut"))?.last_occurrence)
      .toBe("2026-12-15");
    await expect(
      card.getByRole("button", { name: /^Occurrence/ }),
    ).toContainText(/Dec 15|15 Dec/);

    // Clear, in a footer with the date chosen, as on desktop; the drawer
    // stays open for another pick.
    await card.getByRole("button", { name: /^Occurrence/ }).click();
    await expect(picker).toContainText(/Selected .*yesterday/i);
    await picker.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(picker).toContainText("Future dates are blocked");
    await expect(
      picker.getByRole("button", { name: "Clear", exact: true }),
    ).toBeDisabled();
    await picker.getByRole("button", { name: "Close" }).click();
    await expect(picker).toHaveCount(0);
    await expect(
      card.getByRole("button", { name: /^Occurrence/ }),
    ).toContainText("Select date");
    await expect
      .poll(async () => (await answerFor(page, "Peanut"))?.last_occurrence)
      .toBeUndefined();
  });

  test("Done on a new allergy without a category warns once in the card", async ({
    page,
  }) => {
    await page.goto(`${BASE}index.html`);
    await page.getByRole("combobox", { name: "Add another Allergy" }).click();
    await pickSubstance(page, "Penicillin");
    const drawer = page.getByRole("dialog");
    const categories = drawer.getByRole("radiogroup", { name: "Category" });
    const error = drawer.getByRole("alert");

    await drawer.getByRole("button", { name: "Done" }).click();
    await expect(drawer).toBeVisible();
    await expect(error).toHaveText("Choose a category for this allergy");
    await expect(categories).toHaveAttribute("aria-invalid", "true");
    await expect(categories.getByRole("radio").first()).toBeFocused();

    // Choosing one clears the warning, and Done then closes.
    await categories.getByText("Medication", { exact: true }).click();
    await expect(error).toHaveCount(0);
    await drawer.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a second try leaves the card; the list keeps the row flagged", async ({
    page,
  }) => {
    await page.goto(`${BASE}index.html`);
    await page.getByRole("combobox", { name: "Add another Allergy" }).click();
    await pickSubstance(page, "Penicillin");
    const drawer = page.getByRole("dialog");

    await page.keyboard.press("Escape");
    await expect(drawer.getByRole("alert")).toBeVisible();
    await drawer.getByRole("button", { name: "All allergies" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(list(page).getByRole("listitem").last()).toContainText(
      "Choose category",
    );
  });

  test("picking an allergy already added lights up its row", async ({
    page,
  }) => {
    await page.goto(`${BASE}index.html`);
    await page.getByRole("combobox", { name: "Add another Allergy" }).click();
    await pickSubstance(page, "Penicillin");
    const drawer = page.getByRole("dialog");
    await drawer
      .getByRole("radiogroup", { name: "Category" })
      .getByText("Medication", { exact: true })
      .click();

    // From the open card: back to the list, where the row lights up.
    await drawer.getByRole("button", { name: "Add another Allergy" }).click();
    await pickSubstance(page, "Penicillin");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const penicillin = list(page).getByRole("button", { name: /Penicillin/ });
    await expect(penicillin).toHaveClass(/bg-primary-100!/);
    await expect(penicillin).not.toHaveClass(/bg-primary-100!/);

    // From the list's own add field, the same.
    await page.getByRole("combobox", { name: "Add another Allergy" }).click();
    await pickSubstance(page, "Penicillin");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(penicillin).toHaveClass(/bg-primary-100!/);
    await expect(list(page).getByRole("listitem")).toHaveCount(3);
  });
});
