import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "tests/test";

test.use({ serviceWorkers: "block", locale: "en" });

const english = readFileSync("public/locale/en.json");
const version = createHash("sha256").update(english).digest("hex").slice(0, 16);
const versionedPath = `/locale/${version}/en.json`;

test("the English translation URL identifies the file it serves", async ({
  page,
}) => {
  const responsePromise = page.waitForResponse(
    (res) => new URL(res.url()).pathname === versionedPath,
  );
  await page.goto("/login");
  const response = await responsePromise;
  expect(await response.text()).toBe(english.toString());
});

test("an older build can still translate the login page after its locale is removed", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route(/\/locale\/.*en\.json$/, (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path === versionedPath) {
      // A missing asset can return the SPA entry point with HTTP 200.
      return route.fulfill({ contentType: "text/html", body: "<html></html>" });
    }
    return route.continue();
  });

  await page.goto("/login");
  await expect(page.getByRole("button", { name: /^sign in$/i })).toBeVisible();
  expect(requests).toEqual([versionedPath, "/locale/en.json"]);
});
