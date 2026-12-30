import {
  type AnyRoute,
  createRoute,
  useParams,
  useRouter,
} from "@tanstack/react-router";
import { useLayoutEffect, useMemo, useRef } from "react";

import { getOrganizationTabRoutes, useCareApps } from "@/hooks/useCareApps";

import { PluginErrorBoundary } from "@/components/Common/PluginErrorBoundary";

import { foldLayoutFlags } from "@/lib/router/layoutFlags";
import type { RouteStaticData } from "@/lib/router/staticData";

/** Parent for plugin routes: the signed-in layout (`src/routes/_app.tsx`). */
const PLUGIN_PARENT_ROUTE_ID = "/_app";

type PluginRouteRender = (params: Record<string, string>) => React.ReactNode;

export interface PluginRouteDefinition {
  plugin: string;
  path: string;
  render: PluginRouteRender;
}

/** Converts a manifest path pattern (`/a/:id`, `/a*`) to a TanStack path. */
export function toRouterPath(pattern: string): string {
  let path = pattern.replace(/:([a-zA-Z_]+)/g, "$$$1");
  if (path.endsWith("*")) {
    path = path.replace(/\*$/, "").replace(/\/$/, "") + "/$";
  }
  return path;
}

function routeFullPath(path: string) {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function pathSegments(fullPath: string) {
  return fullPath.split("/").filter(Boolean);
}

function hasChildren(route: AnyRoute) {
  const children = route.children as AnyRoute[] | Record<string, AnyRoute>;
  return !!children && Object.keys(children).length > 0;
}

/**
 * The deepest core layout route (a route with children) whose path is a
 * prefix of the plugin path. For example, the settings layout for
 * `/facility/$facilityId/settings/encounter`. A route param matches any
 * segment.
 */
function findLayoutRoute(
  routes: readonly AnyRoute[],
  fullPath: string,
): AnyRoute | undefined {
  const segments = pathSegments(fullPath);
  let layout: AnyRoute | undefined;
  let depth = -1;
  for (const route of routes) {
    if (!hasChildren(route)) continue;
    const prefix = pathSegments(route.fullPath);
    if (prefix.length >= segments.length || prefix.length <= depth) continue;
    const matches = prefix.every((segment, index) =>
      segment.startsWith("$") ? segment !== "$" : segment === segments[index],
    );
    if (matches) {
      layout = route;
      depth = prefix.length;
    }
  }
  return layout;
}

/** Layout flags of the layout branch (for example, the settings workspace). */
function inheritedLayout(layout: AnyRoute | undefined): RouteStaticData {
  const branch: RouteStaticData[] = [];
  for (let route = layout; route; route = route.parentRoute) {
    branch.unshift(route.options?.staticData ?? {});
  }
  const { sidebar, workspace, navigation } = foldLayoutFlags(branch);
  return { sidebar, workspace, navigation };
}

type Guard = (options: unknown) => unknown;

/**
 * `beforeLoad` guards of the layout branch below `parent`, outermost first
 * (for example, the superuser guard of `/admin`). The router already runs
 * the guards of `parent` and its ancestors.
 */
function inheritedGuards(layout: AnyRoute | undefined, parent: AnyRoute) {
  const guards: Guard[] = [];
  for (let route = layout; route; route = route.parentRoute) {
    if (route === parent) return guards;
    const guard = route.options?.beforeLoad as Guard | undefined;
    if (guard) guards.unshift(guard);
  }
  return [];
}

/** Children the parent had before any plugin route was attached. */
const baseChildren = new WeakMap<AnyRoute, AnyRoute[]>();
const attachedPluginRoutes = new WeakMap<AnyRoute, Set<AnyRoute>>();
let hasAttached = false;

function PluginRouteComponent({
  plugin,
  render,
}: Pick<PluginRouteDefinition, "plugin" | "render">) {
  const params = useParams({ strict: false }) as Record<string, string>;
  return (
    <PluginErrorBoundary pluginName={plugin}>
      {render(params)}
    </PluginErrorBoundary>
  );
}

/**
 * Attaches plugin routes to the live route tree, then re-processes the tree
 * so the current location is matched again. Core routes keep precedence: a
 * plugin path that already exists in the tree is skipped.
 *
 * `router.update({ routeTree })` only rebuilds when the tree object changes,
 * and `addChildren` returns the same root, so this calls
 * `buildRouteTree` + `setRoutes` directly (both public on the router).
 */
export function attachPluginRoutes(
  router: ReturnType<typeof useRouter>,
  definitions: PluginRouteDefinition[],
) {
  const parent = router.routesById[PLUGIN_PARENT_ROUTE_ID] as
    AnyRoute | undefined;
  if (!parent) {
    console.error(`Plugin route parent "${PLUGIN_PARENT_ROUTE_ID}" not found`);
    return;
  }

  if (!baseChildren.has(parent)) {
    baseChildren.set(parent, [...((parent.children as AnyRoute[]) ?? [])]);
  }
  const previous = attachedPluginRoutes.get(parent) ?? new Set();
  const corePaths = new Set(
    Object.keys(router.routesByPath).filter((fullPath) => {
      const route = router.routesByPath[fullPath] as AnyRoute;
      return !previous.has(route);
    }),
  );
  const coreRoutes = (Object.values(router.routesById) as AnyRoute[]).filter(
    (route) => !previous.has(route),
  );

  const pluginRoutes: AnyRoute[] = [];
  const seen = new Set<string>();
  for (const { plugin, path, render } of definitions) {
    const routerPath = toRouterPath(path);
    const fullPath = routeFullPath(routerPath);
    if (corePaths.has(fullPath)) {
      console.warn(
        `Plugin "${plugin}" route "${path}" is shadowed by a core route`,
      );
      continue;
    }
    if (seen.has(fullPath)) continue;
    seen.add(fullPath);

    const layout = findLayoutRoute(coreRoutes, fullPath);
    const guards = inheritedGuards(layout, parent);
    pluginRoutes.push(
      createRoute({
        getParentRoute: () => parent,
        path: routerPath,
        staticData: inheritedLayout(layout),
        beforeLoad: guards.length
          ? async (options) => {
              for (const guard of guards) await guard(options);
            }
          : undefined,
        component: () => (
          <PluginRouteComponent plugin={plugin} render={render} />
        ),
      }),
    );
  }

  parent.addChildren([...(baseChildren.get(parent) ?? []), ...pluginRoutes]);
  attachedPluginRoutes.set(parent, new Set(pluginRoutes));
  hasAttached = true;
  router.setRoutes(router.buildRouteTree());
  void router.invalidate();
}

/**
 * Mount once inside the router. Each time the set of loaded plugin manifests
 * changes, their `routes` and `organizationTabs` pages are attached to the
 * TanStack tree. Until then, the `_app/$` splat shows a spinner for an
 * unknown path.
 */
export function PluginRouteAttacher() {
  const careApps = useCareApps();
  const router = useRouter();

  const sources = useMemo(
    () =>
      careApps
        .filter((app) => !app.isLoading)
        .filter(
          (app) =>
            app.organizationTabs?.length ||
            Object.keys(app.routes ?? {}).length,
        ),
    [careApps],
  );
  const previous = useRef<{
    router: typeof router;
    sources: typeof sources;
  } | null>(null);

  useLayoutEffect(() => {
    // A manifest can finish loading without contributing any routes. Compare
    // before creating organization renderers, which are new functions each time.
    const last = previous.current;
    if (
      last?.router === router &&
      last.sources.length === sources.length &&
      sources.every((app, i) => {
        const other = last.sources[i];
        return (
          app.slug === other.slug &&
          app.routes === other.routes &&
          app.organizationTabs === other.organizationTabs
        );
      })
    ) {
      return;
    }
    previous.current = { router, sources };
    if (sources.length === 0 && !hasAttached) return;

    const definitions = sources.flatMap((app) =>
      Object.entries({
        ...app.routes,
        ...getOrganizationTabRoutes(app),
      }).map(([path, render]) => ({
        plugin: app.slug,
        path,
        render: render as PluginRouteRender,
      })),
    );
    attachPluginRoutes(router, definitions);
  }, [router, sources]);

  return null;
}
