import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  departmentCards,
  selectDepartment,
} from "tests/helper/departmentSelect";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { adminApiHeaders } from "tests/helper/questionnaireV2";
import {
  apiLogin,
  createRoleUser,
  newSignedInPage,
  rolePermissionSlugs,
} from "tests/helper/roleUser";
import { waitForApiList } from "tests/helper/searchParams";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  addMedicineToForm,
  listEncounterOrders,
  RX_MEDICINES,
} from "../medicine/prescriptionHelpers";
import {
  activeActivityDefinition,
  createTemplateQuestionnaire,
  deleteTemplateButton,
  editTemplateButton,
  expandTemplate,
  fillPageUrl,
  findTemplates,
  medicationQuestion,
  noMatchingTemplates,
  NURSE_USERNAME,
  openTemplates,
  removeItemButton,
  searchTemplates,
  seedTemplate,
  serviceRequestQuestion,
  storageStateHeaders,
  templateCard,
  templateMedicationLabel,
  templatesButton,
  type TemplateQuestionnaire,
} from "./responseTemplateHelpers";

/**
 * Questionnaire response templates in the Medication Request and Service
 * Request questions (docs: "Create a response template", "Apply a response
 * template", "Update or delete a response template").
 *
 * The nurse fills the form; the staff member, who also holds a role in the
 * root organization "Administration", is the other member of the facility.
 * The whitespace-name message of the Save as Template form is covered (as
 * fixme) by medicationRequest.spec.ts "the template name error reads Name is
 * required".
 */

test.use({ storageState: "tests/.auth/nurse.json" });

const NURSE_STATE = "tests/.auth/nurse.json";
const STAFF_STATE = "tests/.auth/staff.json";
const ACCESS_DENIED = "Access Denied to Questionnaire Response Template";

const { aspirin, ibuprofen, senna } = RX_MEDICINES;

function uniqueName(label: string): string {
  return `E2E ${label} ${faker.string.alphanumeric(8)}`;
}

/** A new encounter's fill page of `questionnaire`, opened on `page`. */
async function openFillPage(page: Page, questionnaire: TemplateQuestionnaire) {
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(getFacilityId());
  const url = fillPageUrl(patientId, encounterId, questionnaire.id);
  await page.goto(url);
  await expect(templatesButton(medicationQuestion(page))).toBeVisible();
  return { url, patientId, encounterId };
}

/** Opens `url` in a new context signed in as the staff member. */
async function openAsStaff(page: Page, url: string) {
  const context = await page
    .context()
    .browser()!
    .newContext({ storageState: STAFF_STATE });
  const staffPage = await context.newPage();
  await staffPage.goto(url);
  await expect(templatesButton(medicationQuestion(staffPage))).toBeVisible();
  return { context, staffPage };
}

/** Reopens the fill page and searches its Medication Request templates. */
async function searchMedicationTemplates(
  page: Page,
  url: string,
  name: string,
): Promise<Locator> {
  await page.goto(url);
  const panel = await openTemplates(page, medicationQuestion(page));
  await searchTemplates(page, panel, name);
  return panel;
}

/** The order in which `names` appear in the question, top to bottom. */
async function orderOfItems(
  question: Locator,
  names: string[],
): Promise<string[]> {
  const text = await question.innerText();
  return names
    .filter((name) => text.includes(name))
    .sort((a, b) => text.indexOf(a) - text.indexOf(b));
}

