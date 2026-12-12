import { faker } from "@faker-js/faker";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { getFacilityId } from "tests/support/facilityId";

// The split view needs a wide screen; the last test covers the narrow one.
test.use({
  storageState: "tests/.auth/user.json",
  viewport: { width: 1440, height: 900 },
});

async function send(
  request: APIRequestContext,
  method: "post" | "patch" | "put",
  path: string,
  data: unknown,
) {
  const response = await request[method](`${apiBaseUrl()}${path}`, {
    headers: adminApiHeaders(),
    data,
  });
  expect(response.ok(), (await response.text()).slice(0, 2000)).toBeTruthy();
  return response.json();
}

interface IssueOptions {
  category: string;
  severity: "high" | "moderate" | "low";
  status?: "draft" | "active";
  note?: string;
  /** The records the issue is about. */
  resources?: { resource_type: string; resource_id: string }[];
}

// The backend API suite owns authorization and validation. These journeys
// protect what a clinician sees and does, through real writes.
test.describe("Encounter detected issues", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  const encounterUrl = (tab: string, search = "") =>
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/${tab}${search}`;

  const createIssue = async (
    request: APIRequestContext,
    { category, severity, status = "active", note, resources }: IssueOptions,
  ): Promise<string> =>
    (
      await send(
        request,
        "post",
        `/api/v1/patient/${patientId}/detected_issue/`,
        {
          category,
          severity,
          status,
          note,
          encounter: encounterId,
          resources,
        },
      )
    ).id;

  /** Orders a fixture medication product on the encounter. */
  const prescribe = async (
    request: APIRequestContext,
    note?: string,
  ): Promise<{ id: string; name: string }> => {
    const products = await request.get(
      `${apiBaseUrl()}/api/v1/product_knowledge/?product_type=medication&limit=1`,
      { headers: adminApiHeaders() },
    );
    const [product] = (await products.json()).results as {
      id: string;
      name: string;
    }[];
    expect(product, "A fixture medication product").toBeTruthy();
    const [order] = await send(
      request,
      "post",
      `/api/v1/patient/${patientId}/medication/request/upsert/`,
      {
        datapoints: [
          {
            status: "active",
            intent: "order",
            category: "inpatient",
            priority: "routine",
            do_not_perform: false,
            requested_product: product.id,
            encounter: encounterId,
            authored_on: new Date().toISOString(),
            create_prescription: {
              alternate_identifier: faker.string.alphanumeric(12),
            },
            note,
            dosage_instruction: [{ as_needed_boolean: false }],
          },
        ],
      },
    );
    return { id: order.id, name: product.name };
  };

  // Every test changes issues, so each gets an encounter of its own.
  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test("reports an issue, records what was done and resolves it", async ({
    page,
  }) => {
    const note = `Two orders of the same drug ${faker.string.alphanumeric(8)}`;
    const mitigation = `Stopped the duplicate order ${faker.string.alphanumeric(8)}`;
    const resolution = `Reviewed with the pharmacist ${faker.string.alphanumeric(8)}`;
    const issues = page.getByRole("region", { name: "Issues", exact: true });
    const detail = page.getByRole("article", {
      name: "Duplicate therapy alert",
      exact: true,
    });

    await page.goto(encounterUrl("detected_issues"));
    await expect(issues.getByText("No active issues")).toBeVisible();

    await test.step("Report an issue; category and severity are required", async () => {
      await page
        .getByRole("button", { name: "Report issue", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Report issue",
        exact: true,
      });
      await dialog
        .getByRole("button", { name: "Report issue", exact: true })
        .click();
      await expect(dialog.getByText("This field is required")).toHaveCount(2);

      await dialog.getByRole("combobox", { name: "Category" }).click();
      await page.getByPlaceholder("Search categories").fill("duplicate ther");
      await page
        .getByRole("option", { name: "Duplicate therapy alert", exact: true })
        .click();
      await dialog.getByRole("radio", { name: "High", exact: true }).click();
      // The rich-text editor loads lazily, in place of a disabled text box.
      const noteEditor = dialog.getByRole("textbox", { name: "Note" });
      await expect(noteEditor).toBeEditable();
      await noteEditor.pressSequentially(note);
      await expect(noteEditor).toHaveText(note);
      await dialog
        .getByRole("button", { name: "Report issue", exact: true })
        .click();
      await expect(dialog).toBeHidden();
    });

    await test.step("The new issue opens beside the list of active issues", async () => {
      await expect(detail).toBeVisible();
      await expect(page).toHaveURL(/[?&]issue=[0-9a-f-]{36}(&|$)/);
      await expect(page.getByRole("tab", { name: /^Active/ })).toContainText(
        "1",
      );
      await expect(
        issues.getByRole("button", { name: /Duplicate therapy alert/ }),
      ).toHaveAttribute("aria-current", "true");
      await expect(
        issues.getByRole("button", { name: /Duplicate therapy alert/ }),
      ).toContainText(note);
      await expect(
        detail.getByRole("region", { name: "Note", exact: true }),
      ).toHaveText(note);
    });

    await test.step("Record a mitigation", async () => {
      await detail
        .getByRole("textbox", { name: "Add mitigation" })
        .fill(mitigation);
      await detail
        .getByRole("button", { name: "Add mitigation", exact: true })
        .click();
      await expect(
        detail
          .getByRole("region", { name: "Mitigations", exact: true })
          .getByText(mitigation),
      ).toBeVisible();
    });

    await test.step("Resolving moves the issue to the history, with its note", async () => {
      await detail
        .getByRole("button", { name: "Mark as resolved", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Mark as resolved",
        exact: true,
      });
      await dialog
        .getByRole("textbox", { name: /What was done/ })
        .fill(resolution);
      await dialog
        .getByRole("button", { name: "Mark as resolved", exact: true })
        .click();
      await expect(dialog).toBeHidden();

      await expect(issues.getByText("No active issues")).toBeVisible();
      await expect(detail.getByText(resolution)).toBeVisible();
      await page.getByRole("tab", { name: /^History/ }).click();
      await expect(page).toHaveURL(/[?&]issueView=closed(&|$)/);
      await expect(
        issues.getByRole("button", { name: /Duplicate therapy alert/ }),
      ).toContainText("Resolved");
    });

    await test.step("The history survives a reload, and the issue can be reopened", async () => {
      await page.reload();
      await expect(page.getByRole("tab", { name: /^History/ })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(detail.getByText(mitigation)).toBeVisible();
      await detail.getByRole("button", { name: "Reopen", exact: true }).click();
      await expect(
        detail.getByRole("button", { name: "Mark as resolved", exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("tab", { name: /^Active/ })).toContainText(
        "1",
      );
    });
  });

  test("lists the open issues on the overview, most severe first", async ({
    page,
    request,
  }) => {
    const low = await createIssue(request, {
      category: "DOSEHINDW",
      severity: "low",
    });
    await createIssue(request, {
      category: "DRG",
      severity: "high",
      status: "draft",
    });
    const moderate = await createIssue(request, {
      category: "ALGY",
      severity: "moderate",
    });
    const widget = page.getByRole("region", {
      name: "Detected issues",
      exact: true,
    });

    await page.goto(encounterUrl("updates"));
    await expect(widget.getByRole("listitem")).toContainText([
      "Drug interaction alert",
      "Allergy alert",
      "High dose for weight alert",
    ]);

    await test.step("Confirm a draft, then withdraw it, without leaving the overview", async () => {
      await widget
        .getByRole("button", { name: /Drug interaction alert/ })
        .click();
      const sheet = page.getByRole("dialog", {
        name: "Detected issue",
        exact: true,
      });
      const confirm = sheet.getByRole("button", {
        name: "Confirm issue",
        exact: true,
      });
      await confirm.click();
      await expect(confirm).toBeHidden();

      await sheet.getByRole("button", { name: "More Actions" }).click();
      await page
        .getByRole("menuitem", { name: "Mark as entered in error" })
        .click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Mark as entered in error" })
        .click();
      await expect(
        sheet.getByRole("button", { name: "Reopen", exact: true }),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Close", exact: true }).click();
      await expect(sheet).toBeHidden();
      await expect(widget.getByRole("listitem")).toContainText([
        "Allergy alert",
        "High dose for weight alert",
      ]);
    });

    await test.step("View all opens the detected issues tab", async () => {
      await widget
        .getByRole("button", { name: "View all issues", exact: true })
        .click();
      await expect(page).toHaveURL(
        (url) => url.pathname === encounterUrl("detected_issues"),
      );
      await expect(
        page.getByRole("region", { name: "Issues", exact: true }),
      ).toContainText("Allergy alert");
    });

    await test.step("With nothing open, the overview has no issues card", async () => {
      for (const issueId of [low, moderate]) {
        await send(
          request,
          "patch",
          `/api/v1/patient/${patientId}/detected_issue/${issueId}/`,
          { status: "inactive" },
        );
      }
      const listed = page.waitForResponse(
        (response) =>
          response.url().includes(`/patient/${patientId}/detected_issue/`) &&
          response.url().includes("status=active"),
      );
      await page.goto(encounterUrl("updates"));
      await listed;
      await expect(
        page.getByRole("heading", { name: "Overview", exact: true }),
      ).toBeVisible();
      await expect(widget).toHaveCount(0);
    });
  });

  test("links a record of the patient to an issue and removes the link", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8).toLowerCase();
    const formTitle = `Medication review ${suffix}`;
    const finding = `Takes two paracetamol products ${suffix}`;
    const questionId = faker.string.uuid();
    const form = await send(request, "post", "/api/v1/questionnaire/", {
      auth_context: "instance",
      slug: `issue-record-${suffix}`,
      title: formTitle,
      description: "Detected issue linked record",
      status: "active",
      subject_type: "encounter",
      actions: [],
      questions: [
        {
          id: questionId,
          link_id: "finding",
          text: "Finding",
          type: "string",
          required: true,
        },
      ],
    });
    await send(request, "post", `/api/v1/questionnaire/${form.id}/submit/`, {
      resource_id: encounterId,
      encounter: encounterId,
      patient: patientId,
      results: [{ question_id: questionId, values: [{ value: finding }] }],
    });
    const issueId = await createIssue(request, {
      category: "DUPTHPY",
      severity: "moderate",
    });

    await page.goto(encounterUrl("detected_issues", `?issue=${issueId}`));
    const records = page
      .getByRole("article", { name: "Duplicate therapy alert", exact: true })
      .getByRole("region", { name: "Linked records", exact: true });
    await expect(
      records.getByText("No records are linked to this issue."),
    ).toBeVisible();

    await test.step("Link the form response", async () => {
      await records
        .getByRole("button", { name: "Link record", exact: true })
        .click();
      const picker = page.getByRole("dialog", {
        name: "Link record",
        exact: true,
      });
      await picker.getByRole("combobox", { name: "Record type" }).click();
      await page.getByRole("option", { name: "Response", exact: true }).click();
      await picker
        .getByRole("button", { name: `Link ${formTitle}`, exact: true })
        .click();
      await expect(picker).toBeHidden();
      await expect(records.getByText(formTitle)).toBeVisible();
    });

    await test.step("Its details open in place", async () => {
      await records
        .getByRole("button", { name: `Details of ${formTitle}`, exact: true })
        .click();
      await expect(records.getByText(finding)).toBeVisible();
    });

    await test.step("A linked record cannot be linked twice", async () => {
      await records
        .getByRole("button", { name: "Link record", exact: true })
        .click();
      const picker = page.getByRole("dialog", {
        name: "Link record",
        exact: true,
      });
      await picker.getByRole("combobox", { name: "Record type" }).click();
      await page.getByRole("option", { name: "Response", exact: true }).click();
      await expect(
        picker.getByRole("button", { name: `Link ${formTitle}`, exact: true }),
      ).toBeDisabled();
      await picker.getByRole("button", { name: "Close" }).first().click();
      await expect(picker).toBeHidden();
    });

    await test.step("Unlink it", async () => {
      await records
        .getByRole("button", { name: `Unlink ${formTitle}`, exact: true })
        .click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Unlink" })
        .click();
      await expect(
        records.getByText("No records are linked to this issue."),
      ).toBeVisible();
    });
  });

  test("links a medication order to an issue", async ({ page, request }) => {
    const note = `After food ${faker.string.alphanumeric(8).toLowerCase()}`;
    const product = await prescribe(request, note);
    const issueId = await createIssue(request, {
      category: "DUPTHPY",
      severity: "moderate",
    });

    await page.goto(encounterUrl("detected_issues", `?issue=${issueId}`));
    const records = page
      .getByRole("article", { name: "Duplicate therapy alert", exact: true })
      .getByRole("region", { name: "Linked records", exact: true });
    await records
      .getByRole("button", { name: "Link record", exact: true })
      .click();
    const picker = page.getByRole("dialog", {
      name: "Link record",
      exact: true,
    });
    // Medication orders are what most issues are about: the picker opens on
    // them, with the orders of this encounter.
    await expect(
      picker.getByRole("combobox", { name: "Record type" }),
    ).toHaveText("Medication request");
    await picker
      .getByRole("button", { name: `Link ${product.name}`, exact: true })
      .click();
    await expect(picker).toBeHidden();

    await expect(records.getByText(product.name)).toBeVisible();
    await records
      .getByRole("button", {
        name: `Details of ${product.name}`,
        exact: true,
      })
      .click();
    await expect(records.getByText(note)).toBeVisible();
  });

  test("shows the issues of a medication order on the order, and reports one from it", async ({
    page,
    request,
  }) => {
    const order = await prescribe(request);
    await createIssue(request, {
      category: "DUPTHPY",
      severity: "moderate",
      resources: [
        { resource_type: "medication_request", resource_id: order.id },
      ],
    });
    const sheet = page.getByRole("dialog", {
      name: "Detected issue",
      exact: true,
    });
    const row = page.getByRole("row").filter({ hasText: order.name });

    await page.goto(encounterUrl("medicines"));

    await test.step("The prescription shows the alert, which opens the issue", async () => {
      await page
        .getByRole("list", { name: "Detected issues", exact: true })
        .getByRole("button", { name: /^Duplicate therapy alert/ })
        .click();
      await expect(
        sheet.getByRole("article", {
          name: "Duplicate therapy alert",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        sheet
          .getByRole("region", { name: "Linked records", exact: true })
          .getByText(order.name),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Close" }).first().click();
      await expect(sheet).toBeHidden();
    });

    await test.step("Report an issue from the order in the Active list", async () => {
      await page.getByRole("tab", { name: "Active", exact: true }).click();
      await expect(
        row.getByRole("button", { name: /^Duplicate therapy alert/ }),
      ).toBeVisible();
      await row.getByRole("button", { name: "More Actions" }).click();
      await page
        .getByRole("menuitem", { name: "Report issue", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Report issue",
        exact: true,
      });
      // The order is linked from the start.
      await expect(
        dialog
          .getByRole("region", { name: "Linked records", exact: true })
          .getByText(order.name),
      ).toBeVisible();
      await dialog.getByRole("combobox", { name: "Category" }).click();
      await page.getByPlaceholder("Search categories").fill("drug interaction");
      await page
        .getByRole("option", { name: "Drug interaction alert", exact: true })
        .click();
      await dialog.getByRole("radio", { name: "High", exact: true }).click();
      await dialog
        .getByRole("button", { name: "Report issue", exact: true })
        .click();
      await expect(dialog).toBeHidden();
    });

    await test.step("The new issue opens; the order shows both, most severe first", async () => {
      await expect(
        sheet.getByRole("article", {
          name: "Drug interaction alert",
          exact: true,
        }),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Close" }).first().click();
      await expect(sheet).toBeHidden();
      await expect(
        row
          .getByRole("list", { name: "Detected issues", exact: true })
          .getByRole("button"),
      ).toHaveText([/^Drug interaction alert/, /^Duplicate therapy alert/]);
    });
  });

  test("leaves resolving and entered in error to the actions that ask first", async ({
    page,
    request,
  }) => {
    const issueId = await createIssue(request, {
      category: "DOSEH",
      severity: "low",
    });

    await page.goto(encounterUrl("detected_issues", `?issue=${issueId}`));
    const detail = page.getByRole("article", {
      name: "High dose alert",
      exact: true,
    });
    await detail.getByRole("button", { name: "More Actions" }).click();
    await page.getByRole("menuitem", { name: "Edit issue" }).click();
    const form = page.getByRole("dialog", { name: "Edit issue", exact: true });
    await form.getByRole("combobox", { name: "Status" }).click();

    await expect(page.getByRole("option")).toHaveText([
      "Draft",
      "Active",
      "Not done",
    ]);
  });

  test("shows the markdown note of an issue, and edits and clears it", async ({
    page,
    request,
  }) => {
    const finding = `Dose above the weight limit ${faker.string.alphanumeric(8)}`;
    const edited = `Weight rechecked; dose still high ${faker.string.alphanumeric(8)}`;
    const issueId = await createIssue(request, {
      category: "DOSEH",
      severity: "low",
      note: `**${finding}**\n\n- Recheck weight\n- Review dose`,
    });
    const issues = page.getByRole("region", { name: "Issues", exact: true });
    const row = issues.getByRole("button", { name: /High dose alert/ });
    const detail = page.getByRole("article", {
      name: "High dose alert",
      exact: true,
    });
    const note = detail.getByRole("region", { name: "Note", exact: true });

    await page.goto(encounterUrl("detected_issues", `?issue=${issueId}`));

    await test.step("The note shows its formatting; the row, its text", async () => {
      await expect(note.locator("strong")).toHaveText(finding);
      await expect(note.getByRole("listitem")).toHaveText([
        "Recheck weight",
        "Review dose",
      ]);
      await expect(row).toContainText(`${finding} Recheck weight Review dose`);
      await expect(row).not.toContainText("**");
    });

    const editNote = async (current: string, value: string) => {
      await detail.getByRole("button", { name: "More Actions" }).click();
      await page.getByRole("menuitem", { name: "Edit issue" }).click();
      const form = page.getByRole("dialog", {
        name: "Edit issue",
        exact: true,
      });
      const editor = form.getByRole("textbox", { name: "Note", exact: true });
      // The editor loads lazily, in place of a disabled text box.
      await expect(editor).toBeEditable();
      await expect(editor).toContainText(current);
      // fill() selects via a DOM range that Lexical may not have synced on a
      // busy main thread; its own select-all updates it synchronously.
      await editor.press("ControlOrMeta+a");
      await editor.press("Backspace");
      await expect(editor).toHaveText("");
      if (value) {
        await editor.pressSequentially(value);
        await expect(editor).toHaveText(value);
      }
      await form
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expect(form).toBeHidden();
    };

    await test.step("Edit the note", async () => {
      await editNote(finding, edited);
      await expect(note).toHaveText(edited);
      await expect(row).toContainText(edited);
    });

    await test.step("Clear the note", async () => {
      await editNote(edited, "");
      await expect(note).toBeHidden();
      await expect(row).not.toContainText(edited);
    });
  });

  test("is read-only once the encounter has ended", async ({
    page,
    request,
  }) => {
    const note = `Obstetrics consulted ${faker.string.alphanumeric(8)}`;
    const issueId = await createIssue(request, {
      category: "PREG",
      severity: "high",
    });
    await send(
      request,
      "post",
      `/api/v1/patient/${patientId}/detected_issue/${issueId}/mitigations/`,
      { note },
    );
    const start = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    await send(request, "put", `/api/v1/encounter/${encounterId}/`, {
      patient: patientId,
      facility: facilityId,
      status: "completed",
      encounter_class: "amb",
      period: { start, end: new Date().toISOString() },
      priority: "routine",
      organizations: [],
    });

    await page.goto(encounterUrl("detected_issues"));
    const detail = page.getByRole("article", {
      name: "Pregnancy alert",
      exact: true,
    });
    await expect(detail.getByText(note)).toBeVisible();
    for (const name of [
      "Report issue",
      "Mark as resolved",
      "Link record",
      "Add mitigation",
      "More Actions",
    ]) {
      await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
        0,
      );
    }

    await page.goto(encounterUrl("updates"));
    const widget = page.getByRole("region", {
      name: "Detected issues",
      exact: true,
    });
    await expect(widget.getByRole("listitem")).toContainText([
      "Pregnancy alert",
    ]);
    await expect(
      widget.getByRole("button", { name: "Report issue", exact: true }),
    ).toHaveCount(0);
  });

  test("does not show an issue of another encounter of the patient", async ({
    page,
    request,
  }) => {
    const issueId = await createIssue(request, {
      category: "ALGY",
      severity: "high",
    });
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    // The helper tries again when the backend is busy with another encounter.
    const pastId = await createTestEncounter(facilityId, patientId, {
      status: "completed",
      period: { start: yesterday, end: yesterday },
    });

    // The encounter history selector keeps the query string, so the issue of
    // the current encounter is still in the URL when a past one is selected.
    await page.goto(
      encounterUrl(
        "detected_issues",
        `?selectedEncounter=${pastId}&issue=${issueId}`,
      ),
    );
    await expect(
      page
        .getByRole("region", { name: "Issues", exact: true })
        .getByText("No active issues"),
    ).toBeVisible();
    await expect(page).not.toHaveURL(/[?&]issue=/);
    await expect(
      page.getByText("Select an issue to see its details."),
    ).toBeVisible();
    await expect(
      page.getByRole("article", { name: "Allergy alert", exact: true }),
    ).toHaveCount(0);

    // The issue is still there on its own encounter.
    await page.goto(encounterUrl("detected_issues", `?issue=${issueId}`));
    await expect(
      page.getByRole("article", { name: "Allergy alert", exact: true }),
    ).toBeVisible();
  });

  test("drops a report in progress when another encounter is selected", async ({
    page,
  }) => {
    const otherId = await createTestEncounter(facilityId, patientId);
    const onOtherEncounter = (url: URL) =>
      url.searchParams.get("selectedEncounter") === otherId;

    await page.goto(encounterUrl("detected_issues"));

    await test.step("Visit the other encounter and come back, so both are loaded", async () => {
      // The tab lists the other encounter's issues only once that encounter
      // has loaded. One that is still loading takes the tab down with it,
      // which would hide the dialog for another reason.
      const otherListed = page.waitForResponse(
        (response) =>
          response.url().includes(`/patient/${patientId}/detected_issue/`) &&
          response.url().includes(`encounter=${otherId}`),
      );
      await page.getByRole("button", { name: /Encounter History/i }).click();
      const history = page.getByRole("dialog");
      await history.locator('button[aria-pressed="false"]:visible').click();
      await expect(page).toHaveURL(onOtherEncounter);
      await otherListed;
      await page.goBack();
      await expect(page).not.toHaveURL(/[?&]selectedEncounter=/);
    });

    const dialog = page.getByRole("dialog", {
      name: "Report issue",
      exact: true,
    });
    await page
      .getByRole("button", { name: "Report issue", exact: true })
      .click();
    await dialog.getByRole("combobox", { name: "Category" }).click();
    await page.getByPlaceholder("Search categories").fill("allergy alert");
    await page
      .getByRole("option", { name: "Allergy alert", exact: true })
      .click();
    await dialog.getByRole("radio", { name: "High", exact: true }).click();

    // The browser can change the encounter behind an open dialog. A report
    // written for one encounter must never be saved on another.
    await page.goForward();
    await expect(page).toHaveURL(onOtherEncounter);
    await expect(dialog).toBeHidden();
    await expect(
      page
        .getByRole("region", { name: "Issues", exact: true })
        .getByText("No active issues"),
    ).toBeVisible();
  });

  test.describe("on a narrow screen", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("opens an issue in a sheet and keeps it in the URL", async ({
      page,
      request,
    }) => {
      const issueId = await createIssue(request, {
        category: "ALGY",
        severity: "high",
      });
      const sheet = page.getByRole("dialog", {
        name: "Detected issue",
        exact: true,
      });

      await page.goto(encounterUrl("detected_issues"));
      const row = page
        .getByRole("region", { name: "Issues", exact: true })
        .getByRole("button", { name: /Allergy alert/ });
      await expect(row).toBeVisible();
      // No issue is opened for the reader: the sheet would cover the list.
      await expect(sheet).toBeHidden();

      await row.click();
      await expect(
        sheet.getByRole("article", { name: "Allergy alert", exact: true }),
      ).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`[?&]issue=${issueId}(&|$)`));

      await sheet.getByRole("button", { name: "Close", exact: true }).click();
      await expect(sheet).toBeHidden();
      await expect(page).not.toHaveURL(/[?&]issue=/);
    });
  });
});
