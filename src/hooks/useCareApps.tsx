import { Spinner } from "@/components/ui/spinner";
import { useAuthContext } from "@/hooks/useAuthUser";
import { PluginManifest, PluginManifestWithMeta } from "@/pluginTypes";
import type { EncounterRead } from "@/types/emr/encounter/encounter";
import type { PatientRead } from "@/types/emr/patient/patient";
import { useParams } from "@tanstack/react-router";
import { CableIcon } from "lucide-react";
import { Suspense, createContext, useContext, useMemo } from "react";

import { PluginErrorBoundary } from "@/components/Common/PluginErrorBoundary";
import OrganizationLayout from "@/pages/Organization/components/OrganizationLayout";
import { PlugConfig } from "@/types/plugConfig";
import { t } from "i18next";

export type CareAppsContextType = Array<
  PlugConfig &
    (({ isLoading: false } & PluginManifestWithMeta) | { isLoading: true })
>;

export const CareAppsContext = createContext<CareAppsContextType | null>(null);

export const useCareApps = () => {
  const ctx = useContext(CareAppsContext);
  if (!ctx) {
    throw new Error(
      "'useCareApps' must be used within 'CareAppsProvider' only",
    );
  }
  return ctx;
};

// export const useCareAppNavItems = () => {
//   const careApps = useCareApps();
//   const navItems = careApps.reduce<INavItem[]>((acc, plugin) => {
//     return [...acc, ...(plugin.navItems || [])];
//   }, []);
//   return navItems;
// };

interface PluginTab<T extends object> {
  Component: React.ComponentType<T>;
  pluginName: string;
  ownerKey: string;
}

// The host type stays stable as unrelated plugins load. Reset the boundary
// when a different plugin supplies this tab, even if it uses the same component.
export function CareAppTab<T extends object>({
  tab: { Component, pluginName, ownerKey },
  tabProps: props,
}: {
  tab: PluginTab<T>;
  tabProps: T;
}) {
  return (
    <PluginErrorBoundary
      key={ownerKey}
      pluginName={pluginName}
      resetKey={props}
      fallback={
        <div className="flex items-center justify-center gap-2 py-6">
          <CableIcon
            role="status"
            aria-label="Error"
            className="size-4 text-red-500"
          />
          <p className="text-sm text-gray-600">
            {t("error_loading_encounter_tab")}
          </p>
        </div>
      }
    >
      <Suspense
        fallback={
          <div className="flex items-center justify-center gap-2">
            <Spinner
              role="status"
              aria-label="Loading"
              className="size-4 animate-spin"
            />
            <p className="text-sm text-gray-600">{t("loading")}</p>
          </div>
        }
      >
        <Component {...props} />
      </Suspense>
    </PluginErrorBoundary>
  );
}

// Tabs may hold drafts. Never reuse their state across records, sessions,
// route scopes or changes in access, even when the plugin stays loaded.
export function useCareAppTabKey(
  patient: PatientRead | undefined,
  encounter: EncounterRead | undefined,
  context: readonly (string | boolean | undefined)[],
) {
  const { user, patientToken } = useAuthContext();
  const params = useParams({ strict: false });
  return JSON.stringify([
    params,
    user?.id,
    user?.is_superuser,
    user?.permissions,
    patientToken?.createdAt,
    patient?.id,
    patient?.permissions,
    encounter?.id,
    encounter?.facility?.id,
    encounter?.status,
    encounter?.permissions,
    ...context,
  ]);
}

export const useCareAppTabs = <T extends object>(key: keyof PluginManifest) => {
  const careApps = useCareApps();

  return useMemo(
    () =>
      Object.fromEntries(
        careApps.flatMap((app) => {
          if (app.isLoading) return [];
          const tabs = app[key] as
            Record<string, React.ComponentType<T>> | undefined;
          return Object.entries(tabs ?? {}).map(
            ([name, Component]) =>
              [
                name,
                {
                  Component,
                  pluginName: app.plugin,
                  ownerKey: JSON.stringify([app.slug, app.plugin, key, name]),
                },
              ] as const,
          );
        }),
      ),
    [careApps, key],
  );
};

/**
 * Pages for a plugin's `organizationTabs`, keyed by path pattern, for one
 * loaded plugin. Each tab renders in the organization layout.
 */
export const getOrganizationTabRoutes = (
  app: PluginManifest,
): Record<string, (params: Record<string, string>) => React.ReactNode> =>
  Object.fromEntries(
    (app.organizationTabs ?? []).flatMap((t) => [
      [
        `/organization/:id/${t.slug}`,
        ({ id }: Record<string, string>) => (
          <OrganizationLayout id={id}>
            {() => <t.component contextId={id} />}
          </OrganizationLayout>
        ),
      ],
      [
        `/organization/:navOrganizationId/children/:id/${t.slug}`,
        ({ navOrganizationId, id }: Record<string, string>) => (
          <OrganizationLayout id={id} navOrganizationId={navOrganizationId}>
            {() => (
              <t.component
                contextId={id}
                navOrganizationId={navOrganizationId}
              />
            )}
          </OrganizationLayout>
        ),
      ],
    ]),
  );
