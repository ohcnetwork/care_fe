import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import {
  createReportTemplate,
  REPORT_TYPE_LABELS,
  TEMPLATE_STATUS_LABELS,
  type SeededReportTemplate,
} from "tests/helper/reportTemplates";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";

test.use({ storageState: "tests/.auth/user.json" });

// Each test seeds its templates in a facility of its own, so the list holds
// exactly those templates (plus deployment-wide ones, which the fixtures do
// not have).

function templateCards(page: Page) {
  return page.locator('[data-slot="card"]');
}

function templateCard(page: Page, name: string) {
  return templateCards(page).filter({
    has: page.getByText(name, { exact: true }),
  });
}

async function expectCard(page: Page, template: SeededReportTemplate) {
  const card = templateCard(page, template.name);
  await expect(card).toHaveCount(1);
  await expect(card.getByText(template.slug, { exact: true })).toBeVisible();
  await expect(
    card.getByText(TEMPLATE_STATUS_LABELS[template.status], { exact: true }),
  ).toBeVisible();
  await expect(
    card.getByText(template.default_format.toUpperCase(), { exact: true }),
  ).toBeVisible();
  await expect(
    card.getByText(REPORT_TYPE_LABELS[template.template_type], {
      exact: true,
    }),
  ).toBeVisible();
}

async function chooseFilter(page: Page, current: string, option: string) {
  await page.getByRole("combobox").filter({ hasText: current }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test.describe("Report template list", () => {
  test("lists template cards and narrows them by search, status and type", async ({
    page,
    request,
  }) => {
    const facility = await createFacility(request);
    const prefix = `E2E Tpl ${faker.string.alphanumeric(6)}`;
    const discharge = await createReportTemplate(facility.id, {
      name: `${prefix} Discharge`,
      status: "draft",
      format: "html",
      templateType: "discharge_summary",
    });
    const summary = await createReportTemplate(facility.id, {
      name: `${prefix} Summary`,
      status: "active",
      format: "pdf",
      templateType: "patient_summary",
    });
    const account = await createReportTemplate(facility.id, {
      name: `${prefix} Account`,
      status: "retired",
      format: "pdf",
      templateType: "account_report",
    });
    const search = page.getByRole("searchbox", { name: "Search templates" });

    await test.step("Open Templates from the settings sidebar", async () => {
      await page.goto(`/facility/${facility.id}/settings/general`);
      await page.getByRole("link", { name: "Templates", exact: true }).click();
      await expect(page).toHaveURL(`/facility/${facility.id}/template`);
      await expect(
        page.getByRole("heading", { name: "Templates", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Create Template" }),
      ).toBeVisible();
    });

    await test.step("Show a card with name, slug, status, format and type for each template", async () => {
      await expect(templateCards(page)).toHaveCount(3);
      await expectCard(page, discharge);
      await expectCard(page, summary);
      await expectCard(page, account);
    });

    await test.step("Search narrows the cards by name", async () => {
      await search.fill(`${prefix} Summ`);
      await expect(templateCards(page)).toHaveCount(1);
      await expectCard(page, summary);
      await search.clear();
      await expect(templateCards(page)).toHaveCount(3);
    });

    await test.step("Archived lists only the Retired template", async () => {
      await chooseFilter(page, "All Statuses", "Archived");
      await expect(templateCards(page)).toHaveCount(1);
      await expectCard(page, account);

      await chooseFilter(page, "Archived", "Draft");
      await expect(templateCards(page)).toHaveCount(1);
      await expectCard(page, discharge);

      await chooseFilter(page, "Draft", "All Statuses");
      await expect(templateCards(page)).toHaveCount(3);
    });

    await test.step("The type filter lists only that report type", async () => {
      await chooseFilter(page, "All Types", "Patient Summary");
      await expect(templateCards(page)).toHaveCount(1);
      await expectCard(page, summary);
      await chooseFilter(page, "Patient Summary", "All Types");
      await expect(templateCards(page)).toHaveCount(3);
    });

    await test.step("A search without matches says so and offers no create link", async () => {
      await search.fill(faker.string.uuid());
      await expect(templateCards(page)).toHaveCount(0);
      await expect(
        page.getByText("No templates found", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("No templates match your search criteria.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Create Your First Template" }),
      ).toHaveCount(0);
      await search.clear();
    });

    await test.step("Edit opens the template in the Template Builder", async () => {
      await templateCard(page, discharge.name)
        .getByRole("link", { name: "Edit" })
        .click();
      await expect(page).toHaveURL(
        `/facility/${facility.id}/template/builder/${discharge.slug}`,
      );
      await expect(
        page.getByRole("heading", { name: "Template Builder" }),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Template Name" }),
      ).toHaveValue(discharge.name);
      await expect(page.getByRole("textbox", { name: "Slug" })).toHaveValue(
        discharge.slug_config.slug_value,
      );
    });
  });

  test("a facility without templates offers to create the first one", async ({
    page,
    request,
  }) => {
    const facility = await createFacility(request);

    await test.step("The empty list explains templates", async () => {
      await page.goto(`/facility/${facility.id}/template`);
      await expect(
        page.getByText("No templates found", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "Create and manage templates for generating standardized reports and clinical documentation.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(templateCards(page)).toHaveCount(0);
    });

    await test.step("Create Your First Template opens an empty builder", async () => {
      await page
        .getByRole("link", { name: "Create Your First Template" })
        .click();
      await expect(page).toHaveURL(`/facility/${facility.id}/template/builder`);
      await expect(
        page.getByRole("heading", { name: "Template Builder" }),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Template Name" }),
      ).toHaveValue("");
    });
  });

  test("staff can list the templates but not create or edit them", async ({
    browser,
    request,
  }) => {
    const facility = await createFacility(request);
    const template = await createReportTemplate(facility.id, {
      name: `E2E Staff Tpl ${faker.string.alphanumeric(6)}`,
    });
    const staff = await createRoleUser({
      role: "Staff",
      facilityId: facility.id,
    });
    const { context, page } = await newSignedInPage(browser, staff);
    try {
      await test.step("Staff see the facility's template", async () => {
        await page.goto(`/facility/${facility.id}/template`);
        await expect(
          page.getByRole("heading", { name: "Templates", exact: true }),
        ).toBeVisible();
        await expectCard(page, template);
      });

      await test.step("Edit and Create Template are not offered", async () => {
        await expect(
          templateCard(page, template.name).getByRole("link", { name: "Edit" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("link", { name: "Create Template" }),
        ).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });
});
