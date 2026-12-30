import { readPrintedText } from "tests/helper/printPdf";
import { expect, test } from "tests/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/facility/test/"))
      return route.fulfill({ json: { id: "test", name: "Test Facility" } });
    if (!path.includes("/medication/prescription/")) return route.abort();
    const first = path.endsWith("/first/");
    const name = first ? "Medicine A" : "Medicine B";
    return route.fulfill({
      json: {
        id: first ? "first" : "second",
        encounter: {
          patient: {
            id: "patient",
            name: "Test Patient",
            year_of_birth: 1980,
            gender: "male",
          },
          period: { start: "2026-04-01T07:00:00" },
        },
        status: "active",
        created_date: "2026-04-01T07:00:00",
        prescribed_by: { first_name: "Asha", last_name: "Rao" },
        medications: [
          {
            medication: { code: "stopped", display: "Do not take" },
            status: "active",
            do_not_perform: true,
            dosage_instruction: [],
          },
          {
            medication: { code: name, display: name },
            status: "active",
            note: first ? undefined : "See specialist plan",
            dosage_instruction: first
              ? [{ as_needed_boolean: false, text: "Daily" }]
              : [],
          },
        ],
      },
    });
  });
});

test("a failed prescription prevents printing a partial batch until retry", async ({
  page,
}) => {
  await page.route(
    "**/medication/prescription/second/**",
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await page.goto("/tests/fixtures/clinical/index.html?case=prescriptions");
  const print = page.getByRole("button", { name: /^Print/ });
  const error = page
    .getByRole("alert")
    .filter({ hasText: "Could not load all prescriptions." });
  await expect(error.or(print)).toBeVisible({ timeout: 45000 });
  await expect(print).toHaveCount(0);
  await error.getByRole("button", { name: "Retry" }).click();
  await expect(print).toBeEnabled({ timeout: 45000 });
  await expect(error).toHaveCount(0);
  expect(await readPrintedText(page)).toContain("Medicine B");
});

test("the PDF includes the medicine and note even without structured dosing instructions", async ({
  page,
}) => {
  await page.goto("/tests/fixtures/clinical/index.html?case=prescriptions");
  await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled({
    timeout: 45000,
  });
  const text = await readPrintedText(page);
  expect(text).not.toContain("Do not take");
  expect(text).toContain("Medicine A");
  expect(text).toContain("Medicine B");
  expect(text).toContain("No dosing instructions recorded");
  expect(text).toContain("See specialist plan");
});
