import type { QueryClient } from "@tanstack/react-query";
import { mockTestPlugin } from "tests/helper/testPlugin";
import { expect, test } from "tests/test";

interface PluginWindow {
  __CARE_PLUGIN_RUNTIME__?: { meta: Record<string, unknown> };
  __TSR_ROUTER__: {
    routesByPath: Record<string, unknown>;
    options: { context: { queryClient: QueryClient } };
  };
}

test.use({ serviceWorkers: "block" });

test("loading a plugin without pages keeps existing routes mounted", async ({
  page,
}) => {
  await mockTestPlugin(page);
  await page.goto("/login");

  await page.waitForFunction(
    () =>
      (window as unknown as PluginWindow).__TSR_ROUTER__?.routesByPath[
        "/test-plugin/router"
      ],
  );
  const router = await page.evaluateHandle(
    () => (window as unknown as PluginWindow).__TSR_ROUTER__,
  );
  const original = await router.evaluateHandle(
    (r) => r.routesByPath["/test-plugin/router"],
  );

  await page.route("**/widget/remoteEntry.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `export function init() {}
      export const get = async () => () => ({
        __esModule: true, default: { plugin: "widget", routes: {} }
      });`,
    }),
  );
  await router.evaluate((r) => {
    const client = r.options.context.queryClient;
    client.setQueryData(
      ["enabled-plugins"],
      (data: { configs: unknown[] } | undefined) => ({
        configs: [
          ...(data?.configs ?? []),
          { slug: "widget", meta: { url: "/widget/remoteEntry.js" } },
        ],
      }),
    );
  });
  await page.waitForFunction(
    () =>
      (window as unknown as PluginWindow).__CARE_PLUGIN_RUNTIME__?.meta.widget,
  );
  expect(
    await router.evaluate(
      (r, first) => r.routesByPath["/test-plugin/router"] === first,
      original,
    ),
  ).toBe(true);

  await router.evaluate((r) => {
    r.options.context.queryClient.setQueryData(["enabled-plugins"], {
      configs: [],
    });
  });
  await expect
    .poll(() => router.evaluate((r) => "/test-plugin/router" in r.routesByPath))
    .toBe(false);
});
