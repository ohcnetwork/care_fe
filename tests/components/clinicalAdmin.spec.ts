import { expect, type Route, test } from "tests/test";

const unit = { code: "mg", display: "mg", system: "http://unitsofmeasure.org" };
function dose(value: string) {
  return { dose_and_rate: { dose_quantity: { value, unit } } };
}

const medication = {
  code: "product",
  display: "Test medicine",
  system: "local",
};
const orders = [
  {
    id: "latest",
    status: "active",
    medication,
    authored_on: "2025-01-02T00:00:00Z",
    dosage_instruction: [dose("10")],
  },
  {
    id: "earlier",
    status: "active",
    medication,
    authored_on: "2025-01-01T00:00:00Z",
    dosage_instruction: [dose("5"), dose("10")],
  },
];

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/facility/test/")) {
      return route.fulfill({ json: { id: "test", name: "Test Facility" } });
    }
    const results =
      url.pathname.endsWith("/medication/request/") &&
      url.searchParams.get("status")?.split(",").includes("active")
        ? orders
        : [];
    return route.fulfill({ json: { count: results.length, results } });
  });
  await page.goto("/tests/fixtures/clinical/index.html?case=admin");
  const administer = page.getByRole("button", {
    name: "Administer",
    exact: true,
  });
  await expect(administer).toBeVisible({ timeout: 45000 });
  await administer.click();
});

test("an offline save fails without queuing an administration for reconnect", async ({
  page,
}) => {
  const dialog = page.getByRole("dialog");
  let attempts = 0;
  await page.route("**/administration/upsert/", (route) => {
    attempts++;
    return route.abort("internetdisconnected");
  });
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await dialog.getByRole("button", { name: "Administer Medicine" }).click();
  await expect.poll(() => attempts).toBe(1);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeEnabled();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(attempts).toBe(1);
});

test("switching orders displays and submits the new order's first dose", async ({
  page,
}) => {
  let save!: Route;
  await page.route("**/administration/upsert/", (route) => {
    save = route;
  });
  const dialog = page.getByRole("dialog");
  const amount = dialog.getByRole("spinbutton", {
    name: "Amount Administered",
  });
  await expect(amount).toHaveAttribute("placeholder", "10");
  await dialog.getByRole("button", { name: /5 mg/ }).click();
  await expect(dialog.getByRole("radio")).toHaveCount(2);
  const latest = dialog.getByRole("button", { name: /^10 mg/ });
  await expect(latest).toBeEnabled();
  await expect.soft(dialog.getByRole("radio", { name: /5 mg/ })).toBeChecked();
  await expect.soft(amount).toHaveAttribute("placeholder", "5");

  await dialog.getByRole("button", { name: "Administer Medicine" }).click();
  await expect
    .poll(() => save?.request().postDataJSON())
    .toMatchObject({
      datapoints: [
        { request: "earlier", dosage: { dose: { value: "5", unit } } },
      ],
    });
  await expect.soft(latest).toBeDisabled();
  await expect
    .soft(dialog.getByRole("button", { name: "Cancel" }))
    .toBeDisabled();
  await expect
    .soft(dialog.getByRole("button", { name: "Close" }))
    .toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await save.fulfill({ json: [] });
  await expect(dialog).toBeHidden();
});
