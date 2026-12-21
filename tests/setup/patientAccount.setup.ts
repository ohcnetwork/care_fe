import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import fs from "fs";
import path from "path";
import { createAccount } from "tests/helper/billing";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

test("find or create the patient's open account and save its id", async ({
  request,
}) => {
  const facilityId = getFacilityId();
  const patientId = getPatientId();

  // Billing flows need an active account that is still open. The fixtures can
  // leave the patient's active account mid-billing, so look for an open one
  // and create it when there is none.
  const response = await request.get(
    `${getApiUrl()}/api/v1/facility/${facilityId}/account/`,
    {
      headers: getApiHeaders(),
      params: {
        patient: patientId,
        status: "active",
        billing_status: "open",
        limit: 1,
        // The oldest: a re-run (tests/support/accountId.ts) on a database
        // other specs have used finds the same account, not one of theirs.
        ordering: "created_date",
      },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
  const { results } = (await response.json()) as { results: { id: string }[] };
  const accountId =
    results[0]?.id ??
    (
      await createAccount(facilityId, patientId, {
        name: faker.finance.accountName(),
      })
    ).id;

  const metaPath = path.resolve("tests/.auth/accountMeta.json");
  fs.writeFileSync(metaPath, JSON.stringify({ id: accountId }, null, 2));
  console.log(`✅ Account saved: ${accountId}`);
});
