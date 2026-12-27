import { faker } from "@faker-js/faker";
import { format } from "date-fns";
import {
  adminDisplayName,
  associateDeviceToEncounterViaApi,
  deleteDeviceViaApi,
  deviceInfoRow,
  deviceUrl,
  encounterDevicesUrl,
  getDeviceViaApi,
  patientName,
} from "tests/helper/devices";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { createDevice } from "tests/helper/facilitySeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test, type Page } from "tests/test";

/**
 * Link a device to an encounter — `flows/facility/device/link-device-to-encounter.mdx`.
 * Each test seeds its own encounters (one patient each) and devices. The
 * devices have no managing department, so the fixture users of the
 * Administration department (admin, care-staff) can see them.
 */

/** The number of devices the tab shows on a page. */
const PAGE_SIZE = 14;

const uniqueDeviceName = (label: string) =>
  `Enc Device ${label} ${faker.string.alphanumeric(8)}`;

const deviceRow = (page: Page, name: string) =>
  page.getByRole("row").filter({ hasText: name });

const associateButton = (page: Page) =>
  page.getByRole("button", { name: "Associate a device to this encounter" });

const associateSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Associate device" });

const isAssociateRequest = (deviceId: string) => (url: URL) =>
  url.pathname.endsWith(`/device/${deviceId}/associate_encounter/`);

/** The request for the devices linked to one encounter. */
const isDeviceListOf = (encounterId: string) => (url: URL) =>
  url.pathname.endsWith("/device/") &&
  url.searchParams.get("current_encounter") === encounterId;

/** Opens the Associate device sheet and picks the device by its name. */
async function pickDeviceInSheet(page: Page, name: string) {
  await associateButton(page).click();
  const sheet = associateSheet(page);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText("Select a device to associate with this encounter"),
  ).toBeVisible();
  const associate = sheet.getByRole("button", {
    name: "Associate",
    exact: true,
  });
  await expect(associate).toBeDisabled();

  await sheet.getByRole("combobox", { name: "Select device..." }).click();
  await page.getByPlaceholder("Search devices...").fill(name);
  await page.getByRole("option", { name, exact: true }).click();
  await expect(sheet.getByRole("combobox", { name })).toBeVisible();
  await expect(associate).toBeEnabled();
  return { sheet, associate };
}

async function openDevicesTab(
  page: Page,
  facilityId: string,
  encounter: { patientId: string; encounterId: string },
) {
  await page.goto(
    encounterDevicesUrl(facilityId, encounter.patientId, encounter.encounterId),
  );
  await expect(
    page.getByText("No devices available").or(page.getByRole("table")),
  ).toBeVisible();
}

/** Picks the patient's only other encounter in Encounter History. */
async function pickOtherEncounter(page: Page) {
  await page.getByRole("button", { name: /^Encounter History/ }).click();
  const history = page.getByRole("dialog", {
    name: "Encounter History",
    exact: true,
  });
  // Each card renders twice, for wide and narrow screens; only one shows.
  await history
    .locator('button[aria-pressed="false"]')
    .filter({ visible: true })
    .click();
  await expect(history).toBeHidden();
}

const backToCurrentEncounter = (page: Page) =>
  page
    .getByRole("button", { name: "Back to current encounter", exact: true })
    .click();

