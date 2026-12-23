import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { getFieldErrorMessage } from "tests/helper/error";
import { createFacility } from "tests/helper/facilitySeed";
import { createTestPatient } from "tests/helper/patient";
import { readPrintedText } from "tests/helper/printPdf";
import {
  createReportTemplate,
  getReportTemplate,
  reportTemplateBody,
  uniqueTemplateSlug,
} from "tests/helper/reportTemplates";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { expectedSlug } from "tests/helper/utils";

test.use({ storageState: "tests/.auth/user.json" });

// Each test works in a facility of its own, so the templates it saves are
// the only ones offered under Generate Report there.

const SLUG_LENGTH_ERROR =
  "Must be at least 5 characters and at most 50 characters";
const SLUG_FORMAT_ERROR =
  "Slug must only contain letters, numbers, underscores, and hyphens, and must start and end with a letter or number";

function builderFields(page: Page) {
  return {
    name: page.getByRole("textbox", { name: "Template Name" }),
    slug: page.getByRole("textbox", { name: "Slug" }),
    status: page.getByRole("combobox", { name: "Status" }),
    format: page.getByRole("combobox", { name: "Default Format" }),
    reportType: page.getByRole("combobox", { name: "Report Type" }),
    context: page.getByRole("combobox", { name: "Select Context" }),
    body: page.getByRole("textbox", { name: "Template HTML" }),
    save: page.getByRole("button", { name: "Save Template" }),
    preview: page.getByRole("button", { name: "Preview Template" }),
    clearPreview: page.getByRole("button", { name: "Clear Preview" }),
  };
}

async function choose(page: Page, combobox: string, option: string) {
  await page.getByRole("combobox", { name: combobox }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function openBuilder(page: Page, facilityId: string, slug?: string) {
  await page.goto(
    `/facility/${facilityId}/template/builder${slug ? `/${slug}` : ""}`,
  );
  await expect(
    page.getByRole("heading", { name: "Template Builder" }),
  ).toBeVisible();
}

/** Waits for the template list request that Generate Report sends. */
function activeTemplatesRequest(page: Page, templateType: string) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/v1/template/" &&
      url.searchParams.get("template_type") === templateType &&
      url.searchParams.get("status") === "active"
    );
  });
}

