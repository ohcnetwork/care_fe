import { expect, test, type Page } from "@playwright/test";

import {
  bookPublicSlot,
  createPatientSession,
  createPublicPatient,
  createPublicSlots,
  getGovtOrganization,
  getPatientArea,
  getStaffId,
  signInAsPatient,
  signedOut,
  usePatientToken,
} from "tests/helper/patientPortal";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: signedOut });

const sidebar = (page: Page) => page.locator('[data-slot="sidebar"]').first();

test.describe("Patient profile", () => {
  test("a number without people offers to add one", async ({
    page,
    request,
  }) => {
    await signInAsPatient(page, request);

    await page.goto("/patient/profile");

    await expect(
      page.getByText("No one is registered on this number yet"),
    ).toBeVisible();
    await page.getByRole("link", { name: "Add a person" }).click();

    await expect(page).toHaveURL(/\/patient\/profile\/add$/);
    await expect(
      page.getByRole("heading", { name: "Add a person" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page).toHaveURL(/\/patient\/profile$/);
  });

  test("does not say the number is empty while the people load", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    const patient = await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/v1/otp/patient/", async (route) => {
      await released;
      await route.continue();
    });

    await page.goto("/patient/profile");
    await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();

    await expect(
      page.getByText("No one is registered on this number yet"),
    ).toHaveCount(0);
    release();
    await expect(
      page.getByRole("heading", { name: patient.name }),
    ).toBeVisible();
  });

  test("the person picked is kept and shared with the account menu", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    const first = await createPublicPatient(request, session, area.leaf.id);
    const second = await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await page.goto("/patient/profile");
    await expect(page.getByText("2 people")).toBeVisible();
    await page.getByRole("radio", { name: new RegExp(second.name) }).click();

    await expect(
      page.getByRole("heading", { name: second.name, level: 2 }),
    ).toBeVisible();
    await expect(
      page.getByRole("radio", { name: new RegExp(second.name) }),
    ).toHaveAttribute("aria-checked", "true");

    await page.reload();
    await expect(
      page.getByRole("heading", { name: second.name, level: 2 }),
    ).toBeVisible();
    await expect(
      sidebar(page).getByRole("button", { name: second.name }),
    ).toBeVisible();
    await expect(
      sidebar(page).getByRole("button", { name: first.name }),
    ).toHaveCount(0);
  });
});

test.describe("Patient profile on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("arrow keys pick a person in the drawer; a tap closes it", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    const first = await createPublicPatient(request, session, area.leaf.id);
    const second = await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await page.goto("/patient/profile");
    await page.getByRole("button", { name: /2 people/ }).click();
    const drawer = page.getByRole("dialog", { name: "Switch patient" });
    const firstRadio = drawer.getByRole("radio", {
      name: new RegExp(first.name),
    });
    const secondRadio = drawer.getByRole("radio", {
      name: new RegExp(second.name),
    });
    await firstRadio.focus();
    await page.keyboard.press("ArrowDown");

    await expect(secondRadio).toHaveAttribute("aria-checked", "true");
    await expect(drawer).toBeVisible();

    await secondRadio.click();
    await expect(drawer).toBeHidden();
    await expect(
      page.getByRole("heading", { name: second.name, level: 2 }),
    ).toBeVisible();
  });

  test("the tab bar shows on the tab pages and hides on a visit", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const staffId = await getStaffId(request);
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    const patient = await createPublicPatient(request, session, area.leaf.id);
    const { slots } = await createPublicSlots(
      request,
      facilityId,
      staffId,
      session,
    );
    await bookPublicSlot(request, session, slots[0].id, patient.id);
    await usePatientToken(page, session);

    await page.goto("/patient/home");
    const tabs = page.getByRole("navigation", { name: "Patient Care" });
    await expect(tabs).toBeVisible();

    await tabs.getByRole("link", { name: "Visits" }).click();
    await expect(page).toHaveURL(/\/patient\/visits$/);
    await expect(tabs.getByRole("link", { name: "Visits" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await page
      .getByRole("link", { name: /^View Details:/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/patient\/visits\/[^/]+$/);
    await expect(tabs).toHaveCount(0);
  });

  test("Log Out on the profile page ends the session", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await page.goto("/patient/profile");
    await page.getByRole("button", { name: "Log Out" }).click();

    await expect(page).toHaveURL(/\/login\?mode=patient/);
  });
});

