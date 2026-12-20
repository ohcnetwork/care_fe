import { faker } from "@faker-js/faker";
import { expect, test, type APIRequestContext } from "@playwright/test";

import { createPractitioner } from "tests/helper/appointments";
import { guardRoute } from "tests/helper/route";
import {
  createTestAppointment,
  ensureTokenCategory,
  generateToken,
  tokenUrl,
} from "tests/helper/scheduling";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";

test.use({ storageState: "tests/.auth/user.json" });

async function createAppointmentWithToken(request: APIRequestContext) {
  const { facilityId, appointment, path } = await createTestAppointment(
    request,
    {
      // A practitioner of its own: the shared admin's schedules would pile
      // up on the day in every run.
      resourceId: (await createPractitioner()).id,
      patientNamePrefix: "Appointment token",
      name: `Token actions ${faker.string.alphanumeric(8)}`,
      sessionName: "Token session",
      reason: "Token actions regression",
      start: "02:00",
      end: "02:30",
    },
  );
  const category = await ensureTokenCategory(request, "practitioner", {
    facilityId,
  });
  const token = await generateToken(request, appointment.id, category.id, {
    facilityId,
    note: `Preserve token note ${faker.string.alphanumeric(8)}`,
  });
  return {
    facilityId,
    headers: getApiHeaders(),
    token,
    appointmentUrl: `${getApiUrl()}/api/v1/facility/${facilityId}/appointments/${appointment.id}/`,
    tokenUrl: tokenUrl(token, facilityId),
    path,
  };
}

// Stop route handlers before the page closes. "wait" would hang on a route a
// handler leaves unanswered on purpose, so errors after the test are ignored.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("cancel an appointment token from its menu and refresh its status without cancelling the appointment", async ({
  page,
  request,
}) => {
  const fixture = await createAppointmentWithToken(request);
  await page.goto(fixture.path);
  const actions = page.getByRole("button", {
    name: "Token actions",
    exact: true,
  });
  await expect(actions).toBeVisible();

  await test.step("The action stays out of printed tokens", async () => {
    await page.emulateMedia({ media: "print" });
    await expect(actions).toBeHidden();
    await page.emulateMedia({ media: "screen" });
  });

  await test.step("Dismissing confirmation leaves the token active", async () => {
    await actions.click();
    await page
      .getByRole("menuitem", { name: "Cancel Token", exact: true })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    const response = await request.get(fixture.tokenUrl, {
      headers: fixture.headers,
    });
    expect((await response.json()).status).toBe("CREATED");
  });

  await test.step("Confirming cancels the token and refreshes the visible appointment", async () => {
    await actions.click();
    await page
      .getByRole("menuitem", { name: "Cancel Token", exact: true })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: /^Cancel Token/ })
      .click();
    await expect(
      page.getByRole("status", { name: "Token status", exact: true }),
    ).toHaveText("Cancelled");
    await expect(actions).toHaveCount(0);

    const response = await request.get(fixture.tokenUrl, {
      headers: fixture.headers,
    });
    expect(await response.json()).toMatchObject({
      status: "CANCELLED",
      note: fixture.token.note,
    });
    const booking = await request.get(fixture.appointmentUrl, {
      headers: fixture.headers,
    });
    expect((await booking.json()).status).toBe("booked");
    await page.reload();
    await expect(
      page.getByRole("status", { name: "Token status", exact: true }),
    ).toHaveText("Cancelled");
    await expect(
      page.getByText("Appointment Booked", { exact: true }),
    ).toBeVisible();
  });
});

test("read-only users have no cancel action and terminal token states remain visible", async ({
  page,
  request,
}) => {
  const fixture = await createAppointmentWithToken(request);
  await page.route(
    "**/api/v1/users/getcurrentuser/",
    guardRoute(async (route) => {
      const response = await route.fetch();
      const user = await response.json();
      await route.fulfill({ json: { ...user, is_superuser: false } });
    }),
  );
  await page.route(
    `**/api/v1/facility/${fixture.facilityId}/`,
    guardRoute(async (route) => {
      const response = await route.fetch();
      const facility = (await response.json()) as { permissions: string[] };
      await route.fulfill({
        json: {
          ...facility,
          permissions: facility.permissions.filter(
            (permission) => permission !== "can_write_token",
          ),
        },
      });
    }),
  );
  await page.goto(fixture.path);
  await expect(
    page.getByText("Appointment Booked", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Token actions", exact: true }),
  ).toHaveCount(0);

  for (const [status, label] of [
    ["CANCELLED", "Cancelled"],
    ["ENTERED_IN_ERROR", "Entered in Error"],
    ["FULFILLED", "Fulfilled"],
  ]) {
    const response = await request.put(fixture.tokenUrl, {
      headers: fixture.headers,
      data: { status, note: fixture.token.note, sub_queue: null },
    });
    expect(response.ok(), await response.text()).toBe(true);
    await page.reload();
    await expect(
      page.getByRole("status", { name: "Token status", exact: true }),
    ).toHaveText(label);
    await expect(
      page.getByRole("button", { name: "Token actions", exact: true }),
    ).toHaveCount(0);
  }
});
