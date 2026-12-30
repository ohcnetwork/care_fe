/**
 * Module federation remote for the sidebar tests of a CARE app
 * (`tests/navigation/pluginNavItems.spec.ts`). Same shape as `remoteEntry.js`;
 * its manifest adds facility pages to the navigation and hides a built-in
 * item (`PluginManifest` in `src/pluginTypes.ts`):
 *
 * - navItems: "Test App Reports" in the facility sidebar.
 * - billingNavItems: "Test App Claims" under Billing.
 * - userNavItems: "Test App Preferences" in the sidebar user menu.
 * - hiddenNavItems: the built-in "Resource" link (`facility.resources`).
 * - routes: a page for each of the three items.
 */
let shareScope;

export const init = (scope) => {
  shareScope = scope;
};

async function importShared(name) {
  const entry = Object.values(shareScope[name])[0];
  const module = await (await entry.get())();
  return module.default ?? module;
}

export const get = (name) => {
  if (name !== "./manifest") {
    return Promise.reject(new Error(`Unknown module ${name}`));
  }
  return Promise.resolve(async () => {
    const React = await importShared("react");
    const page = (text) => React.createElement("h1", null, text);

    return {
      __esModule: true,
      default: {
        plugin: "care_test_plugin",
        routes: {
          "/facility/:facilityId/test-app/reports": ({ facilityId }) =>
            page(`Test app reports of ${facilityId}`),
          "/facility/:facilityId/billing/test-app-claims": ({ facilityId }) =>
            page(`Test app claims of ${facilityId}`),
          "/facility/:facilityId/users/:username/test-app-preferences": ({
            username,
          }) => page(`Test app preferences of ${username}`),
        },
        navItems: [
          {
            id: "care_test_plugin.reports",
            name: "Test App Reports",
            url: "test-app/reports",
          },
        ],
        billingNavItems: [
          {
            id: "care_test_plugin.claims",
            name: "Test App Claims",
            url: "/billing/test-app-claims",
          },
        ],
        userNavItems: [
          {
            id: "care_test_plugin.preferences",
            name: "Test App Preferences",
            url: "test-app-preferences",
          },
        ],
        hiddenNavItems: ["facility.resources"],
        extends: [],
        components: {},
      },
    };
  });
};
