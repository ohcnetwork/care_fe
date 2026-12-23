import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  categoryPath,
  createProductKnowledgeCategory,
  getProductKnowledge,
  listCategoryProductKnowledge,
  productKnowledgePath,
  seedProductKnowledge,
} from "tests/helper/productKnowledge";
import { waitForApiList } from "tests/helper/searchParams";
import { expectToast } from "tests/helper/ui";

/**
 * care-nurse holds Nurse in the facility's root department. Nurse can read
 * product knowledge and categories, but only Facility Admin and Admin hold
 * Can Create Product Knowledge on Facility, which saving needs.
 */
test.use({ storageState: "tests/.auth/nurse.json" });

test.describe("Product knowledge permissions as a nurse", () => {
  test("a nurse sees Add Product Knowledge, but Care does not save it", async ({
    page,
  }) => {
    const category = await createProductKnowledgeCategory();
    const name = `E2E Nurse item ${faker.string.alphanumeric(8)}`;

    await test.step("The category offers Add Product Knowledge", async () => {
      const list = waitForApiList(
        page,
        "/product_knowledge/",
        (params) => params.get("category") === category.slug,
      );
      await page.goto(categoryPath(category.slug));
      await list;
      await expect(
        page.getByText("No product knowledges found!", { exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Add Product Knowledge" }).click();
      await expect(
        page.getByRole("heading", { name: "Create Product Knowledge" }),
      ).toBeVisible();
    });

    await test.step("Create is refused and the form stays open", async () => {
      await page
        .getByRole("textbox", { name: "Name *", exact: true })
        .fill(name);
      await page.getByRole("combobox", { name: "Base Unit *" }).click();
      await page.getByRole("option", { name: "count", exact: true }).click();
      await page.getByRole("button", { name: "Remove Definition" }).click();
      const create = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          new URL(res.url()).pathname.endsWith("/product_knowledge/"),
      );
      await page.getByRole("button", { name: "Create", exact: true }).click();
      expect((await create).status()).toBe(403);
      await expectToast(page, "Cannot create product knowledge");
      await expect(page).toHaveURL(`${categoryPath(category.slug)}/new`);
      await expect(
        page.getByRole("textbox", { name: "Name *", exact: true }),
      ).toHaveValue(name);
    });

    await test.step("Nothing was saved in the category", async () => {
      expect(await listCategoryProductKnowledge(category.slug)).toEqual([]);
      await page.goto(categoryPath(category.slug));
      await expect(
        page.getByText("No product knowledges found!", { exact: true }),
      ).toBeVisible();
    });
  });

  test("a nurse sees Edit and Delete, but Care does not save the change", async ({
    page,
  }) => {
    const category = await createProductKnowledgeCategory();
    const productKnowledge = await seedProductKnowledge({
      category: category.slug,
    });
    const deleteButton = page.getByRole("button", {
      name: "Delete",
      exact: true,
    });

    await test.step("Delete is refused and the entry stays Active", async () => {
      await page.goto(productKnowledgePath(productKnowledge.slug));
      await expect(
        page.getByRole("heading", { name: productKnowledge.name, exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Edit" })).toBeVisible();
      await deleteButton.click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Confirm" })
        .click();
      await expectToast(page, "Cannot update product knowledge");
      await expect(page).toHaveURL(productKnowledgePath(productKnowledge.slug));
      await page.reload();
      await expect(
        page
          .getByRole("heading", { name: productKnowledge.name, exact: true })
          .locator("xpath=following-sibling::*[1]"),
      ).toHaveText("Active");
      await expect(deleteButton).toBeVisible();
      expect((await getProductKnowledge(productKnowledge.slug)).status).toBe(
        "active",
      );
    });

    await test.step("Update is refused and the name stays", async () => {
      await page.getByRole("link", { name: "Edit" }).click();
      const nameField = page.getByRole("textbox", {
        name: "Name *",
        exact: true,
      });
      await expect(nameField).toHaveValue(productKnowledge.name);
      await nameField.fill(`${productKnowledge.name} renamed`);
      await page.getByRole("button", { name: "Update", exact: true }).click();
      await expectToast(page, "Cannot update product knowledge");
      await expect(page).toHaveURL(
        `${productKnowledgePath(productKnowledge.slug)}/edit`,
      );
      expect((await getProductKnowledge(productKnowledge.slug)).name).toBe(
        productKnowledge.name,
      );
    });
  });
});