test.describe("Encounter devices", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("links a device from the Devices tab and shows it on the device page", async ({
    page,
    request,
  }) => {
    const encounter = await createQuestionnaireEncounter(facilityId);
    const patient = await patientName(encounter.patientId);
    const userFriendlyName = `Ward pump ${faker.string.alphanumeric(4)}`;
    const device = await createDevice(request, facilityId, {
      registeredName: uniqueDeviceName("link"),
      userFriendlyName,
    });
    const linkedBy = await adminDisplayName();

    await test.step("The Devices tab starts empty", async () => {
      await openDevicesTab(page, facilityId, encounter);
      await expect(page.getByText("No devices available")).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
    });

    let start = "";

    await test.step("Associate the device from the sheet", async () => {
      const { sheet, associate } = await pickDeviceInSheet(
        page,
        device.registered_name,
      );
      const response = page.waitForResponse(
        (res) =>
          isAssociateRequest(device.id)(new URL(res.url())) &&
          res.request().method() === "POST",
      );
      await associate.click();
      const res = await response;
      expect(res.status()).toBe(200);
      expect(res.request().postDataJSON()).toEqual({
        encounter: encounter.encounterId,
      });
      start = ((await res.json()) as { start: string }).start;
      await expectToast(page, "Device associated successfully");
      await expect(sheet).toBeHidden();
    });

    await test.step("The tab lists the device, linked to its page", async () => {
      const row = deviceRow(page, device.registered_name);
      await expect(row).toHaveCount(1);
      await expect(row.getByRole("cell").nth(1)).toHaveText("-");
      await expect(row).toContainText(userFriendlyName);
      await expect(
        row.getByRole("button", { name: "Disassociate" }),
      ).toBeVisible();
      const link = row.getByRole("link");
      await expect(link).toHaveAttribute(
        "href",
        deviceUrl(facilityId, device.id),
      );

      // The link survives a reload: it is saved, not only cached.
      await page.reload();
      await expect(deviceRow(page, device.registered_name)).toHaveCount(1);
      await deviceRow(page, device.registered_name).getByRole("link").click();
    });

    await test.step("The device page shows the patient and the history", async () => {
      await expect(
        page.getByRole("heading", { name: device.registered_name, level: 1 }),
      ).toBeVisible();
      const encounterRow = deviceInfoRow(page, "Encounter");
      await expect(encounterRow.getByRole("link")).toHaveText(patient);
      await expect(encounterRow.getByRole("link")).toHaveAttribute(
        "href",
        `/facility/${facilityId}/patient/${encounter.patientId}/encounter/${encounter.encounterId}/updates`,
      );
      await expect(encounterRow).not.toContainText("No encounter associated");

      await encounterRow.getByRole("button", { name: "View History" }).click();
      const history = page.getByRole("dialog", {
        name: "Device Encounter History",
      });
      await expect(history).toBeVisible();
      await expect(
        history.getByText(
          "To manage encounter association of this device, open the 'Devices' tab from the encounter.",
        ),
      ).toBeVisible();
      const entries = history.getByRole("listitem");
      await expect(entries).toHaveCount(1);
      await expect(entries.getByRole("link")).toHaveText(patient);
      await expect(entries).toContainText(`Associated by ${linkedBy}`);
      await expect(entries).toContainText(
        format(new Date(start), "MMM d, yyyy h:mm a"),
      );
    });
  });

  test("relinking, unlinking and moving a device", async ({
    page,
    request,
  }) => {
    const [encounterA, encounterB] = await Promise.all([
      createQuestionnaireEncounter(facilityId),
      createQuestionnaireEncounter(facilityId),
    ]);
    const [patientA, patientB] = await Promise.all([
      patientName(encounterA.patientId),
      patientName(encounterB.patientId),
    ]);
    const device = await createDevice(request, facilityId, {
      registeredName: uniqueDeviceName("move"),
    });
    await associateDeviceToEncounterViaApi(
      facilityId,
      device.id,
      encounterA.encounterId,
    );

    await test.step("Linking the same device again is refused", async () => {
      await openDevicesTab(page, facilityId, encounterA);
      await expect(deviceRow(page, device.registered_name)).toHaveCount(1);

      const { sheet, associate } = await pickDeviceInSheet(
        page,
        device.registered_name,
      );
      await associate.click();
      await expectAndDismissToast(page, "Encounter already associated");
      // The sheet stays open on the refusal; close it. The Associate button
      // drops focus while it saves, so focus the sheet before Escape.
      await expect(sheet).toBeVisible();
      await sheet.press("Escape");
      await expect(sheet).toBeHidden();
      await expect(deviceRow(page, device.registered_name)).toHaveCount(1);
    });

    await test.step("Disassociate removes the row with no message", async () => {
      const response = page.waitForResponse(
        (res) =>
          isAssociateRequest(device.id)(new URL(res.url())) &&
          res.request().method() === "POST",
      );
      await deviceRow(page, device.registered_name)
        .getByRole("button", { name: "Disassociate" })
        .click();
      const res = await response;
      expect(res.status()).toBe(200);
      expect(res.request().postDataJSON()).toEqual({ encounter: null });
      await expect(deviceRow(page, device.registered_name)).toHaveCount(0);
      await expect(page.getByText("No devices available")).toBeVisible();
      await expect(page.locator("li[data-sonner-toast]")).toHaveCount(0);

      await page.reload();
      await expect(page.getByText("No devices available")).toBeVisible();
      expect(
        (await getDeviceViaApi(facilityId, device.id)).current_encounter,
      ).toBeNull();
    });

    await test.step("Linking to encounter B moves the device from A", async () => {
      await associateDeviceToEncounterViaApi(
        facilityId,
        device.id,
        encounterA.encounterId,
      );
      await openDevicesTab(page, facilityId, encounterB);
      await expect(page.getByText("No devices available")).toBeVisible();
      const { sheet, associate } = await pickDeviceInSheet(
        page,
        device.registered_name,
      );
      await associate.click();
      await expectToast(page, "Device associated successfully");
      await expect(sheet).toBeHidden();
      await expect(deviceRow(page, device.registered_name)).toHaveCount(1);

      await openDevicesTab(page, facilityId, encounterA);
      await expect(page.getByText("No devices available")).toBeVisible();
      await expect(deviceRow(page, device.registered_name)).toHaveCount(0);
    });

    await test.step("The device page shows encounter B and every link", async () => {
      await page.goto(deviceUrl(facilityId, device.id));
      const encounterRow = deviceInfoRow(page, "Encounter");
      await expect(encounterRow.getByRole("link")).toHaveText(patientB);

      await encounterRow.getByRole("button", { name: "View History" }).click();
      const history = page.getByRole("dialog", {
        name: "Device Encounter History",
      });
      const entries = history.getByRole("listitem");
      // A (unlinked), A again (ended by the move) and B (open, listed first).
      await expect(entries).toHaveCount(3);
      await expect(entries.first().getByRole("link")).toHaveText(patientB);
      await expect(entries.filter({ hasText: patientA })).toHaveCount(2);
    });
  });

  test("completing the encounter unlinks its devices", async ({
    page,
    request,
  }) => {
    const encounter = await createQuestionnaireEncounter(facilityId);
    const patient = await patientName(encounter.patientId);
    const device = await createDevice(request, facilityId, {
      registeredName: uniqueDeviceName("complete"),
    });
    await associateDeviceToEncounterViaApi(
      facilityId,
      device.id,
      encounter.encounterId,
    );

    await openDevicesTab(page, facilityId, encounter);
    await expect(deviceRow(page, device.registered_name)).toHaveCount(1);

    await setEncounterStatus(encounter.encounterId, "completed");

    await test.step("The closed encounter lists no device and offers no link", async () => {
      await page.reload();
      await expect(page.getByText("No devices available")).toBeVisible();
      await expect(associateButton(page)).toHaveCount(0);
    });

    await test.step("The device page shows no encounter; the history keeps it", async () => {
      await page.goto(deviceUrl(facilityId, device.id));
      const encounterRow = deviceInfoRow(page, "Encounter");
      await expect(encounterRow).toContainText("No encounter associated");
      await expect(encounterRow.getByRole("link")).toHaveCount(0);

      await encounterRow.getByRole("button", { name: "View History" }).click();
      const entries = page
        .getByRole("dialog", { name: "Device Encounter History" })
        .getByRole("listitem");
      await expect(entries).toHaveCount(1);
      await expect(entries.getByRole("link")).toHaveText(patient);
    });
  });

  test("a deleted device is not offered and leaves the Devices tab", async ({
    page,
    request,
  }) => {
    const encounter = await createQuestionnaireEncounter(facilityId);
    const prefix = uniqueDeviceName("delete");
    const [linked, deleted, kept] = await Promise.all([
      createDevice(request, facilityId, { registeredName: `${prefix} linked` }),
      createDevice(request, facilityId, {
        registeredName: `${prefix} deleted`,
      }),
      createDevice(request, facilityId, { registeredName: `${prefix} kept` }),
    ]);
    await associateDeviceToEncounterViaApi(
      facilityId,
      linked.id,
      encounter.encounterId,
    );
    await deleteDeviceViaApi(facilityId, linked.id);
    await deleteDeviceViaApi(facilityId, deleted.id);

    await test.step("The Devices tab no longer lists the deleted device", async () => {
      await openDevicesTab(page, facilityId, encounter);
      await expect(page.getByText("No devices available")).toBeVisible();
    });

    await test.step("The device picker offers only the kept device", async () => {
      await associateButton(page).click();
      const sheet = associateSheet(page);
      await sheet.getByRole("combobox", { name: "Select device..." }).click();
      await page.getByPlaceholder("Search devices...").fill(prefix);
      await expect(
        page.getByRole("option", { name: kept.registered_name, exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("option")).toHaveCount(1);
    });

    await test.step("Searching for the deleted device finds nothing", async () => {
      await page
        .getByPlaceholder("Search devices...")
        .fill(deleted.registered_name);
      await expect(page.getByText("No devices found")).toBeVisible();
      await expect(page.getByRole("option")).toHaveCount(0);
    });
  });

  test("switching encounters lists the devices of the selected one", async ({
    page,
    request,
  }) => {
    const { patientId, encounterId: otherId } =
      await createQuestionnaireEncounter(facilityId);
    const currentId = await createTestEncounter(facilityId, patientId);
    const [currentDevice, otherDevice] = await Promise.all([
      createDevice(request, facilityId, {
        registeredName: uniqueDeviceName("current"),
      }),
      createDevice(request, facilityId, {
        registeredName: uniqueDeviceName("other"),
      }),
    ]);
    await Promise.all([
      associateDeviceToEncounterViaApi(facilityId, currentDevice.id, currentId),
      associateDeviceToEncounterViaApi(facilityId, otherDevice.id, otherId),
    ]);
    const currentRow = deviceRow(page, currentDevice.registered_name);
    const otherRow = deviceRow(page, otherDevice.registered_name);

    await openDevicesTab(page, facilityId, {
      patientId,
      encounterId: currentId,
    });
    await expect(currentRow).toHaveCount(1);

    await test.step("The other encounter does not show the current one's device, even while its list loads", async () => {
      let release!: () => void;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        isDeviceListOf(otherId),
        async (route) => {
          await released;
          await route.continue();
        },
        { times: 1 },
      );
      const requested = page.waitForRequest((req) =>
        isDeviceListOf(otherId)(new URL(req.url())),
      );
      try {
        await pickOtherEncounter(page);
        await requested;
        await expect(currentRow).toHaveCount(0);
      } finally {
        release();
      }
      await expect(otherRow).toHaveCount(1);
      await expect(currentRow).toHaveCount(0);
    });

    await test.step("Back on the current encounter, only its own device can be unlinked", async () => {
      await backToCurrentEncounter(page);
      await expect(
        currentRow.getByRole("button", { name: "Disassociate" }),
      ).toBeVisible();
      await expect(otherRow).toHaveCount(0);
    });
  });

  test("switching encounters starts at the first page of devices", async ({
    page,
    request,
  }) => {
    const { patientId, encounterId: otherId } =
      await createQuestionnaireEncounter(facilityId);
    const currentId = await createTestEncounter(facilityId, patientId);
    const prefix = uniqueDeviceName("page");
    const [otherDevice, ...currentDevices] = await Promise.all([
      createDevice(request, facilityId, {
        registeredName: uniqueDeviceName("other"),
      }),
      ...Array.from({ length: PAGE_SIZE + 1 }, (_, index) =>
        createDevice(request, facilityId, {
          registeredName: `${prefix} ${index + 1}`,
        }),
      ),
    ]);
    await Promise.all([
      associateDeviceToEncounterViaApi(facilityId, otherDevice.id, otherId),
      ...currentDevices.map((device) =>
        associateDeviceToEncounterViaApi(facilityId, device.id, currentId),
      ),
    ]);
    const currentRows = deviceRow(page, prefix);
    const otherRow = deviceRow(page, otherDevice.registered_name);

    await test.step("Look at both encounters, so switching reloads neither", async () => {
      await openDevicesTab(page, facilityId, {
        patientId,
        encounterId: currentId,
      });
      await expect(currentRows).toHaveCount(PAGE_SIZE);
      await pickOtherEncounter(page);
      await expect(otherRow).toHaveCount(1);
      await backToCurrentEncounter(page);
      await expect(currentRows).toHaveCount(PAGE_SIZE);
    });

    await test.step("The second page of one encounter does not carry over to the other", async () => {
      await page.getByRole("button", { name: "Go to page 2" }).click();
      await expect(currentRows).toHaveCount(1);
      await pickOtherEncounter(page);
      await expect(otherRow).toHaveCount(1);
      await expect(currentRows).toHaveCount(0);
    });
  });
});

