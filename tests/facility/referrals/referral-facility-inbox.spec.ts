import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createDepartment, createFacility } from "tests/helper/facilitySeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { createReferralFixture } from "tests/helper/referrals";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

import { referralRow } from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

test("a receiving doctor's facility referrals list shows only referrals addressed to the facility", async ({
  browser,
  request,
}) => {
  const receivingFacility = await createFacility(request, {
    name: `Receiving hospital ${faker.string.alphanumeric(8)}`,
  });
  const department = await createDepartment(request, receivingFacility.id, {
    name: `Nephrology ${faker.string.alphanumeric(8)}`,
  });
  const doctor = await createRoleUser({
    role: "Doctor",
    facilityId: receivingFacility.id,
  });
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(getFacilityId());
  const toFacility = await createReferralFixture(request, {
    patientId,
    encounterId,
    destinationFacilityId: receivingFacility.id,
  });
  const toDepartment = await createReferralFixture(request, {
    patientId,
    encounterId,
    destinationFacilityId: receivingFacility.id,
    destinationDepartmentId: department.id,
  });
  const { context, page } = await newSignedInPage(browser, doctor);
  try {
    await test.step("Open Referrals from the facility's sidebar", async () => {
      await page.goto(`/facility/${receivingFacility.id}/overview`);
      const sidebarToggle = page.getByRole("button", {
        name: "Toggle Sidebar",
        exact: true,
      });
      if ((await sidebarToggle.getAttribute("aria-expanded")) === "false") {
        await sidebarToggle.click();
      }
      await page.getByRole("link", { name: "Referrals", exact: true }).click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === `/facility/${receivingFacility.id}/referrals` &&
          !url.searchParams.has("referralDepartment"),
      );
    });

    await test.step("Without a department, it lists the facility's own referrals", async () => {
      await expect(
        page.getByText(
          "Showing referrals addressed directly to this facility. Select a department to view its referrals.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(referralRow(page, toFacility.title)).toContainText(
        "Pending",
      );
      await expect(referralRow(page, toDepartment.title)).toHaveCount(0);
    });
  } finally {
    await context.close();
  }
});
