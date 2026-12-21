import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { clinicalApp, mockClinicalApp } from "tests/helper/clinicalTestPlugin";
import { associateDeviceToEncounterViaApi } from "tests/helper/devices";
import { createTestEncounter } from "tests/helper/encounter";
import {
  createDepartment,
  createDevice,
  createFacility,
} from "tests/helper/facilitySeed";
import { createTestPatient } from "tests/helper/patient";
import {
  createRoleUser,
  newSignedInPage,
  setFacilityOrganizationRole,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import {
  createFacilityWorkspace,
  deleteWorkspace,
  openWorkspacePicker,
  searchWorkspacePicker,
  setWorkspaceDepartments,
} from "tests/helper/workspaces";

// A clinical CARE app (a fake one, `tests/fixtures/plugin/clinicalAppRemoteEntry.js`)
// installed on the instance: the page is told it is the only app, and its
// bundle is served from its own origin. Everything else is the real backend,
// in a facility of the spec's own.

test.use({ storageState: "tests/.auth/user.json" });

const VIEWPORT = { width: 1440, height: 1000 };

const encounterPath = (
  facilityId: string,
  patientId: string,
  encounterId: string,
  tab = "updates",
) =>
  `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/${tab}`;

/** A section the app renders, named by its heading. */
const appSection = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

test.describe("A CARE app that adds a device type", () => {
  test("Add Device lists the type, the list filters by it, and the device page and encounter Overview show the app", async ({
    browser,
    request,
  }) => {
    const facility = await createFacility(request);
    const facilityAdmin = await createRoleUser({
      role: "Facility Admin",
      facilityId: facility.id,
    });
    const otherDevice = await createDevice(request, facility.id, {
      registeredName: `E2E Plain Device ${faker.string.alphanumeric(6)}`,
    });
    const cameraName = `E2E Camera ${faker.string.alphanumeric(6)}`;
    const { context, page } = await newSignedInPage(browser, facilityAdmin, {
      viewport: VIEWPORT,
    });
    await mockClinicalApp(page);
    const devicesUrl = `/facility/${facility.id}/settings/devices`;
    // A device card is one link named by its name, type and badges.
    const deviceCard = (name: string) => page.getByRole("link", { name });

    try {
      let cameraId = "";

      await test.step("Add Device lists the app's device type and registers a camera", async () => {
        await page.goto(devicesUrl);
        await expect(deviceCard(otherDevice.registered_name)).toBeVisible();
        await page.getByRole("button", { name: "Add Device" }).click();
        const menu = page.getByRole("menu");
        await expect(menu.getByRole("menuitem")).toHaveText([
          /camera/i,
          "Other",
        ]);
        await menu.getByRole("menuitem", { name: /camera/i }).click();
        await expect(page).toHaveURL(
          (url) =>
            url.pathname === `${devicesUrl}/create` &&
            url.searchParams.get("type") === clinicalApp.deviceType,
        );
        await page
          .getByRole("textbox", { name: "Registered Name *" })
          .fill(cameraName);
        const created = page.waitForResponse(
          (response) =>
            response.request().method() === "POST" &&
            new URL(response.url()).pathname ===
              `/api/v1/facility/${facility.id}/device/`,
        );
        await page.getByRole("button", { name: "Save" }).click();
        const response = await created;
        expect(response.ok()).toBe(true);
        const device = (await response.json()) as {
          id: string;
          care_type: string;
        };
        expect(device.care_type).toBe(clinicalApp.deviceType);
        cameraId = device.id;
        await expect(
          page.getByText("Device registered successfully"),
        ).toBeVisible();
      });

      await test.step("Filter by Type narrows the list to cameras", async () => {
        await page.goto(devicesUrl);
        await expect(deviceCard(otherDevice.registered_name)).toBeVisible();
        await expect(deviceCard(cameraName)).toBeVisible();
        await page.getByRole("button", { name: "Filter by Type" }).click();
        await page.getByRole("button", { name: /^camera$/i }).click();
        await expect(page).toHaveURL(
          (url) => url.searchParams.get("care_type") === clinicalApp.deviceType,
        );
        await expect(deviceCard(cameraName)).toBeVisible();
        await expect(deviceCard(otherDevice.registered_name)).toHaveCount(0);
      });

      await test.step("The camera's page shows the app's card", async () => {
        await page.goto(`${devicesUrl}/${cameraId}`);
        await expect(
          page.getByRole("heading", { name: cameraName }),
        ).toBeVisible();
        await expect(appSection(page, "E2E camera app")).toHaveText(
          `E2E camera appCamera ${cameraName} of facility ${facility.id}`,
        );
      });

      await test.step("An encounter linked to the camera shows it on its Overview", async () => {
        const patientId = await createTestPatient("Camera Patient");
        const encounterId = await createTestEncounter(facility.id, patientId);
        await associateDeviceToEncounterViaApi(
          facility.id,
          cameraId,
          encounterId,
        );
        await page.goto(encounterPath(facility.id, patientId, encounterId));
        const feeds = appSection(page, "E2E camera feeds");
        await expect(feeds.getByRole("listitem")).toHaveText([cameraName]);
      });
    } finally {
      await context.close();
    }
  });
});

test.describe("A CARE app that adds encounter tabs, file tabs and widgets", () => {
  test("its tab shows in the encounter and Go to, its file tab in Files, and its widget can be added to a workspace", async ({
    page,
    browser,
    request,
  }) => {
    test.slow();
    const facility = await createFacility(request);
    const department = await createDepartment(request, facility.id);
    const doctor = await createRoleUser({
      role: "Doctor",
      facilityId: facility.id,
    });
    await setFacilityOrganizationRole({
      userId: doctor.id,
      role: "Doctor",
      facilityId: facility.id,
      organizationId: department.id,
    });
    const patientId = await createTestPatient("Clinical App Patient");
    const encounterId = await createTestEncounter(facility.id, patientId);
    const tabTitle = `App rounds ${faker.string.alphanumeric(6)}`;
    const tabKey = `app_rounds_${faker.string.alphanumeric(6).toLowerCase()}`;
    const workspace = await createFacilityWorkspace({
      name: `E2E app workspace ${faker.string.alphanumeric(8)}`,
      facilityId: facility.id,
      template: {
        schema_version: 2,
        pages: [
          {
            key: tabKey,
            kind: "custom",
            title: tabTitle,
            columns: [
              { span: 6, widgets: [{ type: "symptoms" }] },
              { span: 6, widgets: [] },
            ],
          },
        ],
      },
    });
    await setWorkspaceDepartments(workspace.id, [department.id]);
    const signedIn = await newSignedInPage(browser, doctor, {
      viewport: VIEWPORT,
    });
    const doctorPage = signedIn.page;
    await mockClinicalApp(doctorPage);
    await mockClinicalApp(page);
    const appTab = doctorPage.getByRole("tab", {
      name: clinicalApp.tabTitle,
      exact: true,
    });
    const monitoring = appSection(doctorPage, "E2E monitoring feed");

    try {
      await test.step("The app's tab is among the encounter tabs and opens", async () => {
        await doctorPage.goto(
          encounterPath(facility.id, patientId, encounterId),
        );
        await expect(
          doctorPage.getByRole("tab", { name: "Overview", exact: true }),
        ).toBeVisible();
        await appTab.click();
        await expect(doctorPage).toHaveURL(
          (url) =>
            url.pathname ===
            encounterPath(
              facility.id,
              patientId,
              encounterId,
              clinicalApp.tabKey,
            ),
        );
        await expect(monitoring).toContainText(`in encounter ${encounterId}`);
      });

      await test.step("Go to lists the app's tab and opens it", async () => {
        await doctorPage.goto(
          encounterPath(facility.id, patientId, encounterId),
        );
        await expect(appTab).toBeVisible();
        await doctorPage.keyboard.press("Shift+E");
        const goTo = doctorPage.getByRole("group", {
          name: "Go to",
          exact: true,
        });
        await goTo.getByRole("option", { name: clinicalApp.tabTitle }).click();
        await expect(goTo).toBeHidden();
        await expect(appTab).toHaveAttribute("aria-selected", "true");
        await expect(monitoring).toBeVisible();
      });

      await test.step("Files lists the app's file tab, which opens", async () => {
        await doctorPage.goto(
          encounterPath(facility.id, patientId, encounterId, "files"),
        );
        const fileTab = doctorPage.getByRole("tab", {
          name: clinicalApp.fileTabTitle,
          exact: true,
        });
        await fileTab.click();
        await expect(fileTab).toHaveAttribute("aria-selected", "true");
        await expect(appSection(doctorPage, "E2E waveforms")).toContainText(
          `Waveforms of encounter ${encounterId}`,
        );
      });

      await test.step("The workspace design adds the app's widget", async () => {
        await page.goto(
          `/facility/${facility.id}/settings/workspaces/${workspace.id}/edit`,
        );
        await page
          .getByRole("button", { name: "Add a section to Right", exact: true })
          .click();
        const picker = page.getByRole("dialog", {
          name: "Add a section",
          exact: true,
        });
        await picker
          .getByRole("textbox", { name: "Search sections", exact: true })
          .fill(clinicalApp.widgetTitle);
        await picker
          .getByRole("button", { name: clinicalApp.widgetTitle, exact: true })
          .click();
        await expect(picker).toBeHidden();
        await page
          .getByRole("button", { name: "Save Changes", exact: true })
          .click();
        await expectToast(page, "Workspace updated");
      });

      await test.step("The encounter shows the widget in the workspace", async () => {
        await doctorPage.goto(
          encounterPath(facility.id, patientId, encounterId),
        );
        const picker = await openWorkspacePicker(doctorPage);
        const option = await searchWorkspacePicker(picker, workspace.name);
        await option.click();
        await expect(picker).toBeHidden();
        await expect(
          doctorPage.getByRole("tab", { name: tabTitle, exact: true }),
        ).toHaveAttribute("aria-selected", "true");
        await expect(
          appSection(doctorPage, clinicalApp.widgetTitle).filter({
            hasText: `Vitals strip for encounter ${encounterId}`,
          }),
        ).toBeVisible();
      });
    } finally {
      await signedIn.context.close();
      await deleteWorkspace(workspace.id);
    }
  });
});
