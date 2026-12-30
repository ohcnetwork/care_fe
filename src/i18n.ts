import { PlugConfig } from "@/types/plugConfig";
import careConfig from "@careConfig";
import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import HttpApi from "i18next-http-backend";
import resourcesToBackend from "i18next-resources-to-backend";
import { initReactI18next } from "react-i18next";
import { z } from "zod";

export const LANGUAGES = {
  en: "English",
  ta: "தமிழ்",
  ml: "മലയാളം",
  mr: "मराठी",
  kn: "ಕನ್ನಡ",
  hi: "हिन्दी",
} as const;

const DEFAULT_NAMESPACE = "care_fe";

let pluginConfigs: PlugConfig[] = [];

const namespaceToUrl = (namespace: string) => {
  if (namespace === DEFAULT_NAMESPACE) {
    return "/";
  }

  const pluginConfig = pluginConfigs.find(
    (config) => config.meta?.name === namespace || config.slug === namespace,
  );

  if (typeof pluginConfig?.meta?.localPath === "string") {
    return pluginConfig.meta.localPath;
  }

  if (
    pluginConfig?.meta?.url &&
    z.url().safeParse(pluginConfig.meta.url).success
  ) {
    const url = new URL(pluginConfig.meta.url);
    return url.origin.toString();
  }

  return undefined;
};

const fetchJson = (
  url: string,
  cache: RequestCache = "no-store",
): Promise<Record<string, unknown>> =>
  fetch(url, { cache }).then((response) => {
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.json();
  });

function loadCoreLocale(language: string) {
  const path = __CORE_LOCALE_PATHS__[language];
  const loadUnversioned = () => fetchJson(`/locale/${language}.json`);
  if (!path) return loadUnversioned();

  // An older tab may request a bundle removed by a deployment. Read the
  // current public file without caching if that version is unavailable.
  return fetchJson(path, "default").catch(loadUnversioned);
}

// i18next finishes init, and each language change, only once every namespace
// in `ns` has loaded, and useTranslation suspends the app until then. So only
// the core namespace, served from this origin, is a namespace i18next waits
// for. Plugin translations are added as bundles when they arrive and reached
// through fallbackNS (plugins call useTranslation() without a namespace), so
// a plugin host that never answers can't keep CARE on the loading screen.
const pluginNamespaces = () =>
  pluginConfigs
    .map((config) => config.meta?.name || config.slug)
    .filter((name): name is string => !!name);

const requestedPluginBundles = new Set<string>();

function loadPluginBundles() {
  for (const language of i18n.languages ?? []) {
    for (const namespace of pluginNamespaces()) {
      const bundle = `${language}/${namespace}`;
      const baseUrl = namespaceToUrl(namespace)?.replace(/\/$/, "");
      if (!baseUrl || requestedPluginBundles.has(bundle)) continue;

      requestedPluginBundles.add(bundle);
      fetchJson(`${baseUrl}/locale/${language}.json`)
        .then((resources) =>
          i18n.addResourceBundle(language, namespace, resources, true, true),
        )
        .catch((error) => {
          requestedPluginBundles.delete(bundle);
          console.error(`Failed to load translations for ${bundle}:`, error);
        });
    }
  }
}

/** Called by PluginEngine once the enabled plugins are known. */
export function setPluginTranslations(configs: PlugConfig[]) {
  pluginConfigs = configs;
  i18n.options.fallbackNS = pluginNamespaces();
  loadPluginBundles();
}

export async function initI18n() {
  i18n.on("languageChanged", loadPluginBundles);

  i18n
    .use(HttpApi)
    .use(initReactI18next)
    .use(LanguageDetector)
    .use(
      resourcesToBackend((language, namespace, callback) => {
        // Adding a plugin bundle registers its namespace, so i18next asks for
        // it on language changes; loadPluginBundles fetches those instead.
        if (namespace !== DEFAULT_NAMESPACE) {
          callback(null, {});
          return;
        }

        loadCoreLocale(language)
          .then((resources) => {
            callback(null, resources);
            if (!careConfig.i18nUrl) return;

            // Overrides apply once they arrive, so a slow translation server
            // doesn't hold up the first render.
            const remoteUrl = `${careConfig.i18nUrl}/${language}.json`;
            fetchJson(remoteUrl)
              .then((overrides) =>
                i18n.addResourceBundle(
                  language,
                  namespace,
                  overrides,
                  true,
                  true,
                ),
              )
              .catch((error) =>
                console.warn(
                  `Failed to load remote translations: ${remoteUrl}`,
                  error,
                ),
              );
          })
          .catch((error) => {
            console.error(
              `Failed to load translations for ${language}/${namespace}:`,
              error,
            );
            callback(error, null);
          });
      }),
    )
    .init({
      fallbackLng: "en",
      ns: [DEFAULT_NAMESPACE],
      load: "currentOnly",
      supportedLngs: Object.keys(LANGUAGES),
      interpolation: {
        escapeValue: false,
        skipOnVariables: false,
      },
      defaultNS: DEFAULT_NAMESPACE,
      // Re-render when plugin translations or remote overrides arrive.
      react: { bindI18nStore: "added" },
    });
}

/**
 * @public
 */
export default i18n;