test.describe("Report template builder", () => {
  test("creates a template from the builder with context fields and validation", async ({
    page,
    request,
  }) => {
    const facility = await createFacility(request);
    const existing = await createReportTemplate(facility.id);
    const name = `E2E Builder ${faker.string.alphanumeric(6)} Summary!`;
    const slugValue = uniqueTemplateSlug("e2e-builder");
    const fields = builderFields(page);
    const posts: string[] = [];
    page.on("request", (req) => {
      if (
        req.method() === "POST" &&
        new URL(req.url()).pathname === "/api/v1/template/"
      ) {
        posts.push(req.postData() ?? "");
      }
    });

    await test.step("Create Template opens an empty builder with the defaults", async () => {
      await page.goto(`/facility/${facility.id}/template`);
      await page.getByRole("link", { name: "Create Template" }).click();
      await expect(page).toHaveURL(`/facility/${facility.id}/template/builder`);
      await expect(fields.name).toHaveValue("");
      await expect(fields.status).toHaveText("Draft");
      await expect(fields.format).toHaveText("HTML");
      await expect(fields.reportType).toHaveText("Select Report Type");
      await expect(fields.context).toHaveText("Select Context");
      // A new template starts with a sample discharge summary.
      await expect(fields.body).toHaveValue(/<h1>Discharge Summary<\/h1>/);
    });

    await test.step("Saving an empty form shows the required fields and sends nothing", async () => {
      await fields.save.click();
      await expect(getFieldErrorMessage(fields.name)).toHaveText(
        "This field is required",
      );
      await expect(getFieldErrorMessage(fields.slug)).toHaveText(
        SLUG_LENGTH_ERROR,
      );
      await expect(getFieldErrorMessage(fields.reportType)).toHaveText(
        "This field is required",
      );
      await expect(getFieldErrorMessage(fields.context)).toHaveText(
        "This field is required",
      );
      expect(posts).toHaveLength(0);
    });

    await test.step("The slug follows the name and must match the slug rules", async () => {
      await fields.name.fill(name);
      await expect(fields.slug).toHaveValue(expectedSlug(name));
      await expect(getFieldErrorMessage(fields.name)).toHaveCount(0);

      await fields.slug.fill("abcd");
      await expect(getFieldErrorMessage(fields.slug)).toHaveText(
        SLUG_LENGTH_ERROR,
      );
      await fields.slug.fill("a".repeat(51));
      await expect(getFieldErrorMessage(fields.slug)).toHaveText(
        SLUG_LENGTH_ERROR,
      );
      await fields.slug.fill("-bad-slug");
      await expect(getFieldErrorMessage(fields.slug)).toHaveText(
        SLUG_FORMAT_ERROR,
      );
      await fields.slug.fill("bad slug!");
      await expect(getFieldErrorMessage(fields.slug)).toHaveText(
        SLUG_FORMAT_ERROR,
      );
      await fields.slug.fill(slugValue);
      await expect(getFieldErrorMessage(fields.slug)).toHaveCount(0);
    });

    await test.step("A report type that does not match the context is refused", async () => {
      await choose(page, "Report Type", "Patient Summary");
      await choose(page, "Select Context", "Encounter Report");
      await expect(
        page.getByText("Report context for encounter-based reports"),
      ).toBeVisible();
      await fields.save.click();
      await expectToast(page, /Report Type and Context are not compatible/);
      await expect(page).toHaveURL(`/facility/${facility.id}/template/builder`);
    });

    await test.step("A slug that the facility already uses is refused", async () => {
      await choose(page, "Report Type", "Discharge Summary");
      await fields.slug.fill(existing.slug_config.slug_value);
      await fields.save.click();
      await expectToast(page, "Slug already exists.");
      await expect(page).toHaveURL(`/facility/${facility.id}/template/builder`);
      await fields.slug.fill(slugValue);
    });

    await test.step("Selecting a field inserts it at the cursor", async () => {
      await fields.body.fill("<p>Class: </p>");
      await page.keyboard.press("End");
      for (let i = 0; i < "</p>".length; i++) {
        await page.keyboard.press("ArrowLeft");
      }
      await page.getByRole("button", { name: /^Encounter Class/ }).click();
      await expect(fields.body).toHaveValue(
        "<p>Class: {{ encounter.encounter_class }}</p>",
      );
    });

    const fullSlug = `f-${facility.id}-${slugValue}`;

    await test.step("Save creates the template and reopens it in the builder", async () => {
      await fields.save.click();
      await expectToast(page, "Report template saved successfully");
      await expect(page).toHaveURL(
        `/facility/${facility.id}/template/builder/${fullSlug}`,
      );
      await expect(fields.name).toHaveValue(name);
      await expect(fields.slug).toHaveValue(slugValue);
      await expect(fields.slug).toBeDisabled();
      await expect(fields.body).toHaveValue(
        "<p>Class: {{ encounter.encounter_class }}</p>",
      );
      await expect(fields.context).toHaveText("Encounter Report");

      const saved = await getReportTemplate(fullSlug);
      expect(saved).toMatchObject({
        name,
        status: "draft",
        default_format: "html",
        template_type: "discharge_summary",
        context: "encounter_base",
        template_data: "<p>Class: {{ encounter.encounter_class }}</p>",
      });
    });

    await test.step("The new template is listed on the Templates page", async () => {
      await page.goto(`/facility/${facility.id}/template`);
      const card = page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByText(name, { exact: true }) });
      await expect(card).toContainText(fullSlug);
      await expect(card).toContainText("Draft");
      await expect(card).toContainText("HTML");
      await expect(card).toContainText("Discharge Summary");
    });
  });

  test("editing keeps the slug locked and the status controls Generate Report", async ({
    page,
    request,
  }) => {
    const facility = await createFacility(request);
    const template = await createReportTemplate(facility.id, {
      status: "draft",
    });
    const patientId = await createTestPatient("Template Status");
    const encounterId = await createTestEncounter(facility.id, patientId);
    const reportsUrl = `/facility/${facility.id}/patient/${patientId}/encounter/${encounterId}/files?file=reports`;
    const generate = page.getByRole("link", { name: "Generate Report" });
    const fields = builderFields(page);
    const renamed = `${template.name} Renamed`;

    async function openReports() {
      const templates = activeTemplatesRequest(page, "discharge_summary");
      await page.goto(reportsUrl);
      await expect(
        page.getByText("No reports found", { exact: true }),
      ).toBeVisible();
      return (await templates).json() as Promise<{ count: number }>;
    }

    await test.step("A Draft template is not offered under Generate Report", async () => {
      expect((await openReports()).count).toBe(0);
      await expect(generate).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Generate Report" }),
      ).toHaveCount(0);
    });

    await test.step("The builder opens the template with the slug locked", async () => {
      await openBuilder(page, facility.id, template.slug);
      await expect(fields.name).toHaveValue(template.name);
      await expect(fields.slug).toHaveValue(template.slug_config.slug_value);
      await expect(fields.slug).toBeDisabled();
      await expect(fields.status).toHaveText("Draft");
      await expect(fields.format).toHaveText("PDF");
      await expect(fields.reportType).toHaveText("Discharge Summary");
      await expect(fields.context).toHaveText("Encounter Report");
    });

    await test.step("Renaming and making it Active saves both", async () => {
      await fields.name.fill(renamed);
      await choose(page, "Status", "Active");
      await fields.save.click();
      await expectToast(page, "Report template updated successfully");
      await page.reload();
      await expect(fields.name).toHaveValue(renamed);
      await expect(fields.status).toHaveText("Active");
      await expect(fields.slug).toHaveValue(template.slug_config.slug_value);
    });

    await test.step("An Active template is offered under Generate Report", async () => {
      expect((await openReports()).count).toBe(1);
      // With one Active template the button links straight to its viewer.
      await expect(generate).toHaveAttribute(
        "href",
        `/facility/${facility.id}/patient/${patientId}/encounter/${encounterId}/report/template/${template.slug}`,
      );
    });

    await test.step("A Retired template is no longer offered", async () => {
      await openBuilder(page, facility.id, template.slug);
      await expect(fields.status).toHaveText("Active");
      await choose(page, "Status", "Retired");
      await fields.save.click();
      await expectToast(page, "Report template updated successfully");
      expect((await getReportTemplate(template.slug)).status).toBe("retired");

      expect((await openReports()).count).toBe(0);
      await expect(generate).toHaveCount(0);
    });
  });

  test("preview fills sample values, clears back to the body and never saves", async ({
    page,
    request,
  }) => {
    const facility = await createFacility(request);
    const marker = `E2E Preview ${faker.string.alphanumeric(6)}`;
    const savedBody = reportTemplateBody(marker);
    const template = await createReportTemplate(facility.id, {
      format: "html",
      templateData: savedBody,
    });
    const editedBody = savedBody.replace(
      "</body>",
      "<p>Unsaved line</p>\n</body>",
    );
    const fields = builderFields(page);
    // The preview's heading is a paragraph; the button has the same text.
    const previewHeading = page
      .getByRole("paragraph")
      .filter({ hasText: /^Preview Template$/ });

    await openBuilder(page, facility.id, template.slug);
    await expect(fields.body).toHaveValue(savedBody);
    await fields.body.fill(editedBody);

    await test.step("An HTML preview fills the fields with sample values", async () => {
      await fields.preview.click();
      await expectToast(page, "Template preview generated successfully");
      await expect(previewHeading).toBeVisible();
      await expect(fields.body).toHaveCount(0);
      // The sample value of the encounter class is "Outpatient".
      await expect(page.getByRole("heading", { name: marker })).toBeVisible();
      await expect(page.getByText("Class: Outpatient")).toBeVisible();
      await expect(page.getByText("Unsaved line")).toBeVisible();
      await expect(fields.preview).toBeDisabled();
      await expect(fields.clearPreview).toBeEnabled();
    });

    await test.step("Clear Preview shows the template body again", async () => {
      await fields.clearPreview.click();
      await expect(fields.body).toHaveValue(editedBody);
      await expect(previewHeading).toHaveCount(0);
      await expect(fields.preview).toBeEnabled();
      await expect(fields.clearPreview).toBeDisabled();
    });

    await test.step("A PDF preview shows the same content in a frame", async () => {
      await choose(page, "Default Format", "PDF");
      await fields.preview.click();
      await expectToast(page, "Template preview generated successfully");
      const frame = page.locator('iframe[title="Preview Template"]');
      await expect(frame).toBeAttached();
      const text = await readPrintedText(
        page,
        'iframe[title="Preview Template"]',
      );
      expect(text).toContain(marker);
      expect(text).toContain("Class: Outpatient");
      expect(text).toContain("Unsaved line");
      await fields.clearPreview.click();
      await expect(fields.body).toHaveValue(editedBody);
    });

    await test.step("A broken template body makes the preview fail", async () => {
      const preview = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/template/preview/",
      );
      await fields.body.fill("{% if encounter.status %}<p>never closed</p>");
      await fields.preview.click();
      expect((await preview).ok()).toBe(false);
      // The builder reports any failed request as "Request Failed".
      await expectToast(page, "Request Failed");
      await expect(fields.body).toBeVisible();
      await expect(previewHeading).toHaveCount(0);
      await expect(fields.preview).toBeEnabled();
    });

    await test.step("The preview saved nothing", async () => {
      await page.reload();
      await expect(fields.body).toHaveValue(savedBody);
      await expect(fields.format).toHaveText("HTML");
      expect((await getReportTemplate(template.slug)).template_data).toBe(
        savedBody,
      );
    });
  });

  test("a nurse cannot load the context fields or preview a template", async ({
    browser,
    request,
  }) => {
    const facility = await createFacility(request);
    const template = await createReportTemplate(facility.id, {
      format: "html",
    });
    const nurse = await createRoleUser({
      role: "Nurse",
      facilityId: facility.id,
    });
    const { context, page } = await newSignedInPage(browser, nurse);
    const fields = builderFields(page);
    try {
      await test.step("The nurse can open the template from the list", async () => {
        await page.goto(`/facility/${facility.id}/template`);
        const schema = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/api/v1/template/schema/",
        );
        await page
          .locator('[data-slot="card"]')
          .filter({ has: page.getByText(template.name, { exact: true }) })
          .getByRole("link", { name: "Edit" })
          .click();
        expect((await schema).status()).toBe(403);
        await expect(
          page.getByRole("heading", { name: "Template Builder" }),
        ).toBeVisible();
        await expect(fields.name).toHaveValue(template.name);
      });

      await test.step("Without the template schema there are no contexts or fields", async () => {
        await expect(
          page.getByText("Select a context to view available fields"),
        ).toBeVisible();
        await expect(page.getByText("Fields", { exact: true })).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: /^Encounter Class/ }),
        ).toHaveCount(0);
      });

      await test.step("Preview Template is refused", async () => {
        const preview = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/api/v1/template/preview/",
        );
        await fields.preview.click();
        expect((await preview).status()).toBe(403);
        await expectToast(
          page,
          "You do not have permission to preview templates",
        );
        await expect(fields.body).toBeVisible();
        await expect(
          page.getByRole("paragraph").filter({ hasText: /^Preview Template$/ }),
        ).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });
});
