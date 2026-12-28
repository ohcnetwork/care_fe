/**
 * Module federation remote for the plugin slot tests
 * (`tests/plugins/pluginSlots.spec.ts`). Same shape as `remoteEntry.js`, but
 * its manifest fills plugin slots (`SupportedPluginComponents` in
 * `src/pluginTypes.ts`):
 *
 * - PatientRegistrationForm: names the facility and writes the patient's name
 *   into the host form through the `form` prop.
 * - FacilityHomeActions: an entry in the facility's Configurations menu.
 * - UserProfileSections: a section on a user's profile.
 * - PatientSearchActions: always throws, to check that one broken plugin
 *   component leaves the host page working.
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
    const h = React.createElement;

    const PatientRegistrationForm = ({ form, facilityId }) =>
      h(
        "section",
        { "aria-label": "Test plugin registration" },
        h("p", null, `Test plugin registration for facility ${facilityId}`),
        h(
          "button",
          {
            type: "button",
            onClick: () =>
              form.setValue("name", "Plugin Filled Name", {
                shouldDirty: true,
              }),
          },
          "Fill name from test plugin",
        ),
      );

    const FacilityHomeActions = ({ facility, className }) =>
      h(
        "div",
        { className, role: "note" },
        `Test plugin action for ${facility.name}`,
      );

    const UserProfileSections = ({ user, isOwnProfile }) =>
      h(
        "section",
        { "aria-label": "Test plugin profile section" },
        `Test plugin profile of ${user.username} (${
          isOwnProfile ? "own profile" : "another user"
        })`,
      );

    const PatientSearchActions = () => {
      throw new Error("Test plugin slot failure");
    };

    return {
      __esModule: true,
      default: {
        plugin: "care_test_plugin",
        routes: {},
        extends: [],
        components: {
          PatientRegistrationForm,
          FacilityHomeActions,
          UserProfileSections,
          PatientSearchActions,
        },
      },
    };
  });
};
