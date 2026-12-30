import { useQuery } from "@tanstack/react-query";
import {
  type AnyRoute,
  createRoute,
  useParams,
  useRouter,
} from "@tanstack/react-router";
import { useLayoutEffect, useMemo } from "react";

import { getOrganizationTabRoutes, useCareApps } from "@/hooks/useCareApps";

import { PluginErrorBoundary } from "@/components/Common/PluginErrorBoundary";

import { foldLayoutFlags } from "@/lib/router/layoutFlags";
import type { RouteStaticData } from "@/lib/router/staticData";

/**
 * Parents for plugin routes: the signed-in layout (`src/routes/_app.tsx`)
 * for manifest `routes`, the public layout (`src/routes/_public.tsx`) for
 * `publicRoutes`.
 */
const PLUGIN_PARENT_ROUTE_IDS = { app: "/_app", public: "/_public" } as const;

type PluginRouteArea = keyof typeof PLUGIN_PARENT_ROUTE_IDS;

type PluginRouteRender = (params: Record<string, string>) => React.ReactNode;

export interface PluginRouteDefinition {
  plugin: string;
  area: PluginRouteArea;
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
 * The deepest core layout route (a route with children) below `parent` whose
 * path is a prefix of the plugin path. For example, the settings layout for
 * `/facility/$facilityId/settings/encounter`. A route param matches any
 * segment.
 */
function findLayoutRoute(
  routes: readonly AnyRoute[],
  parent: AnyRoute,
  fullPath: string,
): AnyRoute | undefined {
  const segments = pathSegments(fullPath);
  let layout: AnyRoute | undefined;
  let depth = -1;
  for (const route of routes) {
    if (!hasChildren(route) || !route.id.startsWith(`${parent.id}/`)) continue;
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
/** Every enabled plugin's manifest has loaded and its routes are attached. */
let pluginRoutesReady = false;

/**
 * True while an unknown path (the `_app/$` splat) can still become a plugin
 * page. The `_app` guard then holds a signed-out user on the loading screen,
 * instead of sending them to the sign-in, so a plugin's public page opens
 * when its manifest loads.
 */
export function isAwaitingPluginRoute(matches: readonly { routeId: string }[]) {
  return !pluginRoutesReady && matches.at(-1)?.routeId === "/_app/$";
}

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
  const parents = {} as Record<PluginRouteArea, AnyRoute>;
  for (const [area, id] of Object.entries(PLUGIN_PARENT_ROUTE_IDS)) {
    const parent = router.routesById[id] as AnyRoute | undefined;
    if (!parent) {
      console.error(`Plugin route parent "${id}" not found`);
      return;
    }
    if (!baseChildren.has(parent)) {
      baseChildren.set(parent, [...((parent.children as AnyRoute[]) ?? [])]);
    }
    parents[area as PluginRouteArea] = parent;
  }

  const previous = new Set(
    Object.values(parents).flatMap((parent) => [
      ...(attachedPluginRoutes.get(parent) ?? []),
    ]),
  );
  const corePaths = new Set(
    Object.keys(router.routesByPath).filter((fullPath) => {
      const route = router.routesByPath[fullPath] as AnyRoute;
      return !previous.has(route);
    }),
  );
  const coreRoutes = (Object.values(router.routesById) as AnyRoute[]).filter(
    (route) => !previous.has(route),
  );

  const pluginRoutes = new Map<AnyRoute, AnyRoute[]>(
    Object.values(parents).map((parent) => [parent, []]),
  );
  const seen = new Set<string>();
  for (const { plugin, area, path, render } of definitions) {
    const parent = parents[area];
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

    const layout = findLayoutRoute(coreRoutes, parent, fullPath);
    const guards = inheritedGuards(layout, parent);
    pluginRoutes.get(parent)!.push(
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

  for (const [parent, routes] of pluginRoutes) {
    parent.addChildren([...(baseChildren.get(parent) ?? []), ...routes]);
    attachedPluginRoutes.set(parent, new Set(routes));
  }
  hasAttached = true;
  router.setRoutes(router.buildRouteTree());
  void router.invalidate();
}

/**
 * Mount once inside the router. Each time the set of loaded plugin manifests
 * changes, their `routes`, `organizationTabs` and `publicRoutes` pages are
 * attached to the TanStack tree. Until then, the `_app/$` splat shows a
 * spinner for an unknown staff path, and the loading screen for a signed-out
 * user.
 */
export function PluginRouteAttacher() {
  const careApps = useCareApps();
  const router = useRouter();
  // Observes the list query of `PluginEngine`; it does not fetch.
  const { isPending } = useQuery({
    queryKey: ["enabled-plugins"],
    enabled: false,
  });
  const ready = !isPending && careApps.every((app) => !app.isLoading);

  const definitions = useMemo(
    () =>
      careApps.flatMap((app) => {
        if (app.isLoading) return [];
        const define = (area: PluginRouteArea, routes: object) =>
          Object.entries(routes).map(([path, render]) => ({
            plugin: app.slug,
            area,
            path,
            render: render as PluginRouteRender,
          }));
        return [
          ...define("app", { ...app.routes, ...getOrganizationTabRoutes(app) }),
          ...define("public", { ...app.publicRoutes }),
        ];
      }),
    [careApps],
  );

  useLayoutEffect(() => {
    if (definitions.length === 0 && !hasAttached) return;
    attachPluginRoutes(router, definitions);
  }, [router, definitions]);

  // Runs after the attach above, so the guards see the plugin routes.
  useLayoutEffect(() => {
    if (pluginRoutesReady === ready) return;
    pluginRoutesReady = ready;
    void router.invalidate();
  }, [router, ready]);

  return null;
}
