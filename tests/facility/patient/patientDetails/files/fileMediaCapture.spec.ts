import { faker } from "@faker-js/faker";
import {
  chooseConsentSheetFiles,
  createConsentEncounter,
  goToConsentsTab,
} from "tests/helper/consent";
import {
  adminDisplayName,
  expectFileRow,
  fileRow,
  fileRows,
  listDate,
  listFilesViaApi,
  waitForFilesList,
} from "tests/helper/files";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Locator, type Page, test } from "tests/test";

test.use({
  storageState: "tests/.auth/user.json",
  // Chromium's fake camera and microphone, with the permission prompts
  // accepted, so capture works headlessly.
  permissions: ["camera", "microphone"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

const PNG = "tests/fixtures/images/sample_img1.png";
const STAGED_NAME = "Signed consent scan";

/**
 * The buttons of the camera. They show only an icon and have no accessible
 * name, so they are found by their icon.
 */
function cameraButtons(camera: Locator) {
  const withIcon = (icon: string) =>
    camera.locator("button", { has: camera.page().locator(`svg.${icon}`) });
  return {
    // The shutter is a plain circle.
    capture: camera.locator("button", {
      has: camera.page().locator("div.border-black"),
    }),
    retake: withIcon("lucide-rotate-ccw"),
    keep: withIcon("lucide-check"),
    close: withIcon("lucide-x"),
  };
}

/** Opens Add Files → Open Camera and waits for the live picture. */
async function openCamera(page: Page) {
  await page.getByRole("button", { name: "Add Files" }).click();
  await page.getByRole("menuitem", { name: "Open Camera" }).click();
  const camera = page.getByRole("dialog", { name: "Camera", exact: true });
  await expect(camera).toBeVisible();
  return camera;
}

/** Waits until the camera shows a live picture. */
async function expectLiveCamera(camera: Locator) {
  await expect
    .poll(() =>
      camera
        .locator("video")
        .evaluate(
          (video: HTMLVideoElement) =>
            video.readyState >= video.HAVE_CURRENT_DATA,
        ),
    )
    .toBe(true);
}

/**
 * Keeps each photo the camera saves until {@link releasePhotos}, as on a slow
 * device, so a test can press Keep, Retake or Close while the photo is still
 * being saved.
 */
async function holdPhotos(page: Page) {
  await page.addInitScript(() => {
    let saving = 0;
    const held: ((fail: boolean) => void)[] = [];
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, ...rest) {
      saving += 1;
      toBlob.call(
        this,
        (blob) => {
          saving -= 1;
          held.push((fail) => callback(fail ? null : blob));
        },
        ...rest,
      );
    };
    Object.assign(window, {
      releasePhotos: async (fail: boolean) => {
        while (saving > 0) await new Promise((r) => setTimeout(r, 10));
        held.splice(0).forEach((release) => release(fail));
        // Let React render what the photos changed.
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
      },
    });
  });
}

/** Records the camera streams the page opens; see {@link liveCameraTracks}. */
async function trackCameraStreams(page: Page) {
  await page.addInitScript(() => {
    const streams: MediaStream[] = [];
    const devices = navigator.mediaDevices;
    const getUserMedia = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (constraints) => {
      const stream = await getUserMedia(constraints);
      streams.push(stream);
      return stream;
    };
    Object.assign(window, {
      liveCameraTracks: () =>
        streams
          .flatMap((stream) => stream.getVideoTracks())
          .filter((track) => track.readyState === "live").length,
    });
  });
}

/**
 * Once {@link startHoldingDeviceLists} is called, keeps the page's device
 * lists (`enumerateDevices`) until they are released, as on a slow device, so
 * a test can close the camera while it is still starting. Released with
 * `fail`, the lists fail instead.
 */
async function holdDeviceLists(page: Page) {
  await page.addInitScript(() => {
    let holding = false;
    const held: ((fail: boolean) => void)[] = [];
    const devices = navigator.mediaDevices;
    const enumerateDevices = devices.enumerateDevices.bind(devices);
    devices.enumerateDevices = () =>
      holding
        ? new Promise((resolve, reject) =>
            held.push((fail) =>
              fail
                ? reject(new DOMException("No devices", "AbortError"))
                : resolve(enumerateDevices()),
            ),
          )
        : enumerateDevices();
    Object.assign(window, {
      deviceLists: {
        hold: () => (holding = true),
        held: () => held.length,
        release: (fail: boolean) => {
          holding = false;
          held.splice(0).forEach((release) => release(fail));
        },
      },
    });
  });
}

type DeviceLists = {
  hold(): void;
  held(): number;
  release(fail: boolean): void;
};
const deviceLists = (page: Page) => ({
  hold: () =>
    page.evaluate(() =>
      (window as unknown as { deviceLists: DeviceLists }).deviceLists.hold(),
    ),
  held: () =>
    page.evaluate(() =>
      (window as unknown as { deviceLists: DeviceLists }).deviceLists.held(),
    ),
  release: ({ fail = false } = {}) =>
    page.evaluate(
      (fail) =>
        (window as unknown as { deviceLists: DeviceLists }).deviceLists.release(
          fail,
        ),
      fail,
    ),
});

/** How many camera tracks the page still holds open. */
function liveCameraTracks(page: Page) {
  return page.evaluate(() =>
    (
      window as unknown as { liveCameraTracks: () => number }
    ).liveCameraTracks(),
  );
}

/**
 * Hands the held photos to the page, or with `fail` reports that they could
 * not be saved; see {@link holdPhotos}.
 */
async function releasePhotos(page: Page, { fail = false } = {}) {
  await page.evaluate(
    (fail) =>
      (
        window as unknown as {
          releasePhotos: (fail: boolean) => Promise<void>;
        }
      ).releasePhotos(fail),
    fail,
  );
}

/**
 * Opens Add Files → Record Audio. Waits for the menu to finish closing: a
 * click on the recorder while the menu closes is lost.
 */
async function openRecorder(page: Page) {
  await page.getByRole("button", { name: "Add Files" }).click();
  await page.getByRole("menuitem", { name: "Record Audio" }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Record Audio" }),
  ).toBeVisible();
}

/** Waits until the recorder has recorded for at least one second. */
async function recordOneSecond(page: Page) {
  await expect(page.getByRole("heading", { name: "Recording" })).toBeVisible();
  await expect(
    page.getByText("Please speak into your microphone."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop Recording" })).toHaveText(
    /^00:0[1-9]$/,
  );
}

test.describe("Take a photo or record audio", () => {
  let facilityId: string;
  let patientId: string;

  const openFiles = async (page: Page) => {
    await page.goto(`/facility/${facilityId}/patient/${patientId}/files`);
    await waitForFilesList(page);
  };

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Capture Files");
  });

  test("captures a photo and uploads it", async ({ page }) => {
    const name = `Wound photo ${faker.string.alphanumeric(6)}`;
    const sharedBy = await adminDisplayName();
    await openFiles(page);
    const camera = await openCamera(page);
    const buttons = cameraButtons(camera);

    await test.step("Take the photo", async () => {
      await expectLiveCamera(camera);
      await buttons.capture.click();
      await expect(
        camera.getByRole("img", { name: "Camera preview" }),
      ).toBeVisible();
      await expect(buttons.retake).toBeVisible();
      await expect(buttons.keep).toBeVisible();
      await expect(buttons.close).toBeVisible();
    });

    const dialog = page.getByRole("dialog", { name: "Upload File" });

    await test.step("Keep it: the upload dialog opens with the photo", async () => {
      await buttons.keep.click();
      await expect(camera).toBeHidden();
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("img", { name: /^Preview of capture\./ }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("textbox", { name: "File Name" }),
      ).toHaveValue("");
    });

    await test.step("Name and upload it: the photo is listed as an Image", async () => {
      await dialog.getByRole("textbox", { name: "File Name" }).fill(name);
      await dialog.getByRole("button", { name: "Upload" }).click();
      await expectToast(page, "File Uploaded Successfully");
      await expect(dialog).toBeHidden();

      const [saved] = await listFilesViaApi("patient", patientId);
      expect(saved.name).toBe(name);
      await expect(fileRows(page)).toHaveCount(1);
      await expectFileRow(fileRow(page, `${name}${saved.extension}`), {
        type: "Image",
        sharedBy,
        date: listDate(saved.created_date),
      });
    });
  });

  test("retaking, closing or pressing Escape on the camera discards the photo, even while it is still being saved", async ({
    page,
  }) => {
    await holdPhotos(page);
    await openFiles(page);
    let camera = await openCamera(page);
    let buttons = cameraButtons(camera);
    let preview = camera.getByRole("img", { name: "Camera preview" });
    const uploadDialog = page.getByRole("dialog", { name: "Upload File" });

    await test.step("Retake goes back to the live camera", async () => {
      await expectLiveCamera(camera);
      await buttons.capture.click();
      await expect(preview).toBeVisible();
      await buttons.retake.click();
      // The photo finishes saving only after Retake.
      await releasePhotos(page);
      await expect(preview).toBeHidden();
      await expectLiveCamera(camera);
      await expect(uploadDialog).toBeHidden();
    });

    await test.step("Escape discards the photo, and the camera reopens live", async () => {
      await buttons.capture.click();
      await expect(preview).toBeVisible();
      await page.keyboard.press("Escape");
      await releasePhotos(page);
      await expect(camera).toBeHidden();
      await expect(uploadDialog).toBeHidden();
      camera = await openCamera(page);
      buttons = cameraButtons(camera);
      preview = camera.getByRole("img", { name: "Camera preview" });
      await expectLiveCamera(camera);
      await expect(preview).toHaveCount(0);
    });

    await test.step("Close discards the photo", async () => {
      await buttons.capture.click();
      await expect(preview).toBeVisible();
      await buttons.close.click();
      await releasePhotos(page);
      await expect(camera).toBeHidden();
      await expect(uploadDialog).toBeHidden();
      await expect(
        page.getByText("No files found", { exact: true }),
      ).toBeVisible();
      expect(await listFilesViaApi("patient", patientId)).toHaveLength(0);
    });
  });

  test("Keep pressed while the photo is still being saved waits for it, then hands it over", async ({
    page,
  }) => {
    await holdPhotos(page);
    await trackCameraStreams(page);
    await openFiles(page);
    const takePhoto = async (camera: Locator) => {
      await expectLiveCamera(camera);
      await cameraButtons(camera).capture.click();
      await expect(
        camera.getByRole("img", { name: "Camera preview" }),
      ).toBeVisible();
    };
    // While Keep waits, it shows a spinner in place of its check mark.
    const waitingKeep = (camera: Locator) =>
      camera.locator("button", {
        has: page.getByRole("status", { name: "Loading" }),
      });

    await test.step("Close while Keep waits drops the photo", async () => {
      const camera = await openCamera(page);
      await takePhoto(camera);
      await cameraButtons(camera).keep.click();
      await expect(waitingKeep(camera)).toBeDisabled();
      await cameraButtons(camera).close.click();
      await releasePhotos(page);
      await expect(camera).toBeHidden();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    await test.step("If the photo Keep waits for can't be saved, the camera goes back to live", async () => {
      const camera = await openCamera(page);
      await takePhoto(camera);
      await cameraButtons(camera).keep.click();
      await expect(waitingKeep(camera)).toBeDisabled();
      await releasePhotos(page, { fail: true });
      await expectToast(
        page,
        "The photo could not be saved. Please take it again.",
      );
      await expect(waitingKeep(camera)).toHaveCount(0);
      await expect(
        camera.getByRole("img", { name: "Camera preview" }),
      ).toHaveCount(0);
      await expectLiveCamera(camera);
      await expect(
        page.getByRole("dialog", { name: "Upload File" }),
      ).toHaveCount(0);
      await cameraButtons(camera).close.click();
      await expect(camera).toBeHidden();
    });

    await test.step("Keep waits with the camera open, then opens the photo in the upload dialog", async () => {
      const camera = await openCamera(page);
      await takePhoto(camera);
      await cameraButtons(camera).keep.click();
      await expect(waitingKeep(camera)).toBeDisabled();
      await expect(camera).toBeVisible();
      // The photo is taken, so the camera itself is let go while it saves.
      await expect.poll(() => liveCameraTracks(page)).toBe(0);
      await releasePhotos(page);
      await expect(camera).toBeHidden();
      await expect(
        page
          .getByRole("dialog", { name: "Upload File" })
          .getByRole("img", { name: /^Preview of capture\./ }),
      ).toHaveCount(1);
    });
  });

  test("closing the camera while it is still starting leaves no camera on", async ({
    page,
  }) => {
    await trackCameraStreams(page);
    await holdDeviceLists(page);
    await openFiles(page);
    const lists = deviceLists(page);

    await test.step("Open the camera; it has its stream and waits for the device list", async () => {
      await lists.hold();
      const camera = await openCamera(page);
      await expect.poll(lists.held).toBeGreaterThan(0);
      await expect.poll(() => liveCameraTracks(page)).toBeGreaterThan(0);

      await page.keyboard.press("Escape");
      await expect(camera).toBeHidden();
      // Closing stops the camera at once, not when the device list is back.
      await expect.poll(() => liveCameraTracks(page)).toBe(0);
    });

    await test.step("Once the device list comes back, no camera track is left on", async () => {
      await lists.release();
      await expect.poll(() => liveCameraTracks(page)).toBe(0);
    });
  });

  test("the camera still opens when the device list fails", async ({
    page,
  }) => {
    await trackCameraStreams(page);
    await holdDeviceLists(page);
    await openFiles(page);
    const lists = deviceLists(page);
    await lists.hold();
    const camera = await openCamera(page);
    await expect.poll(lists.held).toBeGreaterThan(0);

    await test.step("The device list fails: the live picture shows", async () => {
      await lists.release({ fail: true });
      await expectLiveCamera(camera);
    });

    await test.step("Close leaves no camera track on", async () => {
      await cameraButtons(camera).close.click();
      await expect(camera).toBeHidden();
      await expect.poll(() => liveCameraTracks(page)).toBe(0);
    });
  });

  test("a photo that can't be saved shows an error, and the camera goes back to live", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.toBlob = function (callback) {
        setTimeout(() => callback(null));
      };
    });
    await openFiles(page);
    const camera = await openCamera(page);
    const buttons = cameraButtons(camera);
    await expectLiveCamera(camera);
    await buttons.capture.click();
    await expectToast(
      page,
      "The photo could not be saved. Please take it again.",
    );
    await expect(
      camera.getByRole("img", { name: "Camera preview" }),
    ).toHaveCount(0);
    await expectLiveCamera(camera);
    await expect(page.getByRole("dialog", { name: "Upload File" })).toHaveCount(
      0,
    );
  });

  test("the camera leaves the files already chosen on a consent form", async ({
    page,
  }) => {
    const { consentsUrl } = await createConsentEncounter("Camera Consent");
    await goToConsentsTab(page, consentsUrl);
    await page.getByRole("button", { name: "Add Consent" }).click();
    const sheet = page.getByRole("dialog", { name: "Add Consent" });
    const nameFields = sheet.getByPlaceholder("File Name", { exact: true });
    const openSheetCamera = async () => {
      await sheet.getByRole("button", { name: "Select Files" }).click();
      await page.getByRole("menuitem", { name: "Open Camera" }).click();
      const camera = page.getByRole("dialog", { name: "Camera", exact: true });
      await expectLiveCamera(camera);
      return { camera, buttons: cameraButtons(camera) };
    };

    await test.step("Choose a file", async () => {
      await chooseConsentSheetFiles(page, [PNG]);
      await expect(nameFields).toHaveCount(1);
      await nameFields.fill(STAGED_NAME);
    });

    for (const dismissal of ["Escape", "Close", "Retake, then Close"]) {
      await test.step(`${dismissal} on the camera keeps the chosen file`, async () => {
        const { camera, buttons } = await openSheetCamera();
        await buttons.capture.click();
        await expect(
          camera.getByRole("img", { name: "Camera preview" }),
        ).toBeVisible();
        if (dismissal === "Escape") {
          await page.keyboard.press("Escape");
        } else {
          if (dismissal.startsWith("Retake")) {
            await buttons.retake.click();
            await expectLiveCamera(camera);
            await expect(buttons.close).toBeVisible();
          }
          await buttons.close.click();
        }
        await expect(camera).toBeHidden();
        await expect(sheet).toBeVisible();
        await expect(nameFields).toHaveCount(1);
        await expect(nameFields).toHaveValue(STAGED_NAME);
        await expect(sheet.getByText("sample_img1.png")).toBeVisible();
      });
    }

    await test.step("A kept photo is added beside the chosen file", async () => {
      const { camera, buttons } = await openSheetCamera();
      await buttons.capture.click();
      await buttons.keep.click();
      await expect(camera).toBeHidden();
      await expect(nameFields).toHaveCount(2);
      await expect(nameFields.first()).toHaveValue(STAGED_NAME);
      await expect(sheet.getByText("sample_img1.png")).toBeVisible();
      await expect(sheet.getByText(/^capture\./)).toBeVisible();
    });
  });

  test("records audio and uploads it", async ({ page }) => {
    const name = `Voice note ${faker.string.alphanumeric(6)}`;
    await openFiles(page);

    await test.step("Open the recorder", async () => {
      await openRecorder(page);
      await expect(
        page.getByText("Click the button to start recording"),
      ).toBeVisible();
    });

    await test.step("Record, stop, and start again", async () => {
      await page.getByRole("button", { name: "Record Audio" }).click();
      await recordOneSecond(page);
      await page.getByRole("button", { name: "Stop Recording" }).click();
      await expect(
        page.getByRole("heading", { name: "Audio Recorded" }),
      ).toBeVisible();
      await expect(page.locator("audio")).toBeVisible();

      await page.getByRole("button", { name: "Start Again" }).click();
      await recordOneSecond(page);
      await page.getByRole("button", { name: "Stop Recording" }).click();
      await expect(
        page.getByRole("heading", { name: "Audio Recorded" }),
      ).toBeVisible();
      await expect(page.locator("audio")).toBeVisible();
    });

    const dialog = page.getByRole("dialog", { name: "Upload File" });

    await test.step("Done opens the upload dialog with the recording", async () => {
      await page.getByRole("button", { name: "Done" }).click();
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(/^recording_.+\.mp3$/)).toBeVisible();
      await expect(
        dialog.getByRole("textbox", { name: "File Name" }),
      ).toHaveValue("");
    });

    await test.step("Upload it: the recording is listed as Audio with Play", async () => {
      await dialog.getByRole("textbox", { name: "File Name" }).fill(name);
      await dialog.getByRole("button", { name: "Upload" }).click();
      await expectToast(page, "File Uploaded Successfully");
      await expect(dialog).toBeHidden();

      const row = fileRow(page, `${name}.mp3`);
      await expect(row.getByRole("cell").nth(1)).toHaveText("Audio");
      await expect(
        row.getByRole("button", { name: "Play", exact: true }),
      ).toBeVisible();
    });
  });

  test("explains how to allow the camera and the microphone when access is refused", async ({
    page,
  }) => {
    // The browser refuses access, as after the user selects Block.
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(
          new DOMException("Permission denied", "NotAllowedError"),
        );
    });
    await openFiles(page);

    await test.step("The camera shows how to clear the blocked permission", async () => {
      const camera = await openCamera(page);
      await expect(
        camera.getByRole("heading", { name: "Camera permission denied" }),
      ).toBeVisible();
      await expect(
        camera.getByText("Click the settings icon in browser address bar"),
      ).toBeVisible();
      await expect(
        camera.getByText("Clear blocked camera permissions"),
      ).toBeVisible();
      const buttons = cameraButtons(camera);
      await expect(buttons.capture).toHaveCount(0);
      await buttons.close.click();
      await expect(camera).toBeHidden();
    });

    await test.step("The recorder asks to allow the microphone", async () => {
      await openRecorder(page);
      await page.getByRole("button", { name: "Record Audio" }).click();
      await expect(
        page.getByRole("heading", {
          name: "Please allow microphone permission in site settings",
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Click here to know how to allow" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Record Audio" }),
      ).toBeHidden();
      await page.getByRole("button", { name: "Cancel" }).click();
      await expect(
        page.getByRole("heading", {
          name: "Please allow microphone permission in site settings",
        }),
      ).toBeHidden();
    });

    expect(await listFilesViaApi("patient", patientId)).toHaveLength(0);
  });
});
