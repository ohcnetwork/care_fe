import { expect, test, type Route } from "tests/test";

const products = [
  { slug: "alpha", id: "id-alpha", name: "Product Alpha" },
  { slug: "beta", id: "id-beta", name: "Product Beta" },
];

function range(low: string, high: string, code: string, display: string) {
  const unit = { code, display, system: "http://unitsofmeasure.org" };
  return {
    as_needed_boolean: false,
    dose_and_rate: {
      type: "ordered",
      dose_range: { low: { value: low, unit }, high: { value: high, unit } },
    },
  };
}

const template = {
  id: "template",
  name: "Medication set",
  template_data: {
    medication_request: [
      ...products.map(({ slug }) => ({ requested_product: slug })),
      {
        medication: { system: "test", code: "range", display: "Precise range" },
        dosage_instruction: [
          {
            ...range("123.123456", "234.123456", "[iU]", "international unit"),
            additional_instruction: [
              {
                code: "long",
                display:
                  "After eating, take with plenty of water, may cause drowsiness",
                system: "test",
              },
            ],
          },
          range("1", "2", "mg", "mg"),
        ],
      },
      ...["one", "two"].map((code) => ({
        medication: { system: "test", code, display: `Coded ${code}` },
      })),
    ],
  },
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/questionnaire_response_template/") {
      return route.fulfill({ json: { count: 1, results: [template] } });
    }
    const product = products.find(
      ({ slug }) => path === `/api/v1/product_knowledge/${slug}/`,
    );
    return route.fulfill({ json: product ?? { count: 0, results: [] } });
  });
  await page.goto("/tests/fixtures/clinical/index.html?case=templates");
  const button = page.getByRole("button", { name: "Templates 1" });
  await expect(button).toBeVisible({ timeout: 45000 });
  await button.click();
  await page.getByRole("heading", { name: template.name }).click();
  // Let the sheet finish looking up names before controlling the add requests.
  for (const product of products) {
    await expect(
      page.getByRole("button", { name: product.name }),
    ).toBeVisible();
  }
});

test("out-of-order additions hold Save and follow a moved repeat row", async ({
  page,
}) => {
  let first!: Route;
  await page.route("**/api/v1/product_knowledge/alpha/", (route) => {
    first = route;
  });
  await page.getByRole("button", { name: "Product Alpha" }).click();
  await expect.poll(() => !!first).toBe(true);
  const success = page.getByText("Medication added", { exact: true });
  await expect.soft(success).toHaveCount(0, { timeout: 1000 });
  await page.getByRole("button", { name: "Product Beta" }).click();
  const ids = page.getByLabel("Medication identifiers");
  await expect(ids).toHaveText('["existing","id-beta"]');
  await expect.soft(success).toHaveCount(1, { timeout: 1000 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Remove earlier row" }).click();
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect.soft(save).toBeDisabled({ timeout: 1000 });
  await first.fallback();
  await expect(ids).toHaveText('["existing","id-beta","id-alpha"]');
  await expect(page.getByLabel("Last row updated")).toHaveText("0");
  await expect(save).toBeEnabled();
  await expect(success).toHaveCount(2);
});

test("a pending template cannot write to another patient", async ({ page }) => {
  let lookup!: Route;
  await page.route("**/api/v1/product_knowledge/alpha/", (route) => {
    lookup = route;
  });
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect.poll(() => !!lookup).toBe(true);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Change patient" }).click();
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await lookup.fallback();
  // Reopen the sheet after the old request completes to check for late writes.
  await (await lookup.request().response())?.finished();
  await page.getByRole("button", { name: /^Templates / }).click();
  await expect(
    page.getByRole("heading", { name: template.name }),
  ).toBeVisible();
  await expect(page.getByLabel("Medication identifiers")).toHaveText(
    '["existing"]',
  );
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
});

test("two coded medications selected in the same turn both survive", async ({
  page,
}) => {
  const codes = page.getByRole("button", { name: /^Coded / });
  await expect(codes).toHaveCount(2);
  await codes.evaluateAll((buttons) =>
    buttons.forEach((button) => (button as HTMLButtonElement).click()),
  );
  await expect(page.getByLabel("Medication identifiers")).toHaveText(
    '["existing","one","two"]',
  );
});

for (const [action, status] of [
  ["Product Alpha", 404],
  ["Apply", 404],
  ["Product Alpha", 200], // malformed response with no product ID
] as const) {
  test(`${action} adds no rows when a lookup returns no product ID (HTTP ${status})`, async ({
    page,
  }) => {
    await page.route("**/api/v1/product_knowledge/alpha/", (route) =>
      route.fulfill({ status, json: {} }),
    );
    await page.getByRole("button", { name: action, exact: true }).click();
    const toast = page.locator("[data-sonner-toast]");
    await expect(toast).toBeVisible();
    await expect.soft(toast).toHaveText(["Failed to apply template"]);
    await expect(page.getByLabel("Medication identifiers")).toHaveText(
      '["existing"]',
    );
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Save", exact: true }),
    ).toBeEnabled();
  });
}

test("a six-decimal range shows both endpoints and the entire unit", async ({
  page,
}) => {
  await page.getByRole("button", { name: /Precise range/ }).click();
  await page.keyboard.press("Escape");
  const name = "123.123456 → 234.123456 international unit";
  const range = page.getByRole("button", { name, exact: true });
  await expect(range).toBeVisible();
  const [content, available] = await range.evaluate((el) => [
    el.scrollWidth,
    el.clientWidth,
  ]);
  expect(content).toBeLessThanOrEqual(available);
  const second = page.getByRole("button", {
    name: "1.00 → 2.00 mg",
    exact: true,
  });
  const duration = page.getByRole("textbox", { name: "Duration" }).last();
  const secondY = await second.evaluate((el) => el.getBoundingClientRect().top);
  const durationY = await duration.evaluate(
    (el) => el.getBoundingClientRect().top,
  );
  expect(Math.abs(secondY - durationY)).toBeLessThan(2);
  await page.getByTitle("Show Advanced Fields").last().click();
  const instructions = page.getByRole("button", { name: /After eating/ });
  await expect(instructions).toBeVisible();
  const width = await instructions.evaluate(
    (el) => el.getBoundingClientRect().width,
  );
  expect(width).toBeLessThanOrEqual(300);
});

test("a stalled product lookup releases Save and reports failure", async ({
  page,
}) => {
  await page.clock.install();
  let lookup: Route | undefined;
  await page.route("**/api/v1/product_knowledge/alpha/", (route) => {
    lookup = route;
  });
  await page.getByRole("button", { name: "Product Alpha" }).click();
  await expect.poll(() => !!lookup).toBe(true);
  await page.keyboard.press("Escape");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await page.clock.fastForward(10_000);
  await expect(save).toBeEnabled();
  await expect(page.getByText("Failed to apply template")).toBeVisible();
  await expect(page.getByLabel("Medication identifiers")).toHaveText(
    '["existing"]',
  );
});

test("a template with two conflicting medication identifiers is rejected", async ({
  page,
}) => {
  const ambiguous = {
    ...template,
    template_data: {
      medication_request: [
        {
          requested_product: "alpha",
          medication: {
            system: "test",
            code: "other",
            display: "Other product",
          },
        },
      ],
    },
  };
  await page.route("**/questionnaire_response_template/**", (route) =>
    route.fulfill({ json: { count: 1, results: [ambiguous] } }),
  );
  await page.reload();
  await page.getByRole("button", { name: "Templates 1" }).click();
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText("Failed to apply template")).toBeVisible();
  await expect(page.getByLabel("Medication identifiers")).toHaveText(
    '["existing"]',
  );
});
