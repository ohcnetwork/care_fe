import { faker } from "@faker-js/faker";
import { accountListRow } from "tests/helper/accounts";
import { apiRequest } from "tests/helper/api";
import { createAccount } from "tests/helper/billing";
import { createTestPatient } from "tests/helper/patient";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test, type Page } from "tests/test";

/**
 * The patient Accounts tab must not show another patient's accounts while
 * its own list loads (#17734). The list's query key includes the facility and
 * the patient, so each patient gets its own cache entry.
 */

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

const patientAccountsUrl = (patientId: string) =>
  `/facility/${facilityId}/patient/${patientId}/accounts`;

async function seedPatientWithAccount(prefix: string) {
  const id = await createTestPatient(prefix);
  const { name } = await apiRequest<{ name: string }>(
    "GET",
    `/api/v1/patient/${id}/`,
  );
  const account = await createAccount(facilityId, id, {
    name: `${prefix} account ${faker.string.alphanumeric(8)}`,
  });
  return { id, name, account };
}

/**
 * Holds the account list request for `patientId` until the returned
 * `release` is called. `held` resolves once the request has been made.
 */
async function holdAccountList(page: Page, patientId: string) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let markHeld!: () => void;
  const held = new Promise<void>((resolve) => (markHeld = resolve));

  await page.route(
    (url) =>
      url.pathname.endsWith(`/facility/${facilityId}/account/`) &&
      url.searchParams.get("patient") === patientId,
    async (route) => {
      markHeld();
      await released;
      await route.continue();
    },
  );

  return { held, release };
}

test.describe("Patient accounts tab cache", () => {
  test("does not show the previous patient's accounts while loading", async ({
    page,
  }) => {
    const first = await seedPatientWithAccount("E2E Accounts First");
    const second = await seedPatientWithAccount("E2E Accounts Second");

    await page.goto(patientAccountsUrl(first.id));
    await expect(accountListRow(page, first.account.name)).toBeVisible();

    const secondList = await holdAccountList(page, second.id);

    // Switch patients inside the app, so the query cache is kept.
    await page.evaluate((path) => {
      history.pushState({}, "", path);
      dispatchEvent(new PopStateEvent("popstate"));
    }, patientAccountsUrl(second.id));
    await secondList.held;

    await expect(accountListRow(page, first.account.name)).toHaveCount(0);

    secondList.release();

    await expect(accountListRow(page, second.account.name)).toBeVisible();
    await expect(accountListRow(page, first.account.name)).toHaveCount(0);
  });
});
