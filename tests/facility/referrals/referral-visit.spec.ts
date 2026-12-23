import { faker } from "@faker-js/faker";
import { facilityDay } from "tests/helper/appointments";
import {
  createDepartment,
  createFacility,
  createHealthcareService,
} from "tests/helper/facilitySeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  createReferralFixture,
  setReferralStatus,
} from "tests/helper/referrals";
import { createSchedule } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

function visitSection(page: Page): Locator {
  return page.getByRole("region", {
    name: "Appointment and visit",
    exact: true,
  });
}

function startConsultation(page: Page): Locator {
  return page.getByRole("button", { name: "Start Consultation", exact: true });
}

function bookAppointment(page: Page): Locator {
  return page.getByRole("link", { name: "Book appointment", exact: true });
}

/** Another facility with a department, where referrals from the fixture facility arrive. */
async function receivingDepartment(request: APIRequestContext) {
  const facility = await createFacility(request, {
    name: `Receiving hospital ${faker.string.alphanumeric(8)}`,
  });
  const department = await createDepartment(request, facility.id, {
    name: `Receiving clinic ${faker.string.alphanumeric(8)}`,
  });
  return { facility, department };
}

test.describe("Book the referred patient's visit", () => {
  test("offers visit actions only while a cross-facility facility or department referral is open", async ({
    page,
    request,
  }) => {
    const { facility, department } = await receivingDepartment(request);

    await test.step("An open referral to another facility's department offers both actions", async () => {
      const referral = await createReferralFixture(request, {
        destinationFacilityId: facility.id,
        destinationDepartmentId: department.id,
      });
      await page.goto(referral.path);
      const visit = visitSection(page);
      await expect(startConsultation(page)).toBeVisible();
      await expect(bookAppointment(page)).toBeVisible();
      await expect(visit).toBeVisible();
      await expect(
        visit.getByRole("link", { name: "Manage appointment", exact: true }),
      ).toHaveCount(0);

      await setReferralStatus(request, referral.referralId, "cancelled");
      await page.reload();
      await expect(
        page.getByRole("article").getByText("Cancelled", { exact: true }),
      ).toBeVisible();
      await expect(startConsultation(page)).toHaveCount(0);
      await expect(bookAppointment(page)).toHaveCount(0);
      await expect(visitSection(page)).toHaveCount(0);
    });

    await test.step("A referral within the same facility offers neither", async () => {
      const referral = await createReferralFixture(request);
      await page.goto(referral.path);
      await expect(
        page.getByRole("heading", { name: referral.title, level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Start referral", exact: true }),
      ).toBeVisible();
      await expect(startConsultation(page)).toHaveCount(0);
      await expect(bookAppointment(page)).toHaveCount(0);
    });

    await test.step("A referral to an organization offers neither", async () => {
      const organization = await request.post(
        `${apiBaseUrl()}/api/v1/organization/`,
        {
          headers: adminApiHeaders(),
          data: {
            name: `Referral network ${faker.string.alphanumeric(8)}`,
            description: "Organization referral destination",
            org_type: "govt",
            metadata: {},
          },
        },
      );
      expect(organization.ok(), await organization.text()).toBeTruthy();
      const referral = await createReferralFixture(request, {
        destinationOrganizationId: (await organization.json()).id,
      });
      await page.goto(referral.path);
      await expect(
        page.getByRole("heading", { name: referral.title, level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Start referral", exact: true }),
      ).toBeVisible();
      await expect(startConsultation(page)).toHaveCount(0);
      await expect(bookAppointment(page)).toHaveCount(0);
      await expect(visitSection(page)).toHaveCount(0);
    });
  });

  test("reports a failed link after booking and hides visit actions once linked", async ({
    page,
    request,
  }) => {
    test.slow();
    const { facility, department } = await receivingDepartment(request);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const referral = await createReferralFixture(request, {
      patientId,
      encounterId,
      destinationFacilityId: facility.id,
      destinationDepartmentId: department.id,
    });
    const service = await createHealthcareService(request, facility.id, {
      name: `Referral clinic ${referral.suffix}`,
      internalType: "scheduling",
    });
    const start = new Date();
    await createSchedule(request, {
      facilityId: facility.id,
      resourceType: "healthcare_service",
      resourceId: service.id,
      // From today in the facility's time zone, the backend's: the runner's
      // (UTC) date is a day behind it from 00:00 to 05:30 IST.
      day: facilityDay(0),
      until: facilityDay(7),
      start: "08:00",
      end: "18:00",
      slotMinutes: 60,
      tokensPerSlot: 3,
      name: `Consultation ${referral.suffix}`,
    });
    const appointmentsPath = `/facility/${facility.id}/patient/${patientId}/appointments`;
    const resourcesPath = `/api/v1/referral/${referral.referralId}/resources/`;
    const isResourcesUrl = (url: URL) => url.pathname === resourcesPath;
    const booking = page.getByRole("dialog", {
      name: "Book Appointment",
      exact: true,
    });

    await test.step("Book appointment opens booking for the referral at the destination", async () => {
      await page.goto(referral.path);
      await bookAppointment(page).click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === appointmentsPath &&
          url.searchParams.get("referralId") === referral.referralId,
      );
      await expect(
        booking.getByText(`Booking for referral: ${referral.title}`, {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        booking.getByRole("textbox", { name: /reason for visit/i }),
      ).toHaveText(referral.title);
    });

    await test.step("A failed link still books, and says so", async () => {
      let linkAttempts = 0;
      await page.route(isResourcesUrl, async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        linkAttempts++;
        await route.fulfill({ status: 500, json: { detail: "Server error" } });
      });
      await booking
        .getByRole("radio", { name: "Healthcare Service", exact: true })
        .click();
      await booking
        .getByRole("combobox", {
          name: "Select Healthcare Service",
          exact: true,
        })
        .click();
      await page
        .getByRole("option", { name: new RegExp(service.name) })
        .click();
      // Choose a complete future schedule day, clear of time-zone boundaries.
      const appointmentDate = new Date(start);
      appointmentDate.setDate(appointmentDate.getDate() + 2);
      if (appointmentDate.getMonth() !== start.getMonth())
        await booking
          .getByRole("button", { name: "Next Month", exact: true })
          .click();
      await booking
        .getByRole("button", {
          name: new RegExp(`^${appointmentDate.getDate()}\\s+\\d+ left$`),
        })
        .click();
      const confirm = booking.getByRole("button", {
        name: "Confirm Appointment",
        exact: true,
      });
      await expect(confirm).toBeEnabled();
      const created = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.endsWith("/create_appointment/") &&
          response.request().method() === "POST",
      );
      await confirm.click();
      expect((await created).ok()).toBeTruthy();
      await expectToast(page, "Appointment created successfully");
      await expectToast(
        page,
        "The appointment is booked, but linking it to the referral failed. You can retry from the appointment details.",
      );
      expect(linkAttempts).toBe(1);
      await expect(page).toHaveURL((url) =>
        url.pathname.startsWith(`${appointmentsPath}/`),
      );
      await page.unroute(isResourcesUrl);
    });

    await test.step("Link the booked appointment from its page", async () => {
      await page.reload();
      const context = page.getByRole("region", {
        name: "Referral appointment",
        exact: true,
      });
      await expect(
        context.getByText(
          `This appointment has been booked but is not yet linked to ${referral.title}.`,
          { exact: true },
        ),
      ).toBeVisible();
      await context
        .getByRole("button", {
          name: "Link appointment to referral",
          exact: true,
        })
        .click();
      await expect(
        context.getByText(`This appointment is linked to ${referral.title}.`, {
          exact: true,
        }),
      ).toBeVisible();
      const appointments = await request.get(
        `${apiBaseUrl()}/api/v1/facility/${facility.id}/appointments/`,
        {
          headers: adminApiHeaders(),
          params: {
            resource_type: "healthcare_service",
            resource_ids: service.id,
            patient: patientId,
          },
        },
      );
      expect(appointments.ok()).toBeTruthy();
      expect(await appointments.json()).toMatchObject({ count: 1 });
    });

    await test.step("Once linked, the referral offers to manage it instead", async () => {
      await page.goto(referral.path);
      const visit = visitSection(page);
      await expect(
        visit.getByRole("link", { name: "Manage appointment", exact: true }),
      ).toBeVisible();
      await expect(visit).toContainText("Booked");
      await expect(startConsultation(page)).toHaveCount(0);
      await expect(bookAppointment(page)).toHaveCount(0);
    });
  });
});
