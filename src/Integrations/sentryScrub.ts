import type { Breadcrumb, ErrorEvent } from "@sentry/browser";

const UUID_SEGMENT_PATTERN =
  /(^|\/)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi;

const BREADCRUMB_URL_KEYS = ["url", "from", "to"] as const;

/**
 * Strip query strings/fragments and normalize UUID path segments to `<id>`
 * so Sentry events and breadcrumbs do not leak record identifiers or query params.
 */
export function scrubUrl(url: string): string {
  const [withoutQuery] = url.split(/[?#]/, 1);
  return withoutQuery.replace(UUID_SEGMENT_PATTERN, "$1<id>");
}

function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === "console") {
    return null;
  }

  if (!breadcrumb.data) {
    return breadcrumb;
  }

  let changed = false;
  const nextData = { ...breadcrumb.data };

  for (const key of BREADCRUMB_URL_KEYS) {
    const value = nextData[key];
    if (typeof value === "string") {
      const scrubbed = scrubUrl(value);
      if (scrubbed !== value) {
        nextData[key] = scrubbed;
        changed = true;
      }
    }
  }

  return changed ? { ...breadcrumb, data: nextData } : breadcrumb;
}

/**
 * Scrub potentially sensitive URLs, query parameters, headers, and cookies
 * from an outgoing Sentry error event.
 */
export function scrubSentryEvent(event: ErrorEvent): ErrorEvent {
  const nextEvent: ErrorEvent = { ...event };

  if (nextEvent.request) {
    const {
      headers: _headers,
      cookies: _cookies,
      query_string: _queryString,
      ...restRequest
    } = nextEvent.request;

    nextEvent.request = {
      ...restRequest,
      ...(typeof restRequest.url === "string"
        ? { url: scrubUrl(restRequest.url) }
        : {}),
    };
  }

  if (Array.isArray(nextEvent.breadcrumbs)) {
    nextEvent.breadcrumbs = nextEvent.breadcrumbs
      .map(scrubBreadcrumb)
      .filter((breadcrumb): breadcrumb is Breadcrumb => breadcrumb !== null);
  }

  return nextEvent;
}
