import { expect, test, type Page } from "@playwright/test";
import { getFacilityId } from "tests/support/facilityId";

import { addRule, searchValueSets, valuesetsPath } from "./valuesetFacilityUi";

test.use({ storageState: "tests/.auth/user.json" });

const SNOMED = "http://snomed.info/sct";
const CONCEPTS = [
  { system: SNOMED, code: "386661006", display: "Fever" },
  { system: SNOMED, code: "49727002", display: "Cough" },
];

/**
 * Answers the preview's `preview_search` without the terminology server:
 * concepts whose display contains the search text, or none at all while
 * `matchNothing` is on. Returns the request bodies it received.
 */
async function mockPreviewSearch(page: Page) {
  const state = { matchNothing: false, bodies: [] as unknown[] };
  await page.route("**/api/v1/valueset/preview_search/**", async (route) => {
    const url = new URL(route.request().url());
    const search = (url.searchParams.get("search") ?? "").toLowerCase();
    state.bodies.push(route.request().postDataJSON());
    const results = state.matchNothing
      ? []
      : CONCEPTS.filter((concept) =>
          concept.display.toLowerCase().includes(search),
        );
    await route.fulfill({ json: { results } });
  });
  return state;
}

const previewSheet = (page: Page) =>
  page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: "Valueset Preview" }) });

/** The count next to Include rules / Exclude rules in the preview. */
const ruleCount = (page: Page, label: "Include rules" | "Exclude rules") =>
  previewSheet(page).getByText(label, { exact: true }).locator("xpath=..");

test.describe("Preview a facility value set", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("the preview counts the rules, searches the concepts and explains empty results", async ({
    page,
  }) => {
    const preview = await mockPreviewSearch(page);
    await page.goto(`${valuesetsPath(facilityId)}/create`);
    await page.getByRole("textbox", { name: "Name *" }).fill("Preview set");

    await test.step("With no rules, the preview asks for one", async () => {
      await page.getByRole("button", { name: "Valueset Preview" }).click();
      const sheet = previewSheet(page);
      await expect(sheet).toBeVisible();
      await expect(
        sheet.getByText("Preview set", { exact: true }),
      ).toBeVisible();
      await expect(ruleCount(page, "Include rules")).toHaveText(
        "Include rules0",
      );
      await expect(ruleCount(page, "Exclude rules")).toHaveText(
        "Exclude rules0",
      );
      await expect(
        sheet.getByText(
          "Add an include or exclude rule to preview this definition.",
        ),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      expect(preview.bodies).toHaveLength(0);
    });

    await addRule(page, "include", "SNOMED");
    await addRule(page, "exclude", "LOINC");

    await test.step("With rules, it lists the matching concepts", async () => {
      await page.getByRole("button", { name: "Valueset Preview" }).click();
      const sheet = previewSheet(page);
      await expect(ruleCount(page, "Include rules")).toHaveText(
        "Include rules1",
      );
      await expect(ruleCount(page, "Exclude rules")).toHaveText(
        "Exclude rules1",
      );
      await expect(sheet.getByRole("status")).toHaveText("Showing 2 concepts");
      const items = sheet.getByRole("listitem");
      await expect(items).toHaveCount(2);
      await expect(items.nth(0)).toContainText("Fever");
      await expect(items.nth(0)).toContainText("Code386661006");
      await expect(items.nth(0)).toContainText("SystemSNOMED");
      expect(preview.bodies.at(-1)).toMatchObject({
        compose: {
          include: [{ system: SNOMED }],
          exclude: [{ system: "http://loinc.org" }],
        },
      });
    });

    await test.step("Search narrows the list; no match offers Clear search", async () => {
      const sheet = previewSheet(page);
      const search = sheet.getByRole("textbox", {
        name: "Search for a concept in this valueset",
      });
      await search.fill("fev");
      await expect(sheet.getByRole("status")).toHaveText("Showing 1 concept");
      await expect(sheet.getByRole("listitem")).toHaveCount(1);
      await expect(sheet.getByText("Cough")).toHaveCount(0);

      await search.fill("zzz");
      await expect(sheet.getByRole("status")).toHaveText("Showing 0 concepts");
      await expect(sheet.getByText("No Results Found")).toBeVisible();
      await expect(
        sheet.getByText("Try a different concept name, or clear the search."),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Clear search" }).last().click();
      await expect(search).toHaveValue("");
      await expect(sheet.getByRole("status")).toHaveText("Showing 2 concepts");
    });

    await test.step("A definition that matches nothing says so", async () => {
      await page.keyboard.press("Escape");
      preview.matchNothing = true;
      // A changed definition is fetched again.
      await addRule(page, "include", "UCUM");
      await page.getByRole("button", { name: "Valueset Preview" }).click();
      const sheet = previewSheet(page);
      await expect(ruleCount(page, "Include rules")).toHaveText(
        "Include rules2",
      );
      await expect(sheet.getByRole("status")).toHaveText("Showing 0 concepts");
      await expect(
        sheet.getByText(
          "No concepts match this definition. Review the inclusion and exclusion rules, then preview again.",
        ),
      ).toBeVisible();
      await expect(
        sheet.getByRole("button", { name: "Clear search" }),
      ).toHaveCount(0);
    });
  });

  test("Preview from the Shared catalogue opens the panel; a parent with its rules on adds a note", async ({
    page,
  }) => {
    const preview = await mockPreviewSearch(page);

    await test.step("Shared catalogue Preview shows the shared set", async () => {
      await page.goto(valuesetsPath(facilityId));
      await page.getByRole("tab", { name: "Shared catalogue" }).click();
      const row = await searchValueSets(page, "Nutrients");
      await expect(row).toHaveCount(1);
      await row.getByRole("button", { name: "Preview" }).click();
      const sheet = previewSheet(page);
      await expect(sheet).toBeVisible();
      await expect(sheet.getByText("Nutrients", { exact: true })).toBeVisible();
      await expect(
        sheet.getByText("system-nutrients", { exact: true }),
      ).toBeVisible();
      await expect(sheet.getByRole("status")).toHaveText("Showing 2 concepts");
      await expect(
        sheet.getByText(
          "This preview shows only the rules added here, not the complete definition with parent rules.",
        ),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");
    });

    await test.step("A new set using the parent's rules gets the parent-rules note", async () => {
      await page.goto(`${valuesetsPath(facilityId)}/create`);
      await page.getByRole("combobox", { name: /^Parent value set/ }).click();
      await page
        .getByRole("combobox", { name: "Search option...", exact: true })
        .fill("Nutrients");
      await page.getByRole("option", { name: "Nutrients (Instance)" }).click();
      await expect(
        page.getByRole("switch", { name: "Use parent rules", exact: true }),
      ).toBeChecked();
      await addRule(page, "include", "SNOMED");
      await page.getByRole("button", { name: "Valueset Preview" }).click();
      const sheet = previewSheet(page);
      await expect(
        sheet.getByText(
          "This preview shows only the rules added here, not the complete definition with parent rules.",
        ),
      ).toBeVisible();
      await expect(sheet.getByRole("status")).toHaveText("Showing 2 concepts");
      expect(preview.bodies.at(-1)).toMatchObject({
        disable_composition: false,
        compose: { include: [{ system: SNOMED }], exclude: [] },
      });
    });
  });
});
