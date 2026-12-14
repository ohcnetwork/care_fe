import { isNotFound, isRedirect } from "@tanstack/react-router";

import { HelpPage, Turn, helpPages } from "@/components/HelpChat/helpPrompt";
import {
  ScreenControl,
  noteLinkPages,
  noteOpenNames,
  noteOwnNames,
  pageName,
  readLinks,
  readScreen,
} from "@/components/HelpChat/screenReader";
import { getRouter } from "@/lib/router/routerRef";

type Params = Record<string, string | undefined>;

const LOOK_EVERY_MS = 300;
// A click opens a tab, a menu or a page: looks to wait before reading it.
const SETTLE_MIN_LOOKS = 3;
const SETTLE_MAX_LOOKS = 14;
// Where the menu of a hospital starts, and the menu of the whole app.
const FACILITY_HOME = "/facility/$facilityId/overview";
const APP_HOME = "/";
// In a URL to reach: a part that may be anything, such as which tab is open.
const ANY = "*";
// A param that stands for one record. Any other picks a view of the page.
const RECORD_PARAM = /^(id|slug|username)$|(Ids?|Slug)$/;
// A param that names its record (`$patientId`) means the same on every page.
const NAMED_PARAM = /[a-z]Id$/;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** An address as the chat keeps it: without a slash at its end. */
export const pathOf = (path: string) => path.replace(/\/+$/, "") || "/";

const partsOf = (path: string) => path.split("/").filter(Boolean);

// How far an address goes the same way as the one to reach.
function sharedStart(parts: string[], to: string[]) {
  let count = 0;
  while (
    count < parts.length &&
    count < to.length &&
    (to[count] === ANY || to[count] === parts[count])
  ) {
    count++;
  }
  return count;
}

// The hospital the user was in last, and theirs if they have only one: a
// page outside a hospital keeps the way back into it.
let lastFacilityId: string | undefined;
let onlyFacilityId: string | undefined;

function currentRoute() {
  const match = getRouter().state.matches.at(-1);
  const path = pathOf(match?.fullPath ?? "");
  const open: Params = match?.params ?? {};
  const facilityId = open.facilityId ?? lastFacilityId ?? onlyFacilityId;
  const params: Params = { ...open, facilityId };
  return { path, params };
}

/** Call on every page change, and with the user's hospital if they have one. */
export function noteFacility(only?: string) {
  onlyFacilityId = only || onlyFacilityId;
  const open: Params = getRouter().state.matches.at(-1)?.params ?? {};
  lastFacilityId = open.facilityId ?? lastFacilityId;
}

// Who is signed in: a page open for that user is their own.
let ownUsername = "";

/** Call with who is signed in. Their names are kept from the model. */
export function noteUser(username: string, name: string) {
  ownUsername = username;
  noteOwnNames([name, username]);
}

interface GuardedRoute {
  parentRoute?: GuardedRoute;
  options: { beforeLoad?: (options: unknown) => unknown };
}

/**
 * Where the app's own route guards let the signed-in user end up when they
 * open a route: the route itself, the route they are sent on to, or nowhere.
 */
function landingOf(path: string) {
  const router = getRouter();
  const chain: GuardedRoute[] = [];
  for (
    let route = router.routesByPath[
      path as keyof typeof router.routesByPath
    ] as GuardedRoute | undefined;
    route;
    route = route.parentRoute
  ) {
    chain.unshift(route);
  }
  if (!chain.length) return undefined;
  let context = router.options.context;
  try {
    for (const { options } of chain) {
      const added = options.beforeLoad?.({
        context,
        location: router.state.location,
        params: {},
        search: {},
        cause: "enter",
      });
      if (added instanceof Promise) added.catch(() => undefined);
      else context = { ...context, ...(added as object) };
    }
  } catch (thrown) {
    if (isNotFound(thrown)) return undefined;
    if (!isRedirect(thrown)) return path;
    const { href, to } = thrown.options;
    if (href) return routeOf(new URL(href, window.location.origin).pathname);
    return typeof to === "string" ? pathOf(to) : undefined;
  }
  return path;
}

// A route that only sends the user on to another page is not a page either.
const canOpen = (page: HelpPage) => landingOf(page.path) === page.path;

let known: { user: string; pages: HelpPage[] } | undefined;

