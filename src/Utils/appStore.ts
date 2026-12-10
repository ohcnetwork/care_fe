import i18n from "i18next";

import {
  AppStoreListResponse,
  AppStorePlugin,
  AppStoreTag,
} from "@/types/appStore/appStore";
import { PlugConfig } from "@/types/plugConfig";
import careConfig from "@careConfig";

const PAGE_SIZE = 100;

/** A failed App Store request. `status` is unset for a network failure. */
export class AppStoreError extends Error {
  constructor(public status?: number) {
    super(i18n.t("network_failure"));
  }
}

async function fetchAppStoreJson<T>(
  url: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new AppStoreError(response.status);
  }

  return (await response.json()) as T;
}

// The API 404s/redirects without a trailing slash, and a cross-origin
// redirect response doesn't carry CORS headers, so the browser reports it
// as a blocked CORS request instead of a redirect. Always keep the slash.
function appStoreUrl(path = ""): string {
  const base = careConfig.appStore.apiUrl!.endsWith("/")
    ? careConfig.appStore.apiUrl!
    : `${careConfig.appStore.apiUrl!}/`;
  return path ? `${base}${path.replace(/^\//, "")}` : base;
}

function fetchAppStorePage(
  offset: number,
  signal?: AbortSignal,
): Promise<AppStoreListResponse> {
  const url = new URL(appStoreUrl());
  url.searchParams.set("limit", String(PAGE_SIZE));
  url.searchParams.set("offset", String(offset));

  return fetchAppStoreJson<AppStoreListResponse>(url.toString(), signal);
}

/**
 * Every published app. The API has no search, so the store searches and
 * filters on the client and needs the whole catalogue.
 */
export async function fetchAllAppStorePlugins(
  signal?: AbortSignal,
): Promise<AppStorePlugin[]> {
  const apps: AppStorePlugin[] = [];
  for (;;) {
    const page = await fetchAppStorePage(apps.length, signal);
    apps.push(...page.items);
    if (page.items.length === 0 || apps.length >= page.count) {
      return apps;
    }
  }
}

export function fetchAppStorePlugin(
  id: string,
  signal?: AbortSignal,
): Promise<AppStorePlugin> {
  return fetchAppStoreJson<AppStorePlugin>(
    appStoreUrl(`${encodeURIComponent(id)}/`),
    signal,
  );
}

/** The manifest's `icon` may be relative to the frontend bundle's origin. */
export function resolveAppIconUrl(plugin: AppStorePlugin): string | undefined {
  if (!plugin.icon) {
    return undefined;
  }

  try {
    return new URL(plugin.icon, new URL(plugin.frontend.url).origin).toString();
  } catch {
    return undefined;
  }
}

export function buildPlugConfig(plugin: AppStorePlugin): PlugConfig {
  return {
    slug: plugin.id,
    meta: {
      url: plugin.frontend.url,
      name: plugin.frontend.name,
      plug: plugin.frontend.plug,
      config: { ...plugin.frontend.config },
    },
  };
}

export function getHealthCheckUrl(plugin: AppStorePlugin): string | undefined {
  return plugin.backend?.healthCheck
    ? `${careConfig.apiUrl}${plugin.backend.healthCheck}`
    : undefined;
}

/** Whether the app's server plugin answers its health check on this CARE. */
export async function checkAppServer(plugin: AppStorePlugin) {
  const url = getHealthCheckUrl(plugin);
  if (!url) {
    return true;
  }
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

/**
 * Whether the store now points the app somewhere else than its install does,
 * for example after the plug moved to a newer compatibility branch.
 */
export function hasAppUpdate(config: PlugConfig, plugin: AppStorePlugin) {
  const { url, name, plug } = config.meta;
  return (
    url !== plugin.frontend.url ||
    name !== plugin.frontend.name ||
    (plugin.frontend.plug !== undefined && plug !== plugin.frontend.plug)
  );
}

/** The install, re-pointed at the store's current bundle. Keeps its settings. */
export function buildUpdatedPlugConfig(
  config: PlugConfig,
  plugin: AppStorePlugin,
): PlugConfig {
  const latest = buildPlugConfig(plugin);
  return {
    slug: config.slug,
    meta: {
      ...config.meta,
      ...latest.meta,
      config: { ...latest.meta.config, ...config.meta.config },
    },
  };
}

/** The settings of a config that are still blank. */
export function getBlankConfigKeys(values: Record<string, string>) {
  return Object.keys(values).filter((key) => !values[key]?.trim());
}

export function getHostname(url?: string) {
  if (!url) {
    return undefined;
  }
  try {
    return new URL(url, window.location.href).hostname;
  } catch {
    return url;
  }
}

// A tag or category the store can give an app to feature it.
const FEATURED = "featured";

const getCategoriesAndTags = (plugin: AppStorePlugin) =>
  Array.from(
    new Set([
      ...(plugin.categories ?? []).map((category) => category.toLowerCase()),
      ...plugin.tags.map((tag) => tag.slug.toLowerCase()),
    ]),
  );

/** The publisher's categories and the store's tags, as one lowercase list. */
export function getAppCategories(plugin: AppStorePlugin) {
  return getCategoriesAndTags(plugin).filter((slug) => slug !== FEATURED);
}

/** Whether the store featured the app, with a `featured` tag or category. */
export function isFeaturedByStore(plugin: AppStorePlugin) {
  return getCategoriesAndTags(plugin).includes(FEATURED);
}

/** A category's label: the store's tag name if it has one, else humanized. */
export function getCategoryLabel(category: string, tags: AppStoreTag[] = []) {
  return (
    tags.find((tag) => tag.slug.toLowerCase() === category)?.name ??
    humanize(category)
  );
}

const ACRONYMS = new Set([
  "abdm",
  "ai",
  "api",
  "asr",
  "care",
  "ehr",
  "emr",
  "fhir",
  "hcx",
  "id",
  "ip",
  "ocr",
  "otp",
  "pdf",
  "qr",
  "sms",
  "ui",
  "url",
]);

/**
 * A label for a machine name: `clinical-support` → "Clinical support",
 * `MEDISPEAK_API_URL` → "Medispeak API URL", `PatientInfoCard` → "Patient
 * info card", `ai` → "AI".
 */
export function humanize(value: string) {
  return value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (ACRONYMS.has(lower)) {
        return lower.toUpperCase();
      }
      return index === 0 ? lower[0].toUpperCase() + lower.slice(1) : lower;
    })
    .join(" ");
}

export interface ReadmeImage {
  src: string;
  alt: string;
}

// Badges and vector logos are not screenshots.
const NOT_A_SCREENSHOT = /shields\.io|\/badge|\.svg(\?|#|$)/i;

/** The absolute screenshot URLs of a README, in order. */
export function extractReadmeImages(readme?: string): ReadmeImage[] {
  if (!readme) {
    return [];
  }
  const images = new Map<string, ReadmeImage>();
  const pattern =
    /!\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)|<img\s[^>]*?src=["']([^"']+)["'][^>]*?>/gi;
  for (const match of readme.matchAll(pattern)) {
    const src = match[2] ?? match[3];
    const alt = match[1] ?? match[0].match(/alt=["']([^"']*)["']/i)?.[1] ?? "";
    if (
      /^https?:\/\//i.test(src) &&
      !NOT_A_SCREENSHOT.test(src) &&
      !images.has(src)
    ) {
      images.set(src, { src, alt });
    }
  }
  return Array.from(images.values());
}
