import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { expectedSlug } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Product Knowledge Tags", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("Assign a tag to a product knowledge and filter the list by it", async ({
    page,
  }) => {
    const tagName = `PK Tag ${Date.now()}`;
    const name = `${faker.commerce.productName()} ${faker.string.alphanumeric(6)}`;

    await test.step("Create a product knowledge tag config", async () => {
      await page.goto(`/facility/${facilityId}/settings/tag_config`);
      await page.getByRole("button", { name: "Add tag config" }).click();
      await page.getByRole("textbox", { name: "Display name *" }).fill(tagName);
      await page.getByRole("combobox", { name: "Category" }).click();
      await page.getByRole("option", { name: "Drug" }).click();
      await page.getByRole("combobox", { name: "Resource" }).click();
      await page.getByRole("option", { name: "Product Knowledge" }).click();
      await page.getByRole("button", { name: "Create tag config" }).click();
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .getByText("Tag Config created successfully"),
      ).toBeVisible();
    });

    await test.step("Create a product knowledge", async () => {
      await page.goto(`/facility/${facilityId}/settings/product_knowledge`);
      await page.getByRole("heading", { name: "Medications" }).click();
      await page.getByRole("button", { name: /add product/i }).click();
      await page.getByRole("textbox", { name: /name/i }).fill(name);
      await page
        .getByRole("textbox", { name: /slug/i })
        .fill(expectedSlug(name));
      await page.getByText(/Base Unit/).click();
      await page.getByRole("option", { name: "tablets" }).click();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Remove Definition" }).click();
      await page.getByRole("button", { name: /create/i }).click();
      await expect(page.getByText(/created successfully/i)).toBeVisible();
    });

    await test.step("Assign the tag from the product knowledge page", async () => {
      await page.getByRole("textbox", { name: "Search products" }).fill(name);
      await expect(page.getByRole("table").getByText(name)).toBeVisible();
      await page.getByRole("link", { name: "View" }).first().click();
      await page.getByRole("button", { name: "Add Tags" }).click();
      await page.getByText(tagName, { exact: true }).click();
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .getByText("Tags updated successfully"),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("button", { name: "Manage Tags" }),
      ).toBeVisible();
      await expect(
        page.getByRole("main").getByText(tagName, { exact: true }),
      ).toBeVisible();
    });

    await test.step("Filter the list by the tag", async () => {
      await page.goto(`/facility/${facilityId}/settings/product_knowledge`);
      await page.getByRole("heading", { name: "Medications" }).click();
      await page.getByRole("button", { name: "Tags" }).click();
      await page.getByRole("menu").getByText(tagName, { exact: true }).click();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/tags=/);
      await expect(page.getByRole("table").getByRole("row")).toHaveCount(2);
      await expect(
        page.getByRole("table").getByRole("cell", { name: tagName }),
      ).toBeVisible();
      await expect(page.getByRole("table").getByText(name)).toBeVisible();

      await page.getByRole("button", { name: "Clear tag filter" }).click();
      await expect(page).not.toHaveURL(/tags=/);
    });
  });

  test("Removes a tag that does not exist from the list filter", async ({
    page,
  }) => {
    await page.goto(`/facility/${facilityId}/settings/product_knowledge`);
    await page.getByRole("heading", { name: "Medications" }).click();
    await expect(
      page.getByRole("textbox", { name: "Search products" }),
    ).toBeVisible();

    const url = new URL(page.url());
    url.searchParams.set("tags", faker.string.uuid());
    await page.goto(url.toString());

    await expect(page).not.toHaveURL(/tags=/);
    await expect(
      page.getByRole("textbox", { name: "Search products" }),
    ).toBeVisible();
  });
});
