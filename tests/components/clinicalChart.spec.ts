import { expect, test, type Route } from "tests/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/facility/test/"))
      return route.fulfill({
        json: {
          id: "test",
          name: "Test Facility",
          print_templates: [{ slug: "default", page: { size: "A5" } }],
        },
      });
    if (path.endsWith("/encounter/visit/")) {
      return route.fulfill({
        json: {
          patient: {
            name: "Test Patient",
            year_of_birth: 1980,
            gender: "male",
          },
          period: { start: "2026-04-01T07:00:00", end: "2026-04-07T18:00:00" },
        },
      });
    }
    if (path.endsWith("/medication/request/")) {
      return route.fulfill({
        json: {
          count: 1,
          results: [
            {
              id: "order",
              medication: { code: "A", display: "Medicine A" },
              status: "active",
              authored_on: "2026-04-01T07:00:00",
              dosage_instruction: [{ as_needed_boolean: false, text: "Daily" }],
            },
          ],
        },
      });
    }
    return route.abort();
  });
});

test("a failed administration history blocks printing until a successful retry, even for an empty record", async ({
  page,
}) => {
  let failed = false;
  await page.route("**/medication/administration/**", (route) => {
    if (!failed) {
      failed = true;
      return route.fulfill({ status: 503, json: {} });
    }
    return route.fulfill({ json: { count: 0, results: [] } });
  });
  await page.goto("/tests/fixtures/clinical/index.html?case=chart");
  const print = page.getByRole("button", { name: /^Print/ });
  const error = page
    .getByRole("alert")
    .filter({ hasText: "Could not load the administration chart." });
  await expect(error.or(print)).toBeVisible({ timeout: 45000 });
  await expect(print).toHaveCount(0);
  await error.getByRole("button", { name: "Retry" }).click();
  await expect(print).toBeEnabled({ timeout: 45000 });
  await expect(error).toHaveCount(0);

  // A new administration could have been recorded since the first preview.
  let refresh: Route | undefined;
  await page.route("**/medication/administration/**", (route) => {
    refresh = route;
  });
  await page.getByRole("button", { name: "Reopen chart" }).click();
  await expect.poll(() => !!refresh).toBe(true);
  await expect(print).toHaveCount(0);
  await refresh!.fulfill({ status: 503, json: {} });
  await expect(error).toBeVisible();
  await expect(print).toHaveCount(0);
});

test("six-decimal doses stay inside the final two slots of a full A5 chart", async ({
  page,
}) => {
  const results = ["13:00", "19:00"].map((time) => ({
    request: "order",
    occurrence_period_start: `2026-04-07T${time}:00`,
    dosage: { dose: { value: "0.000001", unit: { display: "mg" } } },
  }));
  await page.route("**/medication/administration/**", (route) =>
    route.fulfill({ json: { count: 2, results } }),
  );
  await page.goto("/tests/fixtures/clinical/index.html?case=chart");
  await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled({
    timeout: 45000,
  });
  const data = await page
    .locator("iframe")
    .evaluate(
      async (frame: HTMLIFrameElement) =>
        new Uint8Array(await (await fetch(frame.src)).arrayBuffer()),
    );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data });
  try {
    const pdf = await task.promise;
    const sheet = await pdf.getPage(1);
    expect(sheet.view[2]).toBeCloseTo((210 * 72) / 25.4, 1);
    const text = await sheet.getTextContent();
    const doses = text.items.flatMap((item) =>
      "str" in item && item.str.startsWith("0.000001")
        ? [{ x: item.transform[4], width: item.width }]
        : [],
    );
    expect(doses).toHaveLength(2);
    expect(doses[0].x + doses[0].width).toBeLessThan(doses[1].x);
    const margin = (10 * 72) / 25.4;
    expect(doses[1].x + doses[1].width).toBeLessThanOrEqual(
      sheet.view[2] - margin,
    );
  } finally {
    await task.destroy();
  }
});