/** The pages the signed-in user can open, in the order the model numbers them. */
export function userPages() {
  const { auth } = getRouter().options.context;
  const user = `${auth.status}|${auth.isSuperuser}`;
  if (known?.user !== user) {
    known = { user, pages: helpPages.filter(canOpen) };
  }
  return known.pages;
}

// What each record open on the page is called, by the part of the address
// that stands for it (`$patientId`: the patient), from what the app has
// loaded. The model is told whose name a button shows, never the name.
noteOpenNames(() => {
  const kinds = new Map<string, string>();
  for (const [param, id] of Object.entries(currentRoute().params)) {
    if (id && NAMED_PARAM.test(param)) {
      const kind = param.slice(0, -2).replace(/([a-z])([A-Z])/g, "$1 $2");
      kinds.set(id, kind.toLowerCase());
    }
  }
  const names: { name: string; kind: string }[] = [];
  const note = (record: unknown) => {
    if (!record || typeof record !== "object") return;
    const { id, name } = record as { id?: unknown; name?: unknown };
    const kind = typeof id === "string" ? kinds.get(id) : undefined;
    if (kind && typeof name === "string" && name.trim()) {
      names.push({ name, kind });
    }
  };
  const { queryClient } = getRouter().options.context;
  for (const query of queryClient.getQueryCache().getAll()) {
    const { data } = query.state;
    note(data);
    if (data && typeof data === "object") Object.values(data).forEach(note);
  }
  return names;
});

const linkPages = new Map<string, string>();

// The page of the user's list that a link opens, or the one the app sends
// them on to from there.
noteLinkPages((href) => {
  const pages = userPages();
  const key = `${pages.length}|${href}`;
  let page = linkPages.get(key);
  if (page === undefined) {
    const isListed = (path?: string) =>
      !!path && pages.some((listed) => listed.path === path);
    const route = routeOf(new URL(href, window.location.origin).pathname);
    const lands = isListed(route) ? route : route && landingOf(route);
    page = isListed(lands) ? (lands ?? "") : "";
    linkPages.set(key, page);
  }
  return page;
});

/** The page on screen and what can be clicked on it, as the model is told. */
export function currentTurn(controls: ScreenControl[] = readScreen()): Turn {
  const { path, params } = currentRoute();
  const pages = userPages();
  const index = pages.findIndex((page) => page.path === path);
  return {
    numberOf: (page) => pages.findIndex((listed) => listed.path === page) + 1,
    pageNumber: index + 1,
    address: pages[index]?.address ?? "",
    isOwn: !!ownUsername && params.username === ownUsername,
    pageName: pageName(),
    controls,
  };
}

/**
 * The screen once it has stopped changing after a click or a page change.
 * `isLoading` says whether the app is still fetching what the page shows.
 */
export async function settledScreen(
  signal: AbortSignal,
  isLoading: () => boolean,
) {
  let controls: ScreenControl[] = [];
  let last = "";
  for (let look = 1; look <= SETTLE_MAX_LOOKS && !signal.aborted; look++) {
    await sleep(LOOK_EVERY_MS);
    // The previous page stays on screen while the next one loads.
    if (getRouter().state.status !== "idle" || isLoading()) continue;
    controls = readScreen();
    const now = `${window.location.pathname}\n${controls.map((control) => control.key).join("\n")}`;
    if (now === last && look >= SETTLE_MIN_LOOKS) break;
    last = now;
  }
  return controls;
}

/**
 * Where a page is for the records the user has open: its URL, or the records
 * it still needs. A param that names its record (`$patientId`) means the same
 * on every page; any other (`$id`, `$tab`) only where the two pages share the
 * address up to it. A view of the page that is not known (`$tab`) is left
 * open in the URL: any of them is the page.
 */
export function placeOf(pagePath: string) {
  const { path, params } = currentRoute();
  const here = path.split("/");
  const href: string[] = [];
  const missing: string[] = [];
  let isSameBranch = true;
  for (const [index, part] of pagePath.split("/").entries()) {
    isSameBranch &&= part === here[index];
    const optional = part.match(/^\{-\$(\w+)\}$/)?.[1];
    const name = optional ?? (part.startsWith("$") ? part.slice(1) : "");
    if (!name) {
      href.push(part);
      continue;
    }
    const value =
      isSameBranch || NAMED_PARAM.test(name) ? params[name] : undefined;
    if (value) href.push(encodeURIComponent(value));
    else if (optional) continue;
    else if (RECORD_PARAM.test(name)) missing.push(part);
    else href.push(ANY);
  }
  return { href: missing.length ? undefined : href.join("/") || "/", missing };
}

