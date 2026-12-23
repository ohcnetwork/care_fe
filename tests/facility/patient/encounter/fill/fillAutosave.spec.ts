import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  draftFormNoteText,
  fillDraftCount,
  settleAutosaveDebounce,
} from "tests/helper/fillDrafts";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  createResponseForm,
  listResponses,
} from "tests/helper/questionnaireResponses";
import {
  getQuestionnaireIdBySlug,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Fill page local autosave", () => {
  test("Minimize and Escape preserve the final edit and confirmed Close discards it without autosaving again", async ({
    page,
  }) => {
    const questionnaireId = await getQuestionnaireIdBySlug(
      "respiratory_status-v3",
    );
    const fillUrl = `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaireId}`;
    await page.goto(fillUrl);
    const input = questionBlock(page, "Note on Bilateral Air Entry").getByRole(
      "textbox",
    );
    // The header buttons say what they do with the draft.
    await expect(
      page.getByRole("button", { name: "Minimize", exact: true }),
    ).toHaveAttribute("title", "Minimize and keep draft");
    await expect(
      page.getByRole("button", { name: "Close", exact: true }),
    ).toHaveAttribute("title", "Close and discard draft");
    await input.fill("Initial saved note");
    await expect
      .poll(() => draftFormNoteText(page, questionnaireId))
      .toBe("Initial saved note");

    await input.fill("Final edit before leaving");
    await page
      .getByRole("button", { name: "Minimize", exact: true })
      .press("Enter");
    await page.waitForURL(/\/updates$/);
    await expect
      .poll(() => draftFormNoteText(page, questionnaireId))
      .toBe("Final edit before leaving");

    await page.goto(fillUrl);
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await expect(input).toHaveValue("Final edit before leaving");

    await page.getByRole("button", { name: "Add questionnaire" }).click();
    const forms = page.getByRole("dialog", { name: "Forms", exact: true });
    await forms.getByPlaceholder("Search Forms").press("Escape");
    await expect(forms).toBeHidden();
    await expect(page).toHaveURL(fillUrl);
    await expect(input).toHaveValue("Final edit before leaving");

    await input.fill("Final edit before Escape");
    await input.press("Escape");
    await page.waitForURL(/\/updates$/);
    await page.goto(fillUrl);
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await expect(input).toHaveValue("Final edit before Escape");

    await page
      .getByRole("button", { name: "Close", exact: true })
      .press("Enter");
    const confirmation = page.getByRole("alertdialog");
    await expect(confirmation).toHaveAccessibleName(
      /^close and discard draft$/i,
    );
    await expect(confirmation).toHaveAccessibleDescription(
      "This will clear the draft and unsaved changes for all forms in this session. To keep your work for later, minimize instead.",
    );
    await confirmation.getByRole("button", { name: "Cancel" }).press("Enter");
    await expect(confirmation).toBeHidden();
    await expect(input).toHaveValue("Final edit before Escape");

    // Close while another autosave is pending; unmount must not restore it.
    await input.fill("Edit to discard before the debounce");
    await page
      .getByRole("button", { name: "Close", exact: true })
      .press("Enter");
    await confirmation
      .getByRole("button", { name: /^Discard\b/ })
      .press("Enter");
    await page.waitForURL(/\/updates$/);
    await settleAutosaveDebounce(page);
    expect(await fillDraftCount(page)).toBe(0);

    await page.goto(fillUrl);
    await expect(input).toHaveValue("");
    await expect(page.getByText(/unsaved entry from/i)).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Resume", exact: true }),
    ).toHaveCount(0);
  });

  test("dismissing the restore prompt persists work typed while autosave was paused", async ({
    page,
  }) => {
    const questionnaireId = await getQuestionnaireIdBySlug(
      "respiratory_status-v3",
    );
    const fillUrl = `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaireId}`;
    await page.goto(fillUrl);
    const input = questionBlock(page, "Note on Bilateral Air Entry").getByRole(
      "textbox",
    );
    await input.fill("Previous session");
    await page.reload();
    await expect(page.getByText(/unsaved entry from/i)).toBeVisible();
    await input.fill("New work while the prompt is visible");
    await settleAutosaveDebounce(page);
    await expect
      .poll(() => draftFormNoteText(page, questionnaireId))
      .toBe("Previous session");

    await page
      .getByRole("button", { name: "Close", exact: true })
      .last()
      .click();
    await expect(page.getByText(/unsaved entry from/i)).toBeHidden();
    await expect
      .poll(() => draftFormNoteText(page, questionnaireId))
      .toBe("New work while the prompt is visible");
    await page.reload();
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await expect(input).toHaveValue("New work while the prompt is visible");
  });

  test("reload prompts to resume, Resume applies the draft, submit clears it", async ({
    page,
  }) => {
    const questionnaireId = await getQuestionnaireIdBySlug(
      "respiratory_status-v3",
    );
    const fillUrl = `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaireId}`;
    const note = faker.lorem.sentence();

    await page.goto(fillUrl);
    const airEntry = questionBlock(page, "Is bilateral air entry present?");
    await expect(airEntry).toBeVisible();
    const textInput = questionBlock(
      page,
      "Note on Bilateral Air Entry",
    ).getByRole("textbox");

    // No draft yet — no Draft chip on the tab, no prompt.
    await expect(
      page.getByRole("tab", { name: /Questionnaire/ }),
    ).not.toContainText("Draft");

    await airEntry.getByRole("radio", { name: "yes", exact: true }).click();
    await textInput.fill(note);

    // Any edit marks the session as a draft.
    await expect(
      page.getByRole("tab", { name: /Questionnaire/ }),
    ).toContainText("Draft");

    // Reload — the pagehide flush persists the pending debounce, but the
    // fresh mount must NOT silently seed the store: it prompts instead.
    await page.reload();
    await expect(
      page.getByText(
        /^You have an unsaved entry from \d{2} \w{3} \d{4}, \d{2}:\d{2} [AP]M\. Resume where you left off\?$/,
      ),
    ).toBeVisible();
    await expect(textInput).toHaveValue("");
    await expect(
      questionBlock(page, "Is bilateral air entry present?").getByRole(
        "radio",
        { name: "yes", exact: true },
      ),
    ).toHaveAttribute("aria-checked", "false");

    // Resume applies the draft into the live store.
    await page.getByRole("button", { name: /resume/i }).click();
    await expect(page.getByText(/unsaved entry from/i)).toBeHidden();
    await expect(textInput).toHaveValue(note);
    await expect(
      questionBlock(page, "Is bilateral air entry present?").getByRole(
        "radio",
        { name: "yes", exact: true },
      ),
    ).toHaveAttribute("aria-checked", "true");
    await expect(
      page.getByRole("tab", { name: /Questionnaire/ }),
    ).toContainText("Draft");

    // Fill the required questions and submit — success clears the draft.
    await questionBlock(page, "Is bilateral air entry present?")
      .getByRole("radio", { name: "no", exact: true })
      .click();
    await questionBlock(page, "Select Modality")
      .getByRole("radio", { name: "invasive", exact: true })
      .click();
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expectToast(page, "Questionnaire submitted successfully");
    await page.waitForURL(/\/updates$/);

    // Back on the fill page: nothing to restore.
    await page.goto(fillUrl);
    await expect(
      questionBlock(page, "Is bilateral air entry present?"),
    ).toBeVisible();
    await expect(page.getByText(/unsaved entry from/i)).toBeHidden();
  });

  test("Discard deletes the draft, a later reload shows no prompt", async ({
    page,
  }) => {
    const questionnaireId = await getQuestionnaireIdBySlug(
      "respiratory_status-v3",
    );
    const fillUrl = `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaireId}`;
    const note = faker.lorem.sentence();

    await page.goto(fillUrl);
    const airEntry = questionBlock(page, "Is bilateral air entry present?");
    await expect(airEntry).toBeVisible();
    const textInput = questionBlock(
      page,
      "Note on Bilateral Air Entry",
    ).getByRole("textbox");

    await airEntry.getByRole("radio", { name: "yes", exact: true }).click();
    await textInput.fill(note);
    await expect(
      page.getByRole("tab", { name: /Questionnaire/ }),
    ).toContainText("Draft");

    await page.reload();
    await expect(page.getByText(/unsaved entry from/i)).toBeVisible();
    await expect(textInput).toHaveValue("");

    // Discard: prompt gone, form stays pristine, chip gone.
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(page.getByText(/unsaved entry from/i)).toBeHidden();
    await expect(textInput).toHaveValue("");
    await expect(
      page.getByRole("tab", { name: /Questionnaire/ }),
    ).not.toContainText("Draft");

    // The draft was deleted, not merely dismissed — a later reload has
    // nothing left to prompt about.
    await page.reload();
    await expect(airEntry).toBeVisible();
    await expect(page.getByText(/unsaved entry from/i)).toBeHidden();
    await expect(textInput).toHaveValue("");
  });

  test("Discard drops only the STORED draft — answers typed while the prompt was pending survive it", async ({
    page,
  }) => {
    // Persistence stands down while the restore prompt is unanswered, so
    // work typed in the meantime exists nowhere but the live store.
    // Discard used to reset the covered forms to a pristine seed, which
    // destroyed exactly that un-persisted work on a button that only
    // promises to drop an old draft.
    const questionnaireId = await getQuestionnaireIdBySlug(
      "respiratory_status-v3",
    );
    const fillUrl = `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaireId}`;
    const staleNote = faker.lorem.sentence();
    const freshNote = `fresh-${faker.string.alphanumeric(10)}`;

    await page.goto(fillUrl);
    const textInput = questionBlock(
      page,
      "Note on Bilateral Air Entry",
    ).getByRole("textbox");
    await textInput.fill(staleNote);
    await expect(
      page.getByRole("tab", { name: /Questionnaire/ }),
    ).toContainText("Draft");

    await page.reload();
    await expect(page.getByText(/unsaved entry from/i)).toBeVisible();

    // Ignore the prompt and type fresh work.
    await textInput.fill(freshNote);

    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(page.getByText(/unsaved entry from/i)).toBeHidden();
    // The fresh work is still on screen…
    await expect(textInput).toHaveValue(freshNote);

    // …and Discard re-armed persistence immediately, so the fresh work is
    // itself recoverable: the old draft is gone, the new one restores it.
    await page.reload();
    await expect(page.getByText(/unsaved entry from/i)).toBeVisible();
    await page.getByRole("button", { name: /resume/i }).click();
    await expect(textInput).toHaveValue(freshNote);
  });

  test("an untouched clinical form writes no draft, however much it prefetches", async ({
    page,
  }) => {
    // The fixed "encounter" questionnaire: its structured widget fetches
    // the encounter and writes it into the response store from a mount
    // effect. That write is not an edit — it is server data arriving — but
    // the draft layer used to count it both as dirty AND as draft content,
    // so merely OPENING this form (the Update Encounter flow, one of the
    // highest-traffic screens) persisted a draft and every later visit
    // opened with a false "unsaved entry" prompt that restored nothing.
    const fillUrl = `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/encounter`;

    await page.goto(fillUrl);
    // The widget has rendered WITH its prefetched row — the encounter
    // class combobox only carries a value once the fetch landed.
    await expect(
      page.getByRole("button", { name: "Save Changes" }),
    ).toBeVisible();
    await expect(page.getByRole("combobox").first()).toBeVisible();

    // Touch nothing. No Draft chip, and nothing in storage after well over
    // AUTOSAVE_DEBOUNCE_MS — the wait has to be explicit: `expect.poll`
    // resolves on its first passing evaluation, so polling for an absence
    // that already holds observes nothing at all.
    await expect(
      page.getByRole("tab", { name: /Questionnaire/ }),
    ).not.toContainText("Draft");
    await settleAutosaveDebounce(page);
    expect(await fillDraftCount(page)).toBe(0);

    // And the next visit is clean — no prompt to answer, nothing to
    // restore.
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Save Changes" }),
    ).toBeVisible();
    await expect(page.getByText(/unsaved entry from/i)).toBeHidden();
    await settleAutosaveDebounce(page);
    expect(await fillDraftCount(page)).toBe(0);
  });

  test("Save waits for the recovered draft to be resumed or discarded", async ({
    page,
  }) => {
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const questionnaireId = await getQuestionnaireIdBySlug(
      "respiratory_status-v3",
    );
    const fillUrl = `/facility/${getFacilityId()}/patient/${patientId}/encounter/${encounterId}/questionnaire/${questionnaireId}`;
    const note = faker.lorem.sentence();
    const submissions: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/v1/batch_requests/"
      ) {
        submissions.push(request.url());
      }
    });

    const textInput = questionBlock(
      page,
      "Note on Bilateral Air Entry",
    ).getByRole("textbox");
    const save = page.getByRole("button", { name: "Save Changes" });

    await test.step("Answer the form until it keeps a draft", async () => {
      await page.goto(fillUrl);
      const airEntry = questionBlock(page, "Is bilateral air entry present?");
      await airEntry.getByRole("radio", { name: "no", exact: true }).click();
      await questionBlock(page, "Select Modality")
        .getByRole("radio", { name: "invasive", exact: true })
        .click();
      await textInput.fill(note);
      await expect(
        page.getByRole("tab", { name: /Questionnaire/ }),
      ).toContainText("Draft");
    });

    await test.step("Save is blocked while the recovered draft is pending", async () => {
      await page.reload();
      const prompt = page.getByText(/unsaved entry from/i);
      await expect(prompt).toBeVisible();
      await save.click();
      await expectToast(
        page,
        "Resume or discard the recovered draft before saving.",
      );
      await expect(prompt).toBeVisible();
      await expect(page).toHaveURL(fillUrl);
      expect(submissions).toHaveLength(0);
      expect(await listResponses(patientId)).toHaveLength(0);
    });

    await test.step("Resume restores the answer and Save submits it", async () => {
      await page.getByRole("button", { name: "Resume", exact: true }).click();
      await expect(textInput).toHaveValue(note);
      await save.click();
      await expectToast(page, "Questionnaire submitted successfully");
      await page.waitForURL(/\/updates$/);
      expect(submissions).toHaveLength(1);
      expect(await listResponses(patientId)).toHaveLength(1);
    });
  });

  test("leaving with unsaved changes asks before discarding them", async ({
    page,
  }) => {
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm();
    const updatesUrl = `/facility/${getFacilityId()}/patient/${patientId}/encounter/${encounterId}/updates`;

    await test.step("Open the form from Forms", async () => {
      await page.goto(updatesUrl);
      await page
        .getByRole("region", { name: "Quick Actions" })
        .getByRole("button", { name: "Forms" })
        .click();
      const forms = page.getByRole("dialog", { name: "Forms", exact: true });
      await forms.getByPlaceholder("Search Forms").fill(form.title);
      await forms.getByRole("option", { name: form.title }).click();
      await expect(
        page.getByRole("heading", { name: form.title, level: 2 }),
      ).toBeVisible();
    });

    const fillUrl = page.url();
    const input = questionBlock(page, "Chief complaint").getByRole("textbox");

    await test.step("Dismissing the leave prompt keeps the answer", async () => {
      await input.fill("Typed but not saved");

      // Browser back is an in-app navigation, so the router asks first.
      const dismissed = page.waitForEvent("dialog");
      await page.evaluate(() => window.history.back());
      const leave = await dismissed;
      expect(leave.type()).toBe("confirm");
      expect(leave.message()).toBe(
        "You have unsaved changes. Are you sure you want to leave?",
      );
      await leave.dismiss();
      await expect(page).toHaveURL(fillUrl);
      await expect(input).toHaveValue("Typed but not saved");
    });

    await test.step("Accepting the leave prompt leaves without saving", async () => {
      const accepted = page.waitForEvent("dialog");
      await page.evaluate(() => window.history.back());
      await (await accepted).accept();
      await expect(page).toHaveURL(updatesUrl);
      expect(await listResponses(patientId)).toHaveLength(0);
    });
  });
});
