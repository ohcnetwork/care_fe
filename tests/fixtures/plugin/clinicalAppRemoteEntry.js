/**
 * Module federation remote of a fake clinical CARE app, for
 * `tests/plugins/pluginClinicalApp.spec.ts`. Same shape as `remoteEntry.js`;
 * its manifest (`PluginManifest` in `src/pluginTypes.ts`) adds:
 *
 * - devices: the "camera" device type (the one device type the backend
 *   registers out of the box), with a card for the device page and a
 *   section on the encounter Overview that lists the encounter's cameras.
 * - encounterTabs: "e2e_monitoring", titled "Monitoring Feed" by the app's
 *   translations (served next to the remote as `/locale/en.json`).
 * - encounterFileTabs: "e2e_waveforms", titled "Waveforms".
 * - encounterWidgets: "vitals_strip", a workspace section "E2E Vitals Strip".
 *
 * The app reads the API like a real app: from the host's API URL with the
 * signed-in user's token.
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

async function apiGet(path) {
  const response = await fetch(`${window.__CORE_ENV__.apiUrl}${path}`, {
    headers: {
      Authorization: `Bearer ${localStorage.getItem("care_access_token")}`,
    },
  });
  if (!response.ok) throw new Error(`GET ${path}: ${response.status}`);
  return response.json();
}

export const get = (name) => {
  if (name !== "./manifest") {
    return Promise.reject(new Error(`Unknown module ${name}`));
  }
  return Promise.resolve(async () => {
    const React = await importShared("react");
    const h = React.createElement;

    const section = (label, ...children) =>
      h("section", { "aria-label": label }, h("h2", null, label), ...children);

    const CameraCard = ({ device, facilityId }) =>
      section(
        "E2E camera app",
        h(
          "p",
          null,
          `Camera ${device.registered_name} of facility ${facilityId}`,
        ),
      );

    const CameraOverview = ({ encounter }) => {
      const [names, setNames] = React.useState(null);
      React.useEffect(() => {
        let active = true;
        apiGet(
          `/api/v1/facility/${encounter.facility.id}/device/?current_encounter=${encounter.id}&care_type=camera`,
        ).then((data) => {
          if (active) setNames(data.results.map((d) => d.registered_name));
        });
        return () => {
          active = false;
        };
      }, [encounter.id, encounter.facility.id]);
      return section(
        "E2E camera feeds",
        names === null
          ? h("p", null, "Loading cameras")
          : names.length
            ? h(
                "ul",
                null,
                names.map((name) => h("li", { key: name }, name)),
              )
            : h("p", null, "No camera linked"),
      );
    };

    const MonitoringTab = ({ encounter, patient }) =>
      section(
        "E2E monitoring feed",
        h("p", null, `Monitoring ${patient.name} in encounter ${encounter.id}`),
      );

    const WaveformsTab = ({ type, encounter }) =>
      section(
        "E2E waveforms",
        h("p", null, `Waveforms of ${type} ${encounter ? encounter.id : ""}`),
      );

    const VitalsStrip = ({ encounterId, title }) =>
      section(
        title || "E2E Vitals Strip",
        h("p", null, `Vitals strip for encounter ${encounterId}`),
      );

    return {
      __esModule: true,
      default: {
        plugin: "care_e2e_clinical",
        routes: {},
        extends: [],
        components: {},
        devices: [
          {
            type: "camera",
            showPageCard: CameraCard,
            encounterOverview: CameraOverview,
          },
        ],
        encounterTabs: { e2e_monitoring: MonitoringTab },
        encounterFileTabs: { e2e_waveforms: WaveformsTab },
        encounterWidgets: {
          vitals_strip: {
            component: VitalsStrip,
            title: "E2E Vitals Strip",
            description: "Live vitals from the E2E clinical app.",
            configSchema: { type: "object", properties: {} },
          },
        },
      },
    };
  });
};
