import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/**
 * CARE ships only the core vital signs in `public/config/plots.json`, and an
 * instance supplies its own chart sets. Specs that chart more (blood gas,
 * respiratory support, fluid balance) serve the documented example instead,
 * which keeps that example in working order.
 */
export async function serveExampleObservationCharts(page: Page) {
  const example = readFileSync("docs/examples/observation-charts.json", "utf8");
  await page.route("**/config/plots.json*", (route) =>
    route.fulfill({ contentType: "application/json", body: example }),
  );
}
