import { HelpPage } from "@/components/HelpChat/helpPrompt";
import {
  placeOf,
  recordsOf,
  routeOf,
  userPages,
} from "@/components/HelpChat/helpScreen";
import menuMap from "@/components/HelpChat/menuMap.gen.json";
import navMap from "@/components/HelpChat/navMap.gen.json";
import { ScreenControl, readLinks } from "@/components/HelpChat/screenReader";

interface RouteLinks {
  /** The routes that links in the page itself open. */
  page: string[];
  /** The routes that only the menus around the page open. */
  menu: string[];
}

// Which route's links open which, as a build step read them from the running
// app.
const linksOf: Record<string, RouteLinks | undefined> = navMap;
// The side menu around each route, whole: many routes share one.
const menuIndex: Record<string, number | undefined> = menuMap.of;

// Pages for other records passed on the way down to a record, at most.
const MAX_STAGES = 3;

let opensFrom: Map<string, string[]> | undefined;

// For each route, the routes with a link that opens it.
function routesInto() {
  if (!opensFrom) {
    opensFrom = new Map();
    for (const [from, links] of Object.entries(linksOf)) {
      for (const route of [...(links?.page ?? []), ...(links?.menu ?? [])]) {
        opensFrom.set(route, [...(opensFrom.get(route) ?? []), from]);
      }
    }
  }
  return opensFrom;
}

// Whether a page of this route has every record open that the page is for.
function opensRecordsOf(route: string, pagePath: string) {
  const parts = route.split("/");
  const pageParts = pagePath.split("/");
  return recordsOf(pagePath).every(({ part, index, isNamed }) =>
    isNamed
      ? parts.includes(part)
      : pageParts.slice(0, index + 1).every((same, at) => parts[at] === same),
  );
}

interface Stage {
  /** Links from here to a page that has the records open. */
  left: number;
  /** The route the first of them opens. */
  next?: string;
}

/**
 * The routes for records not open now from which the app's links go on to a
 * page that has the records of `pagePath` open: where picking a record is a
 * step on the way down to it.
 */
function stagesDownTo(pagePath: string) {
  const isOpen = new Map<string, boolean>();
  const isNotOpen = (route: string) => {
    if (!isOpen.has(route)) isOpen.set(route, !!placeOf(route).href);
    return !isOpen.get(route);
  };
  const stages = new Map<string, Stage>();
  const into = routesInto();
  let reached = [...new Set([pagePath, ...into.keys()])].filter(
    (route) => isNotOpen(route) && opensRecordsOf(route, pagePath),
  );
  for (const route of reached) stages.set(route, { left: 0 });
  for (let left = 1; left < MAX_STAGES && reached.length; left++) {
    const before: string[] = [];
    for (const next of reached) {
      for (const route of into.get(next) ?? []) {
        if (stages.has(route) || !isNotOpen(route)) continue;
        stages.set(route, { left, next });
        before.push(route);
      }
    }
    reached = before;
  }
  return { stages, isNotOpen };
}

// The stage nearest to the records among those the links in a page open.
function firstStage(route: string, stages: Map<string, Stage>) {
  let first: string | undefined;
  for (const opened of linksOf[route]?.page ?? []) {
    const stage = stages.get(opened);
    if (stage && (!first || stage.left < (stages.get(first)?.left ?? 0))) {
      first = opened;
    }
  }
  return first;
}

// How many parts two routes start with alike.
function sharedStart(route: string, other: string) {
  const parts = route.split("/");
  const otherParts = other.split("/");
  const differs = parts.findIndex((part, index) => part !== otherParts[index]);
  return differs < 0 ? parts.length : differs;
}

/**
 * Whether the side menu of the page the user is on has a link that leads
 * nearer to a page than they are now, or were on this way (`beenAt`): folded
 * away, it is worth opening. Nothing for a page whose menu the build step has
 * not read.
 */
export function menuLeadsToward(pagePath: string, beenAt: Set<string>) {
  const here = routeOf(window.location.pathname);
  const menu = menuMap.menus[menuIndex[here] ?? -1];
  if (!menu) return undefined;
  const reached = Math.max(
    ...[here, ...[...beenAt].map(routeOf)].map((route) =>
      sharedStart(route, pagePath),
    ),
  );
  return menu.some(
    (route) => sharedStart(menuMap.routes[route], pagePath) > reached,
  );
}

/** A page the user can open now, and the routes from it down to a record. */
export interface WayDown {
  page: HelpPage;
  pageNumber: number;
  through: string[];
}

/**
 * The pages the user can open now from which the app's own links lead down to
 * the records a page is for, the shortest way first.
 */
export function waysDownTo(pagePath: string, limit: number): WayDown[] {
  const { stages, isNotOpen } = stagesDownTo(pagePath);
  const ways: WayDown[] = [];
  for (const [index, page] of userPages().entries()) {
    if (isNotOpen(page.path)) continue;
    const through: string[] = [];
    for (
      let route = firstStage(page.path, stages);
      route;
      route = stages.get(route)?.next
    ) {
      through.push(route);
    }
    if (through.length) ways.push({ page, pageNumber: index + 1, through });
  }
  return ways
    .sort((one, other) => one.through.length - other.through.length)
    .slice(0, limit);
}

/**
 * The links on the screen that go down towards the records a page is for:
 * each opens one of the records, or a record from which the app's links go on
 * to them.
 */
export function linksDownTo(pagePath: string): ScreenControl[] {
  const { stages } = stagesDownTo(pagePath);
  // In the page itself: the menus around it are for where the user is.
  return readLinks().filter(
    (link) => !link.region && stages.has(routeOf(link.href ?? "")),
  );
}

/**
 * Whether a page lists records, and none from which the app's links go on to
 * the records another page is for: it is not where those are opened.
 */
export function listsOtherRecords(route: string, pagePath: string) {
  const { stages, isNotOpen } = stagesDownTo(pagePath);
  const listed = (linksOf[route]?.page ?? []).filter(isNotOpen);
  return !!listed.length && !listed.some((opened) => stages.has(opened));
}