test.describe("Questionnaire response templates", () => {
  test("Save Current saves only the medications kept in Preview and shares them with the chosen department", async ({
    page,
  }) => {
    const questionnaire = await createTemplateQuestionnaire();
    const name = uniqueName("Kept meds");
    const description = faker.lorem.sentence();
    const { url } = await openFillPage(page, questionnaire);
    const meds = medicationQuestion(page);
    const panel = page.getByRole("dialog", { name: "Response Templates" });
    const form = page.getByRole("dialog", { name: "Save as Template" });

    await test.step("Add two medications", async () => {
      await addMedicineToForm(page, aspirin);
      await addMedicineToForm(page, ibuprofen);
      await expect(templatesButton(meds)).toHaveAccessibleName("Templates 2");
    });

    await test.step("Cancel on the Save as Template form saves nothing", async () => {
      await openTemplates(page, meds);
      await expect(panel.getByText("No templates yet")).toBeVisible();
      await panel.getByRole("button", { name: "Save Current 2" }).click();
      await expect(form).toBeVisible();
      await form.getByRole("button", { name: "Cancel" }).click();
      await expect(panel).toBeVisible();
      await expect(panel.getByText("No templates yet")).toBeVisible();
    });

    await test.step("Preview lists both medications; the cross leaves one out", async () => {
      await panel.getByRole("button", { name: "Save Current 2" }).click();
      await expect(
        form.getByRole("heading", { name: "Preview" }),
      ).toBeVisible();
      await expect(form.getByText("Medications to include")).toBeVisible();
      await expect(
        form.getByText(aspirin.display, { exact: true }),
      ).toBeVisible();
      await expect(
        form.getByText(ibuprofen.display, { exact: true }),
      ).toBeVisible();
      await removeItemButton(form, ibuprofen.display).click();
      await expect(
        form.getByText(ibuprofen.display, { exact: true }),
      ).toBeHidden();
      await expect(
        form.getByText(aspirin.display, { exact: true }),
      ).toBeVisible();
    });

    await test.step("Name it, describe it and share it with Administration", async () => {
      await form.getByRole("textbox", { name: "Template Name" }).fill(name);
      await form
        .getByRole("textbox", { name: "Description (Optional)" })
        .fill(description);
      await selectDepartment(page, form, "Administration", { multiple: true });
      await expect(
        departmentCards(form).filter({ hasText: "Administration" }),
      ).toBeVisible();
    });

    await test.step("Create Template returns to the list, which shows the kept medication only", async () => {
      await form.getByRole("button", { name: "Create Template" }).click();
      await expectToast(page, "Template created successfully");
      await expect(form).toBeHidden();
      await expect(panel).toBeVisible();
      const card = templateCard(panel, name);
      await expect(card).toContainText(description);
      await expandTemplate(card);
      await expect(
        card.getByRole("button", { name: new RegExp(`^${aspirin.display}`) }),
      ).toBeVisible();
      await expect(card).not.toContainText(ibuprofen.display);
    });

    await test.step("It is saved with one medication, the description and the department", async () => {
      const saved = await findTemplates(name, storageStateHeaders(NURSE_STATE));
      expect(saved).toHaveLength(1);
      expect(saved[0].description).toBe(description);
      expect(
        saved[0].template_data.medication_request?.map(
          (medication) => medication.medication?.code,
        ),
      ).toEqual([aspirin.code]);
      expect(saved[0].facility_organizations.map((org) => org.name)).toEqual([
        "Administration",
      ]);
      expect(saved[0].users.map((user) => user.username)).toEqual([
        NURSE_USERNAME,
      ]);
    });

    await test.step("A staff member of Administration sees it with the same medication", async () => {
      const { context, staffPage } = await openAsStaff(page, url);
      try {
        const staffPanel = await openTemplates(
          staffPage,
          medicationQuestion(staffPage),
        );
        await searchTemplates(staffPage, staffPanel, name);
        const card = templateCard(staffPanel, name);
        await expandTemplate(card);
        await expect(
          card.getByRole("button", {
            name: new RegExp(`^${aspirin.display}`),
          }),
        ).toBeVisible();
      } finally {
        await context.close();
      }
    });
  });

  test("Add to template: a new template is personal, and adding to a shared template stops sharing it", async ({
    page,
  }) => {
    const questionnaire = await createTemplateQuestionnaire();
    const shared = await seedTemplate({
      questionnaireSlug: questionnaire.slug,
      name: uniqueName("Shared"),
      medications: [aspirin],
      shareWithRoot: true,
    });
    const personalName = uniqueName("Personal");
    const { url } = await openFillPage(page, questionnaire);
    const meds = medicationQuestion(page);
    const addDialog = page.getByRole("dialog", { name: "Add to template" });
    const { context, staffPage } = await openAsStaff(page, url);

    async function openAddToTemplate() {
      await meds.getByRole("button", { name: "Medication actions" }).click();
      await page.getByRole("menuitem", { name: "Add to template" }).click();
      await expect(addDialog).toBeVisible();
      await expect(addDialog).toContainText(ibuprofen.display);
    }

    try {
      await test.step("Before: the staff member sees the shared template", async () => {
        const staffPanel = await openTemplates(
          staffPage,
          medicationQuestion(staffPage),
        );
        await searchTemplates(staffPage, staffPanel, shared.name);
        await expect(templateCard(staffPanel, shared.name)).toBeVisible();
      });

      await test.step("Add a medication to the shared template", async () => {
        await addMedicineToForm(page, ibuprofen);
        await openAddToTemplate();
        await expect(
          addDialog.getByText("or add to existing template"),
        ).toBeVisible();
        const searched = waitForApiList(
          page,
          "/questionnaire_response_template/",
          (params) => params.get("name") === shared.name,
        );
        await addDialog
          .getByRole("textbox", { name: "Search templates" })
          .fill(shared.name);
        await searched;
        await addDialog
          .getByRole("button")
          .filter({ hasText: shared.name })
          .filter({ hasText: "1 medication(s)" })
          .click();
        await expectAndDismissToast(
          page,
          `Medication added to template "${shared.name}"`,
        );
        await expect(addDialog).toBeHidden();
      });

      await test.step("The template now holds both medications", async () => {
        const panel = await openTemplates(page, meds);
        await searchTemplates(page, panel, shared.name);
        const card = templateCard(panel, shared.name);
        await expandTemplate(card);
        await expect(
          card.getByRole("button", { name: templateMedicationLabel(aspirin) }),
        ).toBeVisible();
        await expect(
          card.getByRole("button", {
            name: new RegExp(`^${ibuprofen.display}`),
          }),
        ).toBeVisible();
        await panel.getByRole("button", { name: "Close" }).click();
      });

      await test.step("It is no longer shared: the staff member does not see it", async () => {
        const staffPanel = await searchMedicationTemplates(
          staffPage,
          url,
          shared.name,
        );
        await expect(noMatchingTemplates(staffPanel)).toBeVisible();
        const [saved] = await findTemplates(shared.name, adminApiHeaders());
        expect(saved.facility_organizations).toEqual([]);
        expect(saved.users.map((user) => user.username)).toEqual([
          NURSE_USERNAME,
        ]);
      });

      await test.step("Create New Template starts a template with the medication", async () => {
        await openAddToTemplate();
        await addDialog
          .getByRole("button", { name: /^Create New Template/ })
          .click();
        const createDialog = page.getByRole("dialog", {
          name: "Create New Template",
        });
        const create = createDialog.getByRole("button", {
          name: "Create Template",
        });
        await expect(create).toBeDisabled();
        await createDialog
          .getByRole("textbox", { name: "Template Name" })
          .fill(personalName);
        await expect(create).toBeEnabled();
        await create.click();
        await expectAndDismissToast(
          page,
          `Template "${personalName}" created with medication`,
        );
      });

      await test.step("With no department, only the nurse sees it", async () => {
        const panel = await searchMedicationTemplates(page, url, personalName);
        const card = templateCard(panel, personalName);
        await expandTemplate(card);
        await expect(
          card.getByRole("button", {
            name: new RegExp(`^${ibuprofen.display}`),
          }),
        ).toBeVisible();
        const staffPanel = await searchMedicationTemplates(
          staffPage,
          url,
          personalName,
        );
        await expect(noMatchingTemplates(staffPanel)).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });

  test("Apply adds every medication after the ones already there and saves nothing until the form is submitted", async ({
    page,
  }) => {
    const questionnaire = await createTemplateQuestionnaire();
    const single = await seedTemplate({
      questionnaireSlug: questionnaire.slug,
      name: uniqueName("One med"),
      medications: [senna],
      users: [NURSE_USERNAME],
    });
    const pair = await seedTemplate({
      questionnaireSlug: questionnaire.slug,
      name: uniqueName("Two meds"),
      description: "Pain relief",
      medications: [aspirin, ibuprofen],
      users: [NURSE_USERNAME],
    });
    const { patientId, encounterId } = await openFillPage(page, questionnaire);
    const meds = medicationQuestion(page);

    await test.step("Apply a one-medication template", async () => {
      const panel = await openTemplates(page, meds);
      await expect(
        panel.getByText(
          "Apply a saved template to quickly prefill medication prescriptions",
        ),
      ).toBeVisible();
      await searchTemplates(page, panel, single.name);
      await templateCard(panel, single.name)
        .getByRole("button", { name: "Apply" })
        .click();
      await expectAndDismissToast(
        page,
        "Applied 1 medication(s) from template",
      );
      await expect(panel).toBeHidden();
      await expect(templatesButton(meds)).toHaveAccessibleName("Templates 1");
    });

    await test.step("Expanding the other template lists its two medications", async () => {
      const panel = await openTemplates(page, meds);
      await searchTemplates(page, panel, pair.name);
      const card = templateCard(panel, pair.name);
      await expect(card).toContainText("Pain relief");
      await expandTemplate(card);
      for (const medicine of [aspirin, ibuprofen]) {
        await expect(
          card.getByRole("button", { name: templateMedicationLabel(medicine) }),
        ).toBeVisible();
      }
    });

    await test.step("Apply adds both after the first medication", async () => {
      const panel = page.getByRole("dialog", { name: "Response Templates" });
      await templateCard(panel, pair.name)
        .getByRole("button", { name: "Apply" })
        .click();
      await expectAndDismissToast(
        page,
        "Applied 2 medication(s) from template",
      );
      await expect(panel).toBeHidden();
      await expect(templatesButton(meds)).toHaveAccessibleName("Templates 3");
      await expect
        .poll(() =>
          orderOfItems(meds, [
            ibuprofen.display,
            senna.display,
            aspirin.display,
          ]),
        )
        .toEqual([senna.display, aspirin.display, ibuprofen.display]);
    });

    await test.step("Nothing is saved before the form is submitted", async () => {
      expect(await listEncounterOrders(patientId, encounterId)).toEqual([]);
    });

    await test.step("Submitting saves the three orders as the templates filled them in", async () => {
      await submitAndExpectSuccess(page);
      await expect
        .poll(async () =>
          (await listEncounterOrders(patientId, encounterId))
            .map((order) => order.medication?.code)
            .sort(),
        )
        .toEqual([senna.code, aspirin.code, ibuprofen.code].sort());
      const orders = await listEncounterOrders(patientId, encounterId);
      for (const order of orders) {
        const [instruction] = order.dosage_instruction;
        expect(instruction.timing?.repeat).toMatchObject({
          frequency: 2,
          period: "1",
          period_unit: "d",
          bounds_duration: { value: "5", unit: "d" },
        });
        expect(Number(instruction.dose_and_rate?.dose_quantity?.value)).toBe(1);
      }
    });
  });

  test("selecting one medication of an expanded template adds only that medication", async ({
    page,
  }) => {
    const questionnaire = await createTemplateQuestionnaire();
    const pair = await seedTemplate({
      questionnaireSlug: questionnaire.slug,
      name: uniqueName("Pick one"),
      medications: [aspirin, ibuprofen],
      users: [NURSE_USERNAME],
    });
    const { patientId, encounterId } = await openFillPage(page, questionnaire);
    const meds = medicationQuestion(page);

    await test.step("Select one medication of the expanded template", async () => {
      const panel = await openTemplates(page, meds);
      await searchTemplates(page, panel, pair.name);
      const card = templateCard(panel, pair.name);
      await expandTemplate(card);
      await card
        .getByRole("button", { name: templateMedicationLabel(ibuprofen) })
        .click();
      await expectToast(page, /^Medication added$/);
      // Adding one item keeps the panel open for more.
      await expect(panel).toBeVisible();
      await panel.getByRole("button", { name: "Close" }).click();
    });

    await test.step("Only that medication is added, and nothing is saved", async () => {
      await expect(templatesButton(meds)).toHaveAccessibleName("Templates 1");
      await expect(meds).toContainText(ibuprofen.display);
      await expect(meds).not.toContainText(aspirin.display);
      expect(await listEncounterOrders(patientId, encounterId)).toEqual([]);
    });
  });

  test("a Service Request question lists only service-request templates, applies them and saves new ones", async ({
    page,
  }) => {
    const questionnaire = await createTemplateQuestionnaire();
    const [urinalysis, lipidPanel] = await Promise.all(
      ["Urinalysis", "Lipid Panel"].map(activeActivityDefinition),
    );
    const prefix = uniqueName("Orders");
    const labs = await seedTemplate({
      questionnaireSlug: questionnaire.slug,
      name: `${prefix} labs`,
      activityDefinitions: [urinalysis, lipidPanel],
      users: [NURSE_USERNAME],
    });
    const medicines = await seedTemplate({
      questionnaireSlug: questionnaire.slug,
      name: `${prefix} medicines`,
      medications: [aspirin],
      users: [NURSE_USERNAME],
    });
    const savedName = `${prefix} saved`;
    await openFillPage(page, questionnaire);
    const orders = serviceRequestQuestion(page);

    await test.step("Its panel lists the service-request template and not the medication one", async () => {
      const panel = await openTemplates(page, orders);
      await expect(
        panel.getByText(
          "Apply a saved template to quickly prefill service requests",
        ),
      ).toBeVisible();
      await searchTemplates(page, panel, prefix);
      await expect(templateCard(panel, labs.name)).toBeVisible();
      await expect(templateCard(panel, medicines.name)).toBeHidden();
      const card = templateCard(panel, labs.name);
      await expandTemplate(card);
      await expect(card.getByText("Activity definitions")).toBeVisible();
      for (const title of [urinalysis.title, lipidPanel.title]) {
        await expect(
          card.getByRole("button", { name: title, exact: true }),
        ).toBeVisible();
      }
    });

    await test.step("Apply adds both service requests", async () => {
      const panel = page.getByRole("dialog", { name: "Response Templates" });
      await templateCard(panel, labs.name)
        .getByRole("button", { name: "Apply" })
        .click();
      await expectAndDismissToast(
        page,
        `Applied 2 service request(s) from template "${labs.name}"`,
      );
      await expect(panel).toBeHidden();
      await expect(templatesButton(orders)).toHaveAccessibleName("Templates 2");
      for (const title of [urinalysis.title, lipidPanel.title]) {
        await expect(
          orders.getByRole("button", { name: new RegExp(`^${title}`) }),
        ).toBeVisible();
      }
    });

    await test.step("Save Current makes a service-request template of the kept items", async () => {
      const panel = await openTemplates(page, orders);
      await panel.getByRole("button", { name: "Save Current 2" }).click();
      const form = page.getByRole("dialog", { name: "Save as Template" });
      await expect(
        form.getByText("Activity definitions to include"),
      ).toBeVisible();
      await removeItemButton(form, lipidPanel.title).click();
      await expect(
        form.getByText(lipidPanel.title, { exact: true }),
      ).toBeHidden();
      await form
        .getByRole("textbox", { name: "Template Name" })
        .fill(savedName);
      await form.getByRole("button", { name: "Create Template" }).click();
      await expectAndDismissToast(page, "Template created successfully");
      await searchTemplates(page, panel, savedName);
      const card = templateCard(panel, savedName);
      await expandTemplate(card);
      await expect(
        card.getByRole("button", { name: urinalysis.title, exact: true }),
      ).toBeVisible();
      await expect(card).not.toContainText(lipidPanel.title);
      await panel.getByRole("button", { name: "Close" }).click();
    });

    await test.step("The Medication Request panel lists the medication template only", async () => {
      const panel = await openTemplates(page, medicationQuestion(page));
      await searchTemplates(page, panel, prefix);
      await expect(templateCard(panel, medicines.name)).toBeVisible();
      await expect(templateCard(panel, labs.name)).toBeHidden();
      await expect(templateCard(panel, savedName)).toBeHidden();
    });
  });

  test("editing removes an item, renames and stops sharing; members of the removed department lose the template", async ({
    page,
  }) => {
    // The admin created the template; the staff member, who edits it, sees
    // it only through Administration. The nurse is also listed on it.
    const questionnaire = await createTemplateQuestionnaire();
    const template = await seedTemplate({
      questionnaireSlug: questionnaire.slug,
      name: uniqueName("Before edit"),
      description: "Fever course",
      medications: [aspirin, ibuprofen],
      users: [NURSE_USERNAME],
      shareWithRoot: true,
    });
    const renamed = uniqueName("After edit");
    const { url } = await openFillPage(page, questionnaire);
    const { context, staffPage } = await openAsStaff(page, url);
    const form = staffPage.getByRole("dialog", { name: "Edit Template" });
    const nameBox = form.getByRole("textbox", { name: "Template Name" });
    const puts: string[] = [];
    staffPage.on("request", (request) => {
      if (
        request.method() === "PUT" &&
        request.url().includes("/questionnaire_response_template/")
      ) {
        puts.push(request.url());
      }
    });

    try {
      await test.step("Edit Template opens with the saved details", async () => {
        const panel = await openTemplates(
          staffPage,
          medicationQuestion(staffPage),
        );
        await searchTemplates(staffPage, panel, template.name);
        await editTemplateButton(templateCard(panel, template.name)).click();
        await expect(nameBox).toHaveValue(template.name);
        await expect(
          form.getByRole("textbox", { name: "Description (Optional)" }),
        ).toHaveValue("Fever course");
        await expect(form.getByText("Medications to include")).toBeVisible();
        await expect(
          form.getByText(aspirin.display, { exact: true }),
        ).toBeVisible();
        await expect(
          form.getByText(ibuprofen.display, { exact: true }),
        ).toBeVisible();
        await expect(
          departmentCards(form).filter({ hasText: "Administration" }),
        ).toBeVisible();
      });

      await test.step("An empty name is not saved", async () => {
        await nameBox.fill("");
        await form.getByRole("button", { name: "Save Changes" }).click();
        await expect(nameBox).toHaveAttribute("aria-invalid", "true");
        await expect(form).toBeVisible();
        expect(puts).toHaveLength(0);
      });

      await test.step("Remove a medication, rename and save", async () => {
        await removeItemButton(form, ibuprofen.display).click();
        await expect(
          form.getByText(ibuprofen.display, { exact: true }),
        ).toBeHidden();
        await nameBox.fill(renamed);
        await form.getByRole("button", { name: "Save Changes" }).click();
        await expectAndDismissToast(staffPage, "Template updated successfully");
        await expect(form).toBeHidden();
        expect(puts).toHaveLength(1);
        const panel = staffPage.getByRole("dialog", {
          name: "Response Templates",
        });
        await searchTemplates(staffPage, panel, renamed);
        const card = templateCard(panel, renamed);
        await expandTemplate(card);
        await expect(
          card.getByRole("button", { name: templateMedicationLabel(aspirin) }),
        ).toBeVisible();
        await expect(card).not.toContainText(ibuprofen.display);
        await searchTemplates(staffPage, panel, template.name);
        await expect(noMatchingTemplates(panel)).toBeVisible();
      });

      await test.step("The nurse sees the renamed template with one medication", async () => {
        const panel = await searchMedicationTemplates(page, url, renamed);
        const card = templateCard(panel, renamed);
        await expandTemplate(card);
        await expect(
          card.getByRole("button", { name: templateMedicationLabel(aspirin) }),
        ).toBeVisible();
        await expect(card).not.toContainText(ibuprofen.display);
      });

      await test.step("The staff member removes Administration and so loses the template", async () => {
        const panel = await searchMedicationTemplates(staffPage, url, renamed);
        await editTemplateButton(templateCard(panel, renamed)).click();
        await departmentCards(form)
          .filter({ hasText: "Administration" })
          .getByRole("button", { name: "Remove Administration", exact: true })
          .click();
        await expect(departmentCards(form)).toHaveCount(0);
        await form.getByRole("button", { name: "Save Changes" }).click();
        await expectAndDismissToast(staffPage, "Template updated successfully");
        await expect(noMatchingTemplates(panel)).toBeVisible();
      });

      await test.step("The nurse, listed on the template, still sees it", async () => {
        const panel = await searchMedicationTemplates(page, url, renamed);
        await expect(templateCard(panel, renamed)).toBeVisible();
        const [saved] = await findTemplates(renamed, adminApiHeaders());
        expect(saved.facility_organizations).toEqual([]);
        expect(saved.users.map((user) => user.username)).toEqual([
          NURSE_USERNAME,
        ]);
        expect(
          saved.template_data.medication_request?.map(
            (medication) => medication.medication?.code,
          ),
        ).toEqual([aspirin.code]);
      });
    } finally {
      await context.close();
    }
  });

  test("another member can delete a shared template after confirming, and it is gone for everyone", async ({
    page,
  }) => {
    const questionnaire = await createTemplateQuestionnaire();
    const template = await seedTemplate({
      questionnaireSlug: questionnaire.slug,
      name: uniqueName("Delete me"),
      medications: [aspirin],
      users: [NURSE_USERNAME],
      shareWithRoot: true,
    });
    const { url } = await openFillPage(page, questionnaire);
    const { context, staffPage } = await openAsStaff(page, url);
    const confirm = staffPage.getByRole("alertdialog", {
      name: "Delete Template",
    });

    try {
      const panel = await openTemplates(
        staffPage,
        medicationQuestion(staffPage),
      );
      await searchTemplates(staffPage, panel, template.name);
      const card = templateCard(panel, template.name);

      await test.step("Cancel in the Delete Template dialog keeps the template", async () => {
        await deleteTemplateButton(card).click();
        await expect(confirm).toContainText(
          `Are you sure you want to delete "${template.name}"? This action cannot be undone.`,
        );
        await confirm.getByRole("button", { name: "Cancel" }).click();
        await expect(confirm).toBeHidden();
        await expect(card).toBeVisible();
        expect(
          await findTemplates(template.name, adminApiHeaders()),
        ).toHaveLength(1);
      });

      await test.step("Delete removes it from the staff member's panel", async () => {
        await deleteTemplateButton(card).click();
        await confirm.getByRole("button", { name: /^Delete/ }).click();
        await expectToast(staffPage, "Template deleted successfully");
        await expect(confirm).toBeHidden();
        await expect(noMatchingTemplates(panel)).toBeVisible();
      });

      await test.step("The nurse no longer sees it either", async () => {
        const nursePanel = await searchMedicationTemplates(
          page,
          url,
          template.name,
        );
        await expect(noMatchingTemplates(nursePanel)).toBeVisible();
        expect(await findTemplates(template.name, adminApiHeaders())).toEqual(
          [],
        );
      });
    } finally {
      await context.close();
    }
  });

  test("without Can Create/Update Questionnaire Response Templates a user can apply a template but not save, change or delete one", async ({
    browser,
  }) => {
    const permissions = (await rolePermissionSlugs("Nurse", "FACILITY")).filter(
      (slug) => slug !== "can_write_questionnaire_response_template",
    );
    const user = await createRoleUser({ permissions });
    const session = await apiLogin(user);
    const questionnaire = await createTemplateQuestionnaire();
    const template = await seedTemplate({
      questionnaireSlug: questionnaire.slug,
      name: uniqueName("Read only"),
      medications: [aspirin],
      users: [user.username],
    });
    const attempt = uniqueName("Refused");
    const { context, page } = await newSignedInPage(browser, user);

    try {
      await openFillPage(page, questionnaire);
      const meds = medicationQuestion(page);
      const panel = page.getByRole("dialog", { name: "Response Templates" });

      await test.step("Applying a template needs no template permission", async () => {
        await openTemplates(page, meds);
        await searchTemplates(page, panel, template.name);
        await templateCard(panel, template.name)
          .getByRole("button", { name: "Apply" })
          .click();
        await expectAndDismissToast(
          page,
          "Applied 1 medication(s) from template",
        );
        await expect(templatesButton(meds)).toHaveAccessibleName("Templates 1");
      });

      await test.step("Saving the current medication as a template is refused", async () => {
        await openTemplates(page, meds);
        await panel.getByRole("button", { name: "Save Current 1" }).click();
        const form = page.getByRole("dialog", { name: "Save as Template" });
        await form
          .getByRole("textbox", { name: "Template Name" })
          .fill(attempt);
        await form.getByRole("button", { name: "Create Template" }).click();
        await expectToast(page, ACCESS_DENIED);
        await expectToast(page, "Failed to create template");
        await expect(form).toBeVisible();
        expect(await findTemplates(attempt, session.headers)).toEqual([]);
        await form.getByRole("button", { name: "Cancel" }).click();
      });

      await test.step("Saving changes to a template is refused", async () => {
        await searchTemplates(page, panel, template.name);
        await editTemplateButton(templateCard(panel, template.name)).click();
        const form = page.getByRole("dialog", { name: "Edit Template" });
        await form
          .getByRole("textbox", { name: "Template Name" })
          .fill(attempt);
        await form.getByRole("button", { name: "Save Changes" }).click();
        await expectToast(page, "Failed to update template");
        await expect(form).toBeVisible();
        const [unchanged] = await findTemplates(template.name, session.headers);
        expect(unchanged.name).toBe(template.name);
        await form.getByRole("button", { name: "Cancel" }).click();
      });

      await test.step("Deleting a template is refused", async () => {
        const denied = page
          .locator("li[data-sonner-toast]")
          .filter({ hasText: ACCESS_DENIED });
        // Wait until the earlier denials close so the check below sees this one.
        await expect(denied).toHaveCount(0);
        await searchTemplates(page, panel, template.name);
        await deleteTemplateButton(templateCard(panel, template.name)).click();
        const confirm = page.getByRole("alertdialog", {
          name: "Delete Template",
        });
        const refused = page.waitForResponse(
          (response) =>
            response
              .url()
              .includes(
                `/api/v1/questionnaire_response_template/${template.id}/`,
              ) && response.request().method() === "DELETE",
        );
        await confirm.getByRole("button", { name: /^Delete/ }).click();
        expect((await refused).status()).toBe(403);
        await expect(denied).toBeVisible();
        expect(
          await findTemplates(template.name, session.headers),
        ).toHaveLength(1);
      });
    } finally {
      await context.close();
    }
  });

  test("a template whose items are all removed stays listed, without Apply", async ({
    page,
  }) => {
    test.fixme(
      true,
      "Removing every item hides the template from every panel instead of listing it without Apply (so it can no longer be edited or deleted): the panel lists with key_filter=medication_request (src/components/Questionnaire/ManageResponseTemplatesSheet.tsx:650) and the backend matches that against available_keys, which loses medication_request once the list is empty",
    );
    const questionnaire = await createTemplateQuestionnaire();
    const template = await seedTemplate({
      questionnaireSlug: questionnaire.slug,
      name: uniqueName("Emptied"),
      medications: [aspirin],
      users: [NURSE_USERNAME],
    });
    const { url } = await openFillPage(page, questionnaire);

    const panel = await searchMedicationTemplates(page, url, template.name);
    await editTemplateButton(templateCard(panel, template.name)).click();
    const form = page.getByRole("dialog", { name: "Edit Template" });
    await removeItemButton(form, aspirin.display).click();
    await expect(form.getByText("No items in this template")).toBeVisible();
    await form.getByRole("button", { name: "Save Changes" }).click();
    await expectAndDismissToast(page, "Template updated successfully");

    await searchTemplates(page, panel, template.name);
    const card = templateCard(panel, template.name);
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: "Apply" })).toBeDisabled();
    await expect(
      card.locator('[data-slot="collapsible-trigger"]'),
    ).toHaveAttribute("aria-expanded", "false");
  });
});
