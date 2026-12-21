import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { expectToast } from "tests/helper/ui";
import { expectedSlug } from "tests/helper/utils";
import { deleteValueSet } from "tests/helper/valueSet";

test.use({ storageState: "tests/.auth/user.json" });

// A value set defined by a SNOMED property filter: "concept is-a <parent>"
// takes the parent's descendants. Diabetes mellitus (73211009) has Type 1
// (46635009) and Type 2 (44054006) diabetes mellitus below it; asthma does
// not descend from it. The value set is saved as a draft and deleted after.

const PARENT = { code: "73211009", display: "Diabetes mellitus" };
const CHILDREN = [
  { code: "44054006", search: "Type 2 diabetes", display: /Type 2 diabetes/ },
  { code: "46635009", search: "Type 1 diabetes", display: /Type 1 diabetes/ },
];

const includeRules = (page: Page) =>
  page
    .locator("section")
    .filter({
      has: page.getByRole("heading", { name: "Include rules", exact: true }),
    })
    .last();

test.describe("ValueSet property filters", () => {
  let createdId: string | undefined;

  test.afterEach(async () => {
    if (createdId) await deleteValueSet(createdId);
    createdId = undefined;
  });

  test("an is-a filter on a SNOMED parent previews its child concepts and saves", async ({
    page,
  }) => {
    const name = `E2E Diabetes Types ${faker.string.alphanumeric(6)}`;

    await test.step("Fill the value set with a SNOMED is-a filter", async () => {
      await page.goto("/admin/valuesets");
      await page.getByRole("link", { name: "Create ValueSet" }).click();
      await page.getByRole("textbox", { name: "Name *" }).fill(name);
      await page
        .getByRole("textbox", { name: "Slug *" })
        .fill(expectedSlug(name));
      await page.getByRole("combobox", { name: "Status *" }).click();
      await page.getByRole("option", { name: "Draft", exact: true }).click();

      const rules = includeRules(page);
      await rules.getByRole("button", { name: "Add Rule" }).click();
      await rules.getByRole("combobox", { name: "System" }).click();
      await page.getByRole("option", { name: "SNOMED", exact: true }).click();
      await rules.getByText("Advanced: filter by properties").click();
      await rules.getByRole("button", { name: "Add Filter" }).click();
      await rules.getByRole("textbox", { name: "Property" }).fill("concept");
      await rules.getByRole("textbox", { name: "Operator" }).fill("is-a");
      await rules.getByRole("textbox", { name: "Value" }).fill(PARENT.code);
    });

    await test.step("Valueset Preview lists the parent's child concepts", async () => {
      await page.getByRole("button", { name: /valueset preview/i }).click();
      const preview = page.getByRole("dialog", { name: /valueset preview/i });
      await expect(preview).toBeVisible();
      await expect(preview.getByRole("status")).toHaveText(
        /^Showing \d+ concepts$/,
      );
      const search = preview.getByPlaceholder("Search by concept name");
      for (const child of CHILDREN) {
        await search.fill(child.search);
        const concept = preview
          .getByRole("listitem")
          .filter({ has: page.getByText(child.code, { exact: true }) });
        await expect(concept).toBeVisible();
        await expect(concept).toContainText(child.display);
      }

      await search.fill("Asthma");
      await expect(
        preview.getByText("No Results Found", { exact: true }),
      ).toBeVisible();
      await preview.getByRole("button", { name: "Close" }).click();
    });

    await test.step("Save shows ValueSet created successfully", async () => {
      const created = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/api/v1/valueset/",
      );
      await page.getByRole("button", { name: "Save ValueSet" }).click();
      const response = await created;
      expect(response.ok()).toBe(true);
      const saved = (await response.json()) as {
        id: string;
        compose: {
          include: { system: string; filter: { property: string }[] }[];
        };
      };
      createdId = saved.id;
      expect(saved.compose.include).toEqual([
        expect.objectContaining({
          system: "http://snomed.info/sct",
          filter: [{ property: "concept", op: "is-a", value: PARENT.code }],
        }),
      ]);
      await expectToast(page, /valueset created successfully/i);
    });
  });
});
