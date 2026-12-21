import { type Page } from "@playwright/test";
import fs from "fs";
import path from "path";

/**
 * A fake clinical CARE app (`tests/fixtures/plugin/clinicalAppRemoteEntry.js`):
 * a "camera" device type, an encounter tab, an encounter file tab and a
 * workspace widget. Served from its own origin, with its translations.
 */
export const clinicalApp = {
  slug: "care_e2e_clinical",
  origin: "https://clinical-app.test",
  /** The workspace widget type: `<slug>.<widget key>`. */
  widgetType: "care_e2e_clinical.vitals_strip",
  widgetTitle: "E2E Vitals Strip",
  tabKey: "e2e_monitoring",
  tabTitle: "Monitoring Feed",
  fileTabTitle: "Waveforms",
  deviceType: "camera",
} as const;

/**
 * Lists the clinical app as the only installed app on this page (the
 * instance's app list is answered in the page, so other specs never see
 * it) and serves its bundle and translations.
 */
export async function mockClinicalApp(page: Page) {
  const remoteEntry = fs.readFileSync(
    path.resolve("tests/fixtures/plugin/clinicalAppRemoteEntry.js"),
    "utf-8",
  );
  const remoteUrl = `${clinicalApp.origin}/${clinicalApp.slug}/remoteEntry.js`;
  await page.route("**/api/v1/plug_config/", (route) =>
    route.fulfill({
      json: {
        configs: [
          {
            slug: clinicalApp.slug,
            meta: { url: remoteUrl, name: "E2E Clinical App" },
          },
        ],
      },
    }),
  );
  await page.route(`${clinicalApp.origin}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    const headers = { "Access-Control-Allow-Origin": "*" };
    if (pathname === `/${clinicalApp.slug}/remoteEntry.js`) {
      return route.fulfill({
        headers,
        body: remoteEntry,
        contentType: "application/javascript",
      });
    }
    if (pathname === "/locale/en.json") {
      return route.fulfill({
        headers,
        json: {
          [`ENCOUNTER_TAB__${clinicalApp.tabKey}`]: clinicalApp.tabTitle,
          e2e_waveforms: clinicalApp.fileTabTitle,
        },
      });
    }
    return route.abort();
  });
}
