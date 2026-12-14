import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  createProductKnowledgeCategory,
  seedProductKnowledge,
} from "tests/helper/productKnowledge";
import { createProduct } from "tests/helper/supply";
import { getFacilityId } from "tests/support/facilityId";

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });

test.describe("Product List", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`/facility/${getFacilityId()}/settings/product`);
  });

  test("should display product categories in dropdown", async ({ page }) => {
    await test.step("Open product search dropdown", async () => {
      await page
        .getByRole("combobox")
        .filter({ hasText: "Search Product Knowledge" })
        .click();

      // Verify categories are available
      await expect(page.getByText("Consumables")).toBeVisible();
    });
  });

  test("should filter products by category and show suggestions", async ({
    page,
  }) => {
    const category = await createProductKnowledgeCategory();
    const [chosen, other] = await Promise.all([
      seedProductKnowledge({ category: category.slug }),
      seedProductKnowledge({ category: category.slug }),
    ]);
    const stamp = faker.string.alphanumeric(8).toUpperCase();
    const chosenLot = `E2E-PICK-${stamp}`;
    const otherLot = `E2E-SKIP-${stamp}`;
    await createProduct({ productKnowledge: chosen, lotNumber: chosenLot });
    await createProduct({ productKnowledge: other, lotNumber: otherLot });
    // The picker loads its categories on mount and does not refetch them on
    // open, so load the page again to list the new category.
    await page.reload();
    const rows = page.getByRole("table").locator("tbody tr");

    await test.step("Open the category in the product knowledge picker", async () => {
      await page
        .getByRole("combobox")
        .filter({ hasText: "Search Product Knowledge" })
        .click();
      await page
        .getByRole("option", { name: category.title, exact: true })
        .click();
    });

    await test.step("The category's product knowledge shows as suggestions", async () => {
      const suggestions = page.getByLabel("Suggestions");
      await expect(suggestions.getByRole("option")).toHaveCount(2);
      await expect(suggestions.getByText(chosen.name)).toBeVisible();
      await expect(suggestions.getByText(other.name)).toBeVisible();
    });

    await test.step("Selecting one lists only its products", async () => {
      const list = page.waitForResponse((res) => {
        const url = new URL(res.url());
        return (
          res.request().method() === "GET" &&
          url.pathname.endsWith("/product/") &&
          url.searchParams.get("product_knowledge") === chosen.slug
        );
      });
      await page.getByLabel("Suggestions").getByText(chosen.name).click();
      await list;
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("product_knowledge_slug") === chosen.slug,
      );
      await expect(
        page.getByRole("combobox").filter({ hasText: chosen.name }),
      ).toBeVisible();
      await expect(rows).toHaveCount(1);
      await expect(rows.first().getByRole("cell").first()).toHaveText(
        chosen.name,
      );
      await expect(rows.first()).toContainText(chosenLot);
      await expect(page.getByText(otherLot)).toHaveCount(0);
    });
  });

  test("should reopen product categories with an existing selection", async ({
    page,
  }) => {
    await test.step("Select first category", async () => {
      await page
        .getByRole("combobox")
        .filter({ hasText: "Search Product Knowledge" })
        .click();

      await page.getByText("Consumables").click();

      // Verify suggestions appear for first category
      await expect(page.getByLabel("Suggestions")).toBeVisible();
    });

    await test.step("Select product from first category", async () => {
      await page.getByLabel("Suggestions").getByText("Gloves").click();
    });

    await test.step("Reopen dropdown with the selected product", async () => {
      await page.getByRole("combobox").filter({ hasText: "Gloves" }).click();

      // Verify the dropdown is still functional
      await expect(page.getByText("Consumables")).toBeVisible();
    });
  });

  test("should clear category selection and reset suggestions", async ({
    page,
  }) => {
    await test.step("Select a category and product", async () => {
      // Open dropdown and select category
      await page
        .getByRole("combobox")
        .filter({ hasText: "Search Product Knowledge" })
        .click();

      await page.getByText("Consumables").click();

      // Select a product
      await page.getByLabel("Suggestions").getByText("Gloves").click();
    });

    await test.step("Clear the selection", async () => {
      // Click the "Clear Selection" button
      await page.getByRole("button", { name: "Clear Selection" }).click();

      // Verify the selection is cleared
      // Note: This verification may need adjustment based on actual UI behavior
      // You might need to check that the dropdown returns to initial state
      await expect(
        page
          .getByRole("combobox")
          .filter({ hasText: "Search Product Knowledge" }),
      ).toBeVisible();
    });

    await test.step("Verify dropdown functionality after clearing", async () => {
      // Verify we can still use the dropdown after clearing
      await page
        .getByRole("combobox")
        .filter({ hasText: "Search Product Knowledge" })
        .click();

      await expect(page.getByText("Consumables")).toBeVisible();
    });
  });

  test("should reset product selection when returning through settings navigation", async ({
    page,
  }) => {
    await test.step("Select category and product", async () => {
      await page
        .getByRole("combobox")
        .filter({ hasText: "Search Product Knowledge" })
        .click();

      await page.getByText("Consumables").click();
      await page.getByLabel("Suggestions").getByText("Gloves").click();
      await expect(
        page.getByRole("combobox").filter({ hasText: "Gloves" }),
      ).toBeVisible();
    });

    await test.step("Navigate away and back", async () => {
      // Navigate to another setting, then return to Products.
      const sidebarToggle = page
        .locator('[data-cy="facility-settings-page-header"]')
        .getByRole("button", { name: "Toggle Sidebar", exact: true });
      if ((await sidebarToggle.getAttribute("aria-expanded")) !== "true") {
        await sidebarToggle.click();
      }
      const sidebar = page.locator('[data-sidebar="sidebar"]');
      await sidebar.getByRole("link", { name: "General", exact: true }).click();
      await sidebar.getByRole("link", { name: "Product", exact: true }).click();

      // Verify the page loads correctly after navigation
      await expect(
        page
          .getByRole("combobox")
          .filter({ hasText: "Search Product Knowledge" }),
      ).toBeVisible();
    });
  });

  test("should display product search interface correctly", async ({
    page,
  }) => {
    await test.step("Verify main elements are present", async () => {
      // Check that the main product search interface is loaded
      await expect(
        page
          .getByRole("combobox")
          .filter({ hasText: "Search Product Knowledge" }),
      ).toBeVisible();

      // Verify page title or heading
      await expect(
        page.getByRole("heading", { name: /products/i }),
      ).toBeVisible();
    });

    await test.step("Verify interactive elements", async () => {
      // Ensure the combobox is clickable
      const combobox = page
        .getByRole("combobox")
        .filter({ hasText: "Search Product Knowledge" });
      await expect(combobox).toBeEnabled();
    });
  });
});