test.describe("Encounter devices as Staff", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  test("staff can unlink a device but cannot link one", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const encounter = await createQuestionnaireEncounter(facilityId);
    const [linked, other] = await Promise.all([
      createDevice(request, facilityId, {
        registeredName: uniqueDeviceName("staff linked"),
      }),
      createDevice(request, facilityId, {
        registeredName: uniqueDeviceName("staff other"),
      }),
    ]);
    await associateDeviceToEncounterViaApi(
      facilityId,
      linked.id,
      encounter.encounterId,
    );

    await openDevicesTab(page, facilityId, encounter);
    await expect(deviceRow(page, linked.registered_name)).toHaveCount(1);

    await test.step("The link is refused", async () => {
      const { sheet, associate } = await pickDeviceInSheet(
        page,
        other.registered_name,
      );
      await associate.click();
      await expectToast(
        page,
        "You do not have permission to associate encounter to this device",
      );
      await expect(sheet).toBeVisible();
      // Focus the sheet: the Associate button dropped it while saving.
      await sheet.press("Escape");
      await expect(sheet).toBeHidden();

      await page.reload();
      await expect(deviceRow(page, linked.registered_name)).toHaveCount(1);
      await expect(deviceRow(page, other.registered_name)).toHaveCount(0);
      expect(
        (await getDeviceViaApi(facilityId, other.id)).current_encounter,
      ).toBeNull();
    });

    await test.step("The unlink is allowed", async () => {
      await deviceRow(page, linked.registered_name)
        .getByRole("button", { name: "Disassociate" })
        .click();
      await expect(deviceRow(page, linked.registered_name)).toHaveCount(0);
      await page.reload();
      await expect(page.getByText("No devices available")).toBeVisible();
      expect(
        (await getDeviceViaApi(facilityId, linked.id)).current_encounter,
      ).toBeNull();
    });
  });
});
