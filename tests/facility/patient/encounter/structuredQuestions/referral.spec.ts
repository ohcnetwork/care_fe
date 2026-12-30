import { faker } from "@faker-js/faker";
import {
  encounterReferralsUrl,
  referralRow,
} from "tests/facility/referrals/referralUi";
import { pickCalendarDay } from "tests/helper/questionnaire";
import {
  adminApiHeaders,
  apiBaseUrl,
  createFacilityQuestionnaireViaApi,
  questionBlock,
} from "tests/helper/questionnaireV2";
import {
  createReferralAvailabilityFixture,
  createReferralForm,
  updateReferralAvailability,
} from "tests/helper/referrals";
import { expect, test, type Locator, type Page } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

/** Adds a referral to the destination and returns the cards for it. */
async function addReferral(page: Page, question: Locator, name: string) {
  await question
    .getByRole("combobox", { name: "Referral unit", exact: true })
    .click();
  const search = page.getByRole("combobox", {
    name: "Search referral units",
    exact: true,
  });
  await search.fill(name);
  await page.getByRole("option").filter({ hasText: name }).click();
  await expect(search).toBeHidden();
  return question.getByRole("group", { name, exact: true });
}

/** One question of a request form. */
function requestQuestion(text: string, type: string, required = false) {
  return { id: faker.string.uuid(), link_id: text, text, type, required };
}

