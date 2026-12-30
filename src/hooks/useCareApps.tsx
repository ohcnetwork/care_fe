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

const withSuspense = <T extends object>(
  Component: React.ComponentType<T>,
  pluginName: string,
) => {
  // eslint-disable-next-line react/display-name
  return (props: T) => {
    return (
      <PluginErrorBoundary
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
  };
};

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

  // Rebuilding these component types on every render remounts the active
  // tab, losing edits and restarting its requests. Callers key the tab by record.
  return useMemo(() => {
    return careApps.reduce<Record<string, React.FC<T>>>((acc, app) => {
      if (app.isLoading) {
        return acc;
      }

      const tabs = app[key] as
        Record<string, React.ComponentType<T>> | undefined;
      if (!tabs) {
        return acc;
      }

      const appTabs = Object.entries(tabs).reduce((acc, [key, Component]) => {
        return { ...acc, [key]: withSuspense(Component, app.plugin) };
      }, {});

      return { ...acc, ...appTabs };
    }, {});
  }, [careApps, key]);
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
