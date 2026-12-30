import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { useCareApps } from "@/hooks/useCareApps";
import { PluginManifestWithMeta } from "@/pluginTypes";
import { AppStorePlugin } from "@/types/appStore/appStore";
import { PlugConfig } from "@/types/plugConfig";
import plugConfigApi from "@/types/plugConfig/plugConfigApi";
import {
  AppStoreError,
  buildUpdatedPlugConfig,
  fetchAllAppStorePlugins,
  fetchAppStorePlugin,
  hasAppUpdate,
  humanize,
} from "@/Utils/appStore";
import { mergePlugConfigs, ResolvedPlugConfig } from "@/Utils/plugConfig";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import careConfig from "@careConfig";

export const isAppStoreEnabled = Boolean(careConfig.appStore.apiUrl);

const STORE_STALE_TIME = 5 * 60 * 1000;
const storeAppsQueryKey = ["app-store", "apps", careConfig.appStore.apiUrl];
const NO_APPS: AppStorePlugin[] = [];

/** The whole App Store catalogue. */
export function useStoreApps() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: storeAppsQueryKey,
    queryFn: ({ signal }) => fetchAllAppStorePlugins(signal),
    enabled: isAppStoreEnabled,
    staleTime: STORE_STALE_TIME,
  });
  return { apps: data ?? NO_APPS, isLoading, isError, refetch };
}

/**
 * One App Store listing with its README. Until the README arrives, the
 * listing from the catalogue stands in, so the page header renders at once.
 * With `enabled` false, only that listing is returned, and nothing is fetched.
 */
export function useStoreApp(appId: string, { enabled = true } = {}) {
  const queryClient = useQueryClient();
  const listing = queryClient
    .getQueryData<AppStorePlugin[]>(storeAppsQueryKey)
    ?.find((app) => app.id === appId);
  return useQuery({
    queryKey: ["app-store", "app", careConfig.appStore.apiUrl, appId],
    // Silent: callers show the failure themselves, and a custom or built-in
    // app has no listing in the store to find.
    queryFn: ({ signal }) =>
      fetchAppStorePlugin(appId, signal).catch((error: Error) => {
        throw Object.assign(error, { silent: true });
      }),
    enabled: isAppStoreEnabled && enabled,
    staleTime: STORE_STALE_TIME,
    placeholderData: listing,
    retry: (failureCount, error) =>
      !(error instanceof AppStoreError && error.status === 404) &&
      failureCount < 2,
  });
}

/** Whether the plugin engine has loaded an installed app. */
export type AppRuntimeStatus = "starting" | "active" | "failed";

export interface InstalledApp {
  slug: string;
  config: ResolvedPlugConfig;
  /** The App Store listing of the same id, if there is one. */
  storeApp?: AppStorePlugin;
  status: AppRuntimeStatus;
  /** The loaded manifest, once the app is active. */
  manifest?: PluginManifestWithMeta;
  /** The store points the app at a different bundle than its install. */
  hasUpdate: boolean;
}

/** Installed apps, joined with their store listing and runtime status. */
export function useInstalledApps() {
  const { data, isLoading } = useQuery({
    queryKey: ["list-configs"],
    queryFn: query(plugConfigApi.list),
  });
  const { apps: storeApps, isLoading: isStoreLoading } = useStoreApps();
  const careApps = useCareApps();

  const installed = useMemo(() => {
    const storeAppsById = new Map(storeApps.map((app) => [app.id, app]));
    return mergePlugConfigs(data?.configs ?? []).map<InstalledApp>((config) => {
      const storeApp = storeAppsById.get(config.slug);
      const runtime = careApps.find((app) => app.slug === config.slug);
      // A manifest that failed to load leaves only the config's fields.
      const manifest =
        runtime && !runtime.isLoading && runtime.plugin ? runtime : undefined;
      return {
        slug: config.slug,
        config,
        storeApp,
        status:
          !runtime || runtime.isLoading
            ? "starting"
            : manifest
              ? "active"
              : "failed",
        manifest,
        hasUpdate:
          !config.isReadOnly && !!storeApp && hasAppUpdate(config, storeApp),
      };
    });
  }, [data, storeApps, careApps]);

  // Wait for the store too, so an app doesn't flash as custom before its
  // listing arrives. A failed store request doesn't hold the list back.
  return { installed, isLoading: isLoading || isStoreLoading };
}

/** Refetch the installed configs, and let the plugin engine load the change. */
function useRefreshInstalledApps() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["list-configs"] }),
      queryClient.invalidateQueries({ queryKey: ["enabled-plugins"] }),
    ]);
}

export function useInstallApp() {
  const refresh = useRefreshInstalledApps();
  return useMutation({
    mutationFn: (config: PlugConfig) => mutate(plugConfigApi.create)(config),
    onSuccess: refresh,
  });
}

export function useSaveApp() {
  const refresh = useRefreshInstalledApps();
  return useMutation({
    mutationFn: (config: PlugConfig) =>
      mutate(plugConfigApi.update, { pathParams: { slug: config.slug } })(
        config,
      ),
    onSuccess: refresh,
  });
}

/**
 * Re-points each app at its store's current bundle, keeping its settings, and
 * refreshes the installed apps once. Resolves with how many saves failed.
 */
export function useUpdateApps() {
  const refresh = useRefreshInstalledApps();
  return useMutation({
    mutationFn: async (apps: InstalledApp[]) => {
      const results = await Promise.allSettled(
        apps.flatMap(({ config, storeApp }) =>
          storeApp
            ? mutate(plugConfigApi.update, {
                pathParams: { slug: config.slug },
                silent: true,
              })(buildUpdatedPlugConfig(config, storeApp))
            : [],
        ),
      );
      return {
        updated: results.filter(({ status }) => status === "fulfilled").length,
        failed: results.filter(({ status }) => status === "rejected").length,
      };
    },
    onSettled: refresh,
  });
}

export function useUninstallApp() {
  const refresh = useRefreshInstalledApps();
  return useMutation({
    mutationFn: (slug: string) =>
      mutate(plugConfigApi.delete, { pathParams: { slug } })(undefined),
    onSuccess: refresh,
  });
}

/** A name for an installed app: its store name, or one made from its slug. */
export function getInstalledAppName(app: InstalledApp) {
  return app.storeApp?.name ?? humanize(app.slug.replace(/[-_]fe$/i, ""));
}
