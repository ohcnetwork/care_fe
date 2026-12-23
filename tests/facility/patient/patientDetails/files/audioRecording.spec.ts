import { expect, test, type Page } from "@playwright/test";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

declare global {
  interface Window {
    micTracks: MediaStreamTrack[];
    grantMic?: () => void;
  }
}

async function openRecorder(page: Page, delayPermission = false) {
  await page.addInitScript((delay) => {
    window.micTracks = [];
    // Exercise the browser's MediaRecorder without a physical microphone.
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const destination = context.createMediaStreamDestination();
      const oscillator = context.createOscillator();
      oscillator.connect(destination);
      oscillator.start();
      window.micTracks.push(...destination.stream.getTracks());
      if (delay)
        await new Promise<void>((resolve) => {
          window.grantMic = resolve;
        });
      return destination.stream;
    };
  }, delayPermission);
  await page.goto(
    `/facility/${getFacilityId()}/patient/${getPatientId()}/demography`,
  );
  await page.getByRole("tab", { name: "Files", exact: true }).click();
  await page.getByRole("button", { name: "Add Files" }).click();
  await page.getByRole("menuitem", { name: "Record Audio" }).click();
  await page.getByRole("button", { name: "Record Audio" }).click();
}

function trackStates(page: Page) {
  return page.evaluate(() => window.micTracks.map((track) => track.readyState));
}

test("Back releases the only audio track during capture", async ({ page }) => {
  await openRecorder(page);
  await expect(
    page.getByRole("button", { name: "Stop Recording" }),
  ).toBeVisible();
  await expect.poll(() => trackStates(page)).toEqual(["live"]);
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Demography" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect.poll(() => trackStates(page)).toEqual(["ended"]);
});

test("Cancel discards microphone permission granted after dismissal", async ({
  page,
}) => {
  await openRecorder(page, true);
  await expect.poll(() => trackStates(page)).toEqual(["live"]);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.evaluate(() => window.grantMic?.());
  await expect.poll(() => trackStates(page)).toEqual(["ended"]);
  await expect(
    page.getByRole("button", { name: "Stop Recording" }),
  ).toBeHidden();
});

test("Stop keeps the preview until Done passes the file to the upload dialog", async ({
  page,
}) => {
  await openRecorder(page);
  const stop = page.getByRole("button", { name: "Stop Recording" });
  await expect(stop).toContainText(/00:0[1-9]/);
  await stop.click();
  const preview = page.locator("audio[src^='blob:']");
  await expect(preview).toBeVisible();
  const url = await preview.evaluate((el) => (el as HTMLAudioElement).src);
  expect(
    await page.evaluate(
      async (url) => (await (await fetch(url)).blob()).size,
      url,
    ),
  ).toBeGreaterThan(0);
  await expect.poll(() => trackStates(page)).toEqual(["ended"]);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("textbox", { name: "File Name" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      (url) =>
        fetch(url).then(
          () => true,
          () => false,
        ),
      url,
    ),
  ).toBe(false);
});