test.describe("Referral question", () => {
  test("sends the referral with its request form when the questionnaire is saved", async ({
    page,
    request,
  }) => {
    const fixture = await createReferralAvailabilityFixture(request);
    const { facilityId, patientId, encounterId, availabilityName, suffix } =
      fixture;
    const form = await createReferralForm(request, {
      title: `Heart failure form ${suffix}`,
      label: "Symptoms",
      questions: [
        requestQuestion("Symptoms", "string", true),
        requestQuestion("Last seen at", "dateTime"),
      ],
    });
    await updateReferralAvailability(request, fixture.availabilityId, {
      questionnaires: [form.id, fixture.requestForms[0].id].map(
        (questionnaire) => ({ questionnaire, questionnaire_type: "request" }),
      ),
    });
    const title = `Heart failure review ${suffix}`;
    const canvas = page.getByLabel("Form canvas");
    const requestForm = canvas.getByRole("combobox", { name: "Request form" });
    const save = page.getByRole("button", { name: "Save Changes" });
    const symptoms = questionBlock(page, "Symptoms");
    const lastSeen = questionBlock(page, "Last seen at");
    const lastSeenTime = lastSeen.locator('input[type="time"]');
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/referral`,
    );
    const card = await addReferral(page, canvas, availabilityName);

    await test.step("A missed answer is flagged at its own question", async () => {
      const titleInput = card.getByRole("textbox", { name: "Referral title" });
      await expect(titleInput).toHaveValue(availabilityName);
      await expect(titleInput).toHaveAttribute("required");
      await titleInput.fill(title);
      await requestForm.click();
      await page.getByRole("option", { name: form.title }).click();
      await expect(symptoms).toBeVisible();
      await save.click();
      await expect(symptoms.getByRole("alert")).toHaveText(
        "This field is required",
      );
      await expect(symptoms.getByRole("textbox")).toBeFocused();
    });

    await test.step("A resumed draft is not sent while its request form can't load", async () => {
      await symptoms.getByRole("textbox").fill("Breathless at night");
      await pickCalendarDay(lastSeen, page, "today");
      await lastSeenTime.fill("07:05");
      const forms = "**/api/v1/referral_availability/*/questionnaires/**";
      await page.route(forms, (route) =>
        route.fulfill({ status: 500, json: {} }),
      );
      await page.reload();
      await page.getByRole("button", { name: "Resume", exact: true }).click();
      await expect(
        card.getByText("Unable to load referral forms."),
      ).toBeVisible();
      await save.click();
      await expect(
        card.getByText("can't be sent without its request form"),
      ).toBeVisible();
      await page.unroute(forms);
      await card.getByRole("button", { name: "Try Again" }).click();
      await expect(symptoms.getByRole("textbox")).toHaveValue(
        "Breathless at night",
      );
      await expect(lastSeenTime).toHaveValue("07:05");
    });

    await test.step("Picking the same request form again keeps the answers, and saving sends them", async () => {
      await requestForm.click();
      await page.getByRole("option", { name: form.title }).click();
      await save.click();
      await expect(page.getByText("Questionnaire submitted")).toBeVisible();
      await page.goto(
        encounterReferralsUrl(facilityId, patientId, encounterId),
      );
      await referralRow(page, title).getByRole("link", { name: title }).click();
      await expect(page.getByText("Breathless at night")).toBeVisible();
    });
  });

  test("takes a failed save to the referral that still needs an answer", async ({
    page,
    request,
  }) => {
    const fixture = await createReferralAvailabilityFixture(request);
    const { facilityId, patientId, encounterId, availabilityName } = fixture;
    const form = await createReferralForm(request, {
      title: `Urgency form ${fixture.suffix}`,
      label: "Urgent",
      questions: [
        requestQuestion("Urgent", "boolean"),
        {
          ...requestQuestion("Why it is urgent", "string", true),
          enable_when: [
            { question: "Urgent", operator: "equals", answer: "true" },
          ],
        },
      ],
    });
    await updateReferralAvailability(request, fixture.availabilityId, {
      questionnaires: [
        { questionnaire: form.id, questionnaire_type: "request" },
      ],
    });
    const canvas = page.getByLabel("Form canvas");
    const save = page.getByRole("button", { name: "Save Changes" });
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/referral`,
    );
    const cards = await addReferral(page, canvas, availabilityName);
    await addReferral(page, canvas, availabilityName);
    const [first, second] = [cards.nth(0), cards.nth(1)];
    const answer = (card: Locator, name: "Yes" | "No") =>
      card.getByRole("radio", { name, exact: true }).click();
    await answer(second, "No");

    await test.step("The blank request form says so on its own card", async () => {
      await save.click();
      await expect(first.getByRole("alert")).toHaveText(
        `Answer at least one question in the request form for ${availabilityName}.`,
      );
      await expect(first.getByRole("alert")).toBeFocused();
      await expect(second.getByRole("alert")).toHaveCount(0);
    });

    await test.step("An error goes away with the question it belongs to", async () => {
      await answer(first, "Yes");
      await save.click();
      await expect(first.getByLabel("Why it is urgent")).toBeFocused();
      await answer(first, "No");
      await expect(first.getByRole("alert")).toHaveCount(0);
      await save.click();
      await expect(page.getByText("Questionnaire submitted")).toBeVisible();
    });
  });

  test("keeps referrals with the same request form apart in a repeating group", async ({
    page,
    request,
  }) => {
    const { facilityId, patientId, encounterId, availabilityName, suffix } =
      await createReferralAvailabilityFixture(request);
    const questionnaire = await createFacilityQuestionnaireViaApi({
      facilityId,
      title: `Visit ${suffix}`,
      slug: `visit-${suffix}`,
      questions: [
        {
          id: faker.string.uuid(),
          link_id: "referrals",
          text: "Referrals",
          type: "group",
          repeats: true,
          questions: [
            {
              id: faker.string.uuid(),
              link_id: "refer",
              text: "Refer to a service",
              type: "structured",
              structured_type: "referral",
            },
          ],
        },
      ],
    });
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/${questionnaire.id}`,
    );

    const reasons = ["Chest pain on exertion", "Breathless at night"];
    const canvas = page.getByLabel("Form canvas");
    const row = (index: number) =>
      canvas.locator(`[data-group-row="${index}"]`);
    for (const [index, reason] of ["Entered twice", ...reasons].entries()) {
      await canvas.getByRole("button", { name: "Add another" }).click();
      const card = await addReferral(page, row(index), availabilityName);
      await card.getByLabel("Referral reason").fill(reason);
    }
    await canvas
      .getByRole("button", { name: "Remove Referrals (1)", exact: true })
      .click();
    await expect(row(2)).toHaveCount(0);
    for (const [index, reason] of reasons.entries()) {
      await expect(row(index).getByLabel("Referral reason")).toHaveValue(
        reason,
      );
    }
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Questionnaire submitted")).toBeVisible();

    const headers = adminApiHeaders();
    const list = await request.get(
      `${apiBaseUrl()}/api/v1/referral/?encounter=${encounterId}`,
      { headers },
    );
    const { results } = (await list.json()) as { results: { id: string }[] };
    const answers = await Promise.all(
      results.map(async ({ id }) => {
        const referral = await request.get(
          `${apiBaseUrl()}/api/v1/referral/${id}/`,
          { headers },
        );
        const { questionnaire_responses } = await referral.json();
        return questionnaire_responses[0].questionnaire_response.results[0]
          .values[0].value;
      }),
    );
    expect(answers.sort()).toEqual([...reasons].sort());
  });
});