/** The address of the page the user is on. */
export const currentPath = () => pathOf(window.location.pathname);

/** The route of the page a path opens, or nothing when it opens none. */
export function routeOf(pathname: string) {
  const [, , route] = getRouter().getMatchedRoutes(pathname);
  return route ? pathOf(route.fullPath) : "";
}

/**
 * The parts of a route that each stand for one record, and where they are in
 * it. `isNamed` says the part names its record.
 */
export function recordsOf(route: string) {
  return route.split("/").flatMap((part, index) => {
    const name = part.startsWith("$") ? part.slice(1) : "";
    return RECORD_PARAM.test(name)
      ? [{ part, index, isNamed: NAMED_PARAM.test(name) }]
      : [];
  });
}

/** Whether the user is on the page a URL opens. */
export function isAt(href: string, pagePath?: string) {
  const here = partsOf(window.location.pathname);
  const there = partsOf(href);
  return (
    sharedStart(here, there) === there.length &&
    // The same page with a tab of it in the address.
    (here.length === there.length || currentRoute().path === pagePath)
  );
}

/**
 * The URL that opens a page at once. With a view of the page left open, that
 * is the page without it, if the app has such a page or sends the user on
 * from there to this one.
 */
export function jumpTo(href: string, pagePath: string) {
  if (!href.includes(ANY)) return href;
  const cut = (path: string) => path.slice(0, path.lastIndexOf("/"));
  const start = cut(href);
  const lands = landingOf(cut(pagePath));
  return !start.includes(ANY) && (lands === pagePath || lands === cut(pagePath))
    ? start
    : undefined;
}

/** Whether a page is the one the user is on. */
export const isCurrentPage = (page: HelpPage) =>
  page.path === currentRoute().path;

/**
 * The link on the screen that leads towards a URL: the one that opens it, or
 * the one whose address starts most like it, if that is more than the address
 * of any page the user came through on this way (`beenAt`) does. Read from the
 * app's own links, so it shows the way a user would go, and only where their
 * account has one. `pagePath` is the route of the page the URL opens.
 */
export function linkToward(
  href: string,
  pagePath: string,
  beenAt?: Set<string>,
) {
  const to = partsOf(href);
  const pattern = partsOf(pagePath);
  let best: ScreenControl | undefined;
  // A link no nearer than a page they have been at only leads round in rings.
  let bestShared = Math.max(
    ...[window.location.pathname, ...(beenAt ?? [])].map((path) =>
      sharedStart(partsOf(path), to),
    ),
  );
  let bestBeyond = Infinity;
  for (const link of readLinks()) {
    const parts = partsOf(link.href ?? "");
    const shared = sharedStart(parts, to);
    const beyond = parts.length - shared;
    if (shared === to.length) {
      // The page itself, or a view of it. A page under it is past it.
      if (!beyond || routeOf(link.href ?? "") === pagePath) return link;
      continue;
    }
    // A page for another record, or another page where the record would be
    // (a form for a new one), is not on the way.
    if (beyond && shared < to.length && pattern[shared]?.includes("$")) {
      continue;
    }
    if (
      shared > bestShared ||
      (best && shared === bestShared && beyond < bestBeyond)
    ) {
      best = link;
      bestShared = shared;
      bestBeyond = beyond;
    }
  }
  return best;
}

/**
 * The first page of the part of the app a URL is in, where its menu starts.
 * Nothing when the user is there already. `isCloser` says the user is in
 * another part of the app now, `isFurther` that they are nearer to the URL
 * than that page is.
 */
export function homeToward(href: string) {
  const to = partsOf(href);
  const facilityHome = placeOf(FACILITY_HOME).href;
  const home =
    facilityHome && sharedStart(partsOf(facilityHome), to) > 1
      ? facilityHome
      : APP_HOME;
  if (isAt(home)) return undefined;
  const fromHome = sharedStart(partsOf(home), to);
  const fromHere = sharedStart(partsOf(window.location.pathname), to);
  return {
    href: home,
    isCloser: fromHome > fromHere,
    isFurther: fromHome < fromHere,
  };
}