test.describe("Patient home and visits", () => {
  test("a number with several people asks who to show first", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    await createPublicPatient(request, session, area.leaf.id);
    const second = await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await page.goto("/patient/home");
    await expect(page).toHaveURL(/\/patient\/select-profile$/);
    await expect(
      page.getByRole("heading", { name: "Choose a patient" }),
    ).toBeVisible();
    await page.getByRole("radio", { name: new RegExp(second.name) }).click();
    await page
      .getByRole("button", {
        name: `Continue as ${second.name.split(" ")[0]}`,
      })
      .click();

    const switcher = page.getByRole("button", {
      name: `Switch patient: ${second.name}`,
    });
    await expect(page).toHaveURL(/\/patient\/home$/);
    await expect(switcher).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(/\/patient\/home$/);
    await expect(switcher).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem("care_selected_patient")),
    ).toBe(second.id);
  });

  test("switching person on a report goes back to the records list", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    const first = await createPublicPatient(request, session, area.leaf.id);
    const second = await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);
    await page.addInitScript(
      (id) => localStorage.setItem("care_selected_patient", id),
      first.id,
    );
    const reportId = "00000000-0000-4000-8000-000000000001";
    await page.route(`**/api/v1/otp/diagnostic_report/${reportId}/`, (route) =>
      route.fulfill({
        json: {
          id: reportId,
          encounter_id: "00000000-0000-4000-8000-000000000002",
          status: "final",
          category: null,
          code: {
            code: "24331-1",
            system: "http://loinc.org",
            display: "Lipid panel",
          },
          created_date: "2026-12-01T04:30:00Z",
          modified_date: "2026-12-01T04:30:00Z",
          conclusion: null,
          observations: [],
        },
      }),
    );

    await page.goto(`/patient/records/reports/${reportId}`);
    await expect(
      page.getByRole("heading", { name: "Lipid panel" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: `Switch patient: ${first.name}` })
      .click();
    await page
      .getByRole("dialog", { name: "Switch patient" })
      .getByRole("radio", { name: new RegExp(second.name) })
      .click();

    await expect(page).toHaveURL(/\/patient\/records$/);
    await expect(
      page.getByText(`for ${second.name}`, { exact: false }),
    ).toBeVisible();
  });

  test("Add a family member from the top bar closes the switcher", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    const first = await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await page.goto("/patient/visits");
    await page
      .getByRole("button", { name: `Switch patient: ${first.name}` })
      .click();
    const drawer = page.getByRole("dialog", { name: "Switch patient" });
    await drawer.getByRole("link", { name: "Add a family member" }).click();

    await expect(page).toHaveURL(/\/patient\/profile\/add$/);
    await expect(drawer).toBeHidden();
    await expect(
      page.getByRole("heading", { name: "Add a family member" }),
    ).toBeVisible();
  });

  test("visits says so when the people cannot be loaded", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);
    await page.route(/\/api\/v1\/otp\/patient\/(\?.*)?$/, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ status: 500, json: { detail: "error" } })
        : route.continue(),
    );

    await page.goto("/patient/visits");

    await expect(
      page.getByText("Could not load the people on this number."),
    ).toBeVisible();
    await expect(page.getByText("No upcoming appointments")).toHaveCount(0);

    await page.unrouteAll();
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByRole("tab", { name: /Upcoming/ })).toBeVisible();
  });

  test("greets the patient and shows the next appointment", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const staffId = await getStaffId(request);
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    const patient = await createPublicPatient(request, session, area.leaf.id);
    const { slots } = await createPublicSlots(
      request,
      facilityId,
      staffId,
      session,
    );
    await bookPublicSlot(request, session, slots[0].id, patient.id);
    await usePatientToken(page, session);

    await page.goto("/patient/home");

    await expect(
      page.getByRole("heading", {
        name: new RegExp(
          `^Good (morning|afternoon|evening), ${patient.name.split(" ")[0]}$`,
        ),
      }),
    ).toBeVisible();
    await expect(page.getByText("No upcoming appointments")).toHaveCount(0);

    await page.getByRole("link", { name: /Visit history/ }).click();
    await expect(page).toHaveURL(/\/patient\/visits\?tab=history$/);
    await expect(page.getByRole("tab", { name: /Past\s*0/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.getByRole("tab", { name: /Upcoming\s*1/ }).click();
    await expect(
      page.getByRole("link", { name: /^View Details:/ }),
    ).toHaveCount(1);
  });

  test("a number without people is asked to register one", async ({
    page,
    request,
  }) => {
    await signInAsPatient(page, request);

    await page.goto("/patient/home");

    await expect(page).toHaveURL(/\/patient\/select-profile$/);
    await expect(
      page.getByRole("heading", {
        name: "No one is registered on this number yet",
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Log Out" })).toBeVisible();
    await page.getByRole("link", { name: "Register Patient" }).click();
    await expect(page).toHaveURL(/\/patient\/profile\/add$/);
  });

  test("Log Out works for a number without people", async ({
    page,
    request,
  }) => {
    await signInAsPatient(page, request);

    await page.goto("/patient/select-profile");
    await page.getByRole("button", { name: "Log Out" }).click();

    await expect(page).toHaveURL(/\/login\?mode=patient/);
  });

  test("the sidebar links home, visits and facilities", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await page.goto("/patient/home");

    await expect(
      sidebar(page).getByRole("link", { name: "Visits" }),
    ).toHaveAttribute("href", "/patient/visits");
    await expect(
      sidebar(page).getByRole("link", { name: "Nearby Facilities" }),
    ).toHaveAttribute("href", "/facilities");
  });
});

test.describe("Patient records", () => {
  test("the status filter of each tab stays in the URL", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await page.goto("/patient/records");
    await expect(page.getByText("No reports yet")).toBeVisible();

    await page.getByRole("button", { name: "Ready" }).click();
    await expect(page).toHaveURL(/report_status=ready/);

    await page.getByRole("tab", { name: /Prescriptions/ }).click();
    await page.getByRole("button", { name: "Active" }).click();
    await expect(page).toHaveURL(/tab=prescriptions/);
    await expect(page).toHaveURL(/prescription_status=active/);
    await expect(page).toHaveURL(/report_status=ready/);
    await expect(page.getByText("No matches found")).toBeVisible();

    await page.getByRole("button", { name: "Show all" }).click();
    await expect(page).not.toHaveURL(/prescription_status/);
    await expect(page.getByText("No prescriptions yet")).toBeVisible();

    await page.getByRole("tab", { name: /Reports/ }).click();
    await expect(page.getByRole("button", { name: "Ready" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

test.describe("Facilities for a signed-in patient", () => {
  test("open in the portal at the patient's own area", async ({
    page,
    request,
  }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await page.goto("/facilities");

    await expect(page).toHaveURL(
      new RegExp(`[?&]organization=${area.start.id}(&|$)`),
    );
    await expect(sidebar(page)).toBeVisible();
    await expect(page.getByRole("img", { name: "Care Logo" })).toHaveCount(0);
  });

  test("a cleared location stays cleared", async ({ page, request }) => {
    const session = await createPatientSession(request);
    const area = await getPatientArea(request);
    await createPublicPatient(request, session, area.leaf.id);
    await usePatientToken(page, session);

    await page.goto("/facilities");
    await expect(page).toHaveURL(/[?&]organization=/);
    await page
      .getByRole("button", { name: "Clear", exact: true })
      .first()
      .click();

    await expect(page).not.toHaveURL(/[?&]organization=/);
    await expect(
      page.getByText("Choose a location", { exact: true }),
    ).toBeVisible();
  });

  test("the old nearby facilities URL is gone", async ({ page, request }) => {
    await signInAsPatient(page, request);

    await page.goto("/nearby_facilities");

    await expect(
      page.getByRole("heading", { name: "Page Not Found" }),
    ).toBeVisible();
  });
});

test.describe("Facilities for others", () => {
  test("a visitor gets the public page with Sign in", async ({ page }) => {
    await page.goto("/facilities");

    await expect(page.getByRole("img", { name: "Care Logo" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(
      page.getByText("Choose a location", { exact: true }),
    ).toBeVisible();
  });

  test("the facility type waits for a location", async ({ page, request }) => {
    const district = await getGovtOrganization(request);

    await page.goto("/facilities");
    await expect(
      page.getByRole("combobox").filter({ hasText: "Facility Type" }),
    ).toBeDisabled();

    await page.goto(`/facilities?organization=${district.id}`);
    await expect(
      page.getByRole("combobox").filter({ hasText: "Facility Type" }),
    ).toBeEnabled();
  });
});

test.describe("Facilities for staff", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("go to the dashboard", async ({ page }) => {
    await page.goto("/facilities");

    await expect(page).toHaveURL(/localhost:\d+\/$/);
  });
});
