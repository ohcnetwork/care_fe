import { expect, test } from "@playwright/test";
import {
  adminApiHeaders,
  apiBaseUrl,
  questionBlock,
} from "tests/helper/questionnaireV2";
import {
  createReferralFixture,
  setReferralStatus,
} from "tests/helper/referrals";
import { expectAndDismissToast } from "tests/helper/ui";

import { expectCurrentStep, responsesSection } from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Respond to a referral", () => {
  test("saves a response, then completes the referral with a second one", async ({
    page,
    request,
  }) => {
    const fixture = await createReferralFixture(request);
    await setReferralStatus(request, fixture.referralId, "in_progress");
    const [form] = fixture.responseForms;
    const first = `Start beta blocker ${fixture.suffix}`;
    const second = `Review in six weeks ${fixture.suffix}`;
    const responses = responsesSection(page);
    const saveResponse = page.getByRole("button", {
      name: "Save response",
      exact: true,
    });
    const saveAndComplete = page.getByRole("button", {
      name: "Save response and complete",
      exact: true,
    });
    await page.goto(fixture.path);

    await test.step("Save response keeps the referral In progress", async () => {
      await responses
        .getByRole("link", { name: "Respond", exact: true })
        .click();
      await expect(page).toHaveURL(
        (url) => url.pathname === `${fixture.path}/respond`,
      );
      await questionBlock(page, form.label).getByRole("textbox").fill(first);
      await saveResponse.click();
      await expectAndDismissToast(page, "Form response saved");
      await expect(page).toHaveURL((url) => url.pathname === fixture.path);
      await expectCurrentStep(page, "In progress");
      await expect(
        responses
          .getByRole("region", { name: form.title, exact: true })
          .getByText(first, { exact: true }),
      ).toBeVisible();
      await expect(
        responses.getByRole("link", { name: "Respond", exact: true }),
      ).toHaveCount(0);
      await expect(
        responses.getByText("This referral is completed.", { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("Save response and complete finishes the referral", async () => {
      await responses
        .getByRole("link", { name: "Add response", exact: true })
        .click();
      await expect(page).toHaveURL(
        (url) => url.pathname === `${fixture.path}/respond`,
      );
      await questionBlock(page, form.label).getByRole("textbox").fill(second);
      await saveAndComplete.click();
      await expectAndDismissToast(
        page,
        "Response saved and referral completed",
      );
      await expect(page).toHaveURL((url) => url.pathname === fixture.path);
      await expectCurrentStep(page, "Completed");
      await expect(
        responses.getByText("This referral is completed.", { exact: true }),
      ).toBeVisible();
      await expect(
        responses.getByRole("heading", { name: /^Responses\s*· 2$/ }),
      ).toBeVisible();
      await expect(responses.getByText(second, { exact: true })).toBeVisible();
      const saved = await request.get(
        `${apiBaseUrl()}/api/v1/referral/${fixture.referralId}/`,
        { headers: adminApiHeaders() },
      );
      expect(saved.ok()).toBeTruthy();
      const referral = (await saved.json()) as {
        status: string;
        questionnaire_responses: {
          questionnaire_type: string;
          status: string;
        }[];
      };
      expect(referral.status).toBe("completed");
      expect(
        referral.questionnaire_responses.filter(
          (item) =>
            item.questionnaire_type === "response" &&
            item.status === "completed",
        ),
      ).toHaveLength(2);
    });

    await test.step("A completed referral can take another response but not be completed again", async () => {
      await responses
        .getByRole("link", { name: "Add response", exact: true })
        .click();
      await expect(page).toHaveURL(
        (url) => url.pathname === `${fixture.path}/respond`,
      );
      await expect(
        questionBlock(page, form.label).getByRole("textbox"),
      ).toBeVisible();
      await expect(saveResponse).toBeVisible();
      await expect(saveAndComplete).toHaveCount(0);
    });
  });

  test("offers a form picker or explains that no response form is configured", async ({
    page,
    request,
  }) => {
    await test.step("Two response forms are offered in a Form picker", async () => {
      const fixture = await createReferralFixture(request, {
        responseForms: 2,
      });
      const [firstForm, secondForm] = fixture.responseForms;
      await page.goto(`${fixture.path}/respond`);
      const respond = page.getByRole("region", {
        name: "Respond",
        exact: true,
      });
      const picker = respond.getByRole("combobox", {
        name: "Form",
        exact: true,
      });
      // The page lists the forms in the order the API returns them, which
      // need not be their creation order: pick the one not selected.
      await expect(picker).toContainText("· Response");
      const [current, other] = (await picker.textContent())?.includes(
        secondForm.title,
      )
        ? [secondForm, firstForm]
        : [firstForm, secondForm];
      await expect(
        questionBlock(page, current.label).getByRole("textbox"),
      ).toBeVisible();
      await picker.click();
      await expect(page.getByRole("option")).toHaveCount(2);
      for (const form of [firstForm, secondForm]) {
        await expect(
          page.getByRole("option", { name: `${form.title} · Response` }),
        ).toBeVisible();
      }
      await page
        .getByRole("option", { name: `${other.title} · Response` })
        .click();
      await expect(
        questionBlock(page, other.label).getByRole("textbox"),
      ).toBeVisible();
      await expect(questionBlock(page, current.label)).toHaveCount(0);
    });

    await test.step("Without a response form the page says so and cannot save", async () => {
      const fixture = await createReferralFixture(request, {
        responseForms: 0,
      });
      await page.goto(`${fixture.path}/respond`);
      const respond = page.getByRole("region", {
        name: "Respond",
        exact: true,
      });
      await expect(
        respond.getByText("No active forms are configured for this referral.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Save response", exact: true }),
      ).toBeDisabled();
      await expect(
        page.getByRole("button", {
          name: "Save response and complete",
          exact: true,
        }),
      ).toHaveCount(0);
    });
  });
});
