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
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";

import { expectCurrentStep, responsesSection } from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

test("a response saved just before the network drops is completed once, without resubmitting", async ({
  browser,
  request,
}) => {
  const fixture = await createReferralFixture(request);
  await setReferralStatus(request, fixture.referralId, "in_progress");
  const [form] = fixture.responseForms;
  const answer = `Continue anticoagulation ${fixture.suffix}`;
  const doctor = await createRoleUser({ role: "Doctor" });
  const { context, page } = await newSignedInPage(browser, doctor);
  const saveResponse = page.getByRole("button", {
    name: "Save response",
    exact: true,
  });
  const saveAndComplete = page.getByRole("button", {
    name: "Save response and complete",
    exact: true,
  });
  const checkSaved = page.getByRole("button", {
    name: "Check saved responses",
    exact: true,
  });
  const responsesUrl = (url: URL) =>
    url.pathname ===
    `/api/v1/referral/${fixture.referralId}/questionnaire_responses/`;
  const readReferral = async () => {
    const response = await request.get(
      `${apiBaseUrl()}/api/v1/referral/${fixture.referralId}/`,
      { headers: adminApiHeaders() },
    );
    expect(response.ok()).toBeTruthy();
    return (await response.json()) as {
      status: string;
      questionnaire_responses: { id: string; questionnaire_type: string }[];
    };
  };
  const savedResponses = async () =>
    (await readReferral()).questionnaire_responses.filter(
      (item) => item.questionnaire_type === "response",
    );
  let posts = 0;
  try {
    await test.step("Answer on the Respond page", async () => {
      await page.goto(fixture.path);
      await responsesSection(page)
        .getByRole("link", { name: "Respond", exact: true })
        .click();
      await expect(page).toHaveURL(
        (url) => url.pathname === `${fixture.path}/respond`,
      );
      await questionBlock(page, form.label).getByRole("textbox").fill(answer);
    });

    await test.step("The network drops after the backend saved the response", async () => {
      await page.route(responsesUrl, async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        posts++;
        // The backend saves the response; the reply never reaches the browser.
        const saved = await route.fetch();
        expect(saved.ok(), await saved.text()).toBeTruthy();
        await context.setOffline(true);
        await route.abort("internetdisconnected");
      });
      await saveAndComplete.click();
      await expect(checkSaved).toBeVisible();
      await expect(saveResponse).toBeDisabled();
      await expect(saveAndComplete).toBeDisabled();
      expect(posts).toBe(1);
      expect(await savedResponses()).toHaveLength(1);
      expect((await readReferral()).status).toBe("in_progress");
    });

    await test.step("Back online, Check saved responses finds the saved response", async () => {
      await context.setOffline(false);
      await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
      // Finding the saved response completes the referral on its own. Fail
      // that first completion so the manual Complete referral path runs.
      let completions = 0;
      await page.route(
        (url) => url.pathname === `/api/v1/referral/${fixture.referralId}/`,
        async (route) => {
          if (route.request().method() !== "PATCH") return route.continue();
          completions++;
          if (completions === 1) return route.abort("connectionreset");
          return route.continue();
        },
      );
      await checkSaved.click();
      await expect(
        page.getByText(
          "Your response is saved. Complete the referral to finish; retrying will not submit the response again.",
          { exact: true },
        ),
      ).toBeVisible();
      // The automatic completion was tried and failed; nothing changed.
      await expect.poll(() => completions).toBe(1);
      await expect(
        page.getByRole("button", { name: "Complete referral", exact: true }),
      ).toBeEnabled();
      expect((await readReferral()).status).toBe("in_progress");
    });

    await test.step("Complete referral completes it with one response", async () => {
      await page
        .getByRole("button", { name: "Complete referral", exact: true })
        .click();
      await expect(page).toHaveURL((url) => url.pathname === fixture.path);
      await expectCurrentStep(page, "Completed");
      await expect(
        responsesSection(page).getByText(answer, { exact: true }),
      ).toHaveCount(1);
      expect(posts).toBe(1);
      const referral = await readReferral();
      expect(referral.status).toBe("completed");
      expect(await savedResponses()).toHaveLength(1);
    });
  } finally {
    await context.close();
  }
});
