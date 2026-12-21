import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Seeded through the API: ordering through the form has its own spec
async function seedServiceRequest(
  facilityId: string,
  encounterId: string,
  title: string,
) {
  const userResponse = await fetch(
    `${apiBaseUrl()}/api/v1/users/getcurrentuser/`,
    { headers: adminApiHeaders() },
  );
  expect(userResponse.ok, await userResponse.clone().text()).toBe(true);
  const { id: requester } = (await userResponse.json()) as { id: string };

  const response = await fetch(
    `${apiBaseUrl()}/api/v1/facility/${facilityId}/service_request/`,
    {
      method: "POST",
      headers: adminApiHeaders(),
      body: JSON.stringify({
        title,
        status: "active",
        intent: "order",
        priority: "routine",
        category: "laboratory",
        do_not_perform: false,
        note: null,
        code: {
          system: "http://snomed.info/sct",
          code: "26604007",
          display: "Complete blood count",
        },
        body_site: null,
        occurance: null,
        patient_instruction: null,
        encounter: encounterId,
        locations: [],
        requester,
      }),
    },
  );
  expect(response.ok, await response.clone().text()).toBe(true);
  return (await response.json()) as { id: string };
}

test("cancels a pending order from its actions menu in the service request form", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const keptTitle = `Kept order ${faker.string.alphanumeric(8)}`;
  const cancelledTitle = `Cancelled order ${faker.string.alphanumeric(8)}`;
  await seedServiceRequest(facilityId, encounterId, keptTitle);
  const cancelled = await seedServiceRequest(
    facilityId,
    encounterId,
    cancelledTitle,
  );

  const panel = page.locator('[data-cy="pending-service-requests"]');
  const dialog = page.getByRole("alertdialog", { name: "Cancel this order?" });
  const openCancelDialog = async () => {
    await panel
      .getByRole("button", { name: `Actions for ${cancelledTitle}` })
      .click();
    await page.getByRole("menuitem", { name: "Cancel order" }).click();
    await expect(dialog).toBeVisible();
  };

  await test.step("Open the pending orders of the encounter", async () => {
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/service_request`,
    );
    await panel
      .getByRole("button", { name: /Pending orders for this patient/ })
      .click();
    await expect(panel.getByText(keptTitle)).toBeVisible();
    await expect(panel.getByText(cancelledTitle)).toBeVisible();
  });

  await test.step("Going back keeps the order", async () => {
    await openCancelDialog();
    await expect(dialog).toContainText(
      `"${cancelledTitle}" will be marked as revoked`,
    );
    await dialog.getByRole("button", { name: "Go Back" }).click();
    await expect(dialog).toBeHidden();
    await expect(panel.getByText(cancelledTitle)).toBeVisible();
  });

  await test.step("Confirming revokes the order and removes it from the list", async () => {
    await openCancelDialog();
    const cancellation = page.waitForRequest(
      (req) =>
        req.method() === "POST" &&
        new URL(req.url()).pathname.endsWith(
          `/service_request/${cancelled.id}/cancel/`,
        ),
    );
    await dialog.getByRole("button", { name: "Cancel order" }).click();
    expect((await cancellation).postDataJSON()).toMatchObject({
      status: "revoked",
    });
    await expectToast(page, "Service request cancelled");
    await expect(panel.getByText(cancelledTitle)).toBeHidden();
    await expect(panel.getByText(keptTitle)).toBeVisible();
  });
});
