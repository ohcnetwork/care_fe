/// <reference lib="webworker" />
// This service worker can be customized!
// See https://developers.google.com/web/tools/workbox/modules
// for the list of available Workbox modules, or add any other
// code you'd like.
// You can also remove this file if you'd prefer not to use a
// service worker, and the Workbox build step will be skipped.
import { clientsClaim } from "workbox-core";
import { precacheAndRoute } from "workbox-precaching";

declare const self: ServiceWorkerGlobalScope;

precacheAndRoute(self.__WB_MANIFEST);

clientsClaim();

// This allows the web app to trigger skipWaiting via
// registration.waiting.postMessage({type: 'SKIP_WAITING'})
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// Any other custom service worker logic can go here.
self.addEventListener("push", (event) => {
  if (!event.data) return;

  const fallbackTitle = import.meta.env.REACT_APP_TITLE || "CARE";
  const fallbackData = { title: fallbackTitle, body: event.data.text() };
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(event.data.text());
    // Reject non-object JSON (null, arrays, primitives) before any property access below.
    data =
      parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : fallbackData;
  } catch {
    // Malformed payload: still surface something rather than dropping the push silently.
    data = fallbackData;
  }

  const title = (data.title as string) || fallbackTitle;
  const body = (data.body as string) || (data.message as string) || "";
  const showNotification = () =>
    self.registration.showNotification(title, {
      body,
      icon: "/images/icons/pwa-192x192.png",
      badge: "/images/icons/pwa-192x192.png",
      tag: (data.external_id as string) || undefined,
      data,
    });

  if (!["PUSH_MESSAGE", "MESSAGE"].includes(data.type as string)) {
    event.waitUntil(showNotification());
    return;
  }

  // In-app messages go to the open windows. With no window open, show a
  // notification instead, so the push is not lost.
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        if (clients.length === 0) return showNotification();
        clients.forEach((client) => client.postMessage(data));
      }),
  );
});

/**
 * The page a clicked notification opens. A same-origin `url` in the payload
 * wins. Otherwise the notifications plugin's `/notifications/<external_id>`
 * route loads the notification and redirects to its page.
 */
function notificationClickUrl(data: Record<string, unknown>) {
  if (typeof data.url === "string") {
    try {
      const url = new URL(data.url, self.location.origin);
      if (url.origin === self.location.origin) {
        return url.pathname + url.search + url.hash;
      }
    } catch {
      // Ignore an invalid url and fall through.
    }
  }
  if (typeof data.external_id === "string" && data.external_id) {
    return `/notifications/${encodeURIComponent(data.external_id)}`;
  }
  return "/";
}

// Open the target in a new tab, so an open page (for example an unsaved form)
// keeps its state.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const data = (e.notification.data as Record<string, unknown>) || {};
  e.waitUntil(
    self.clients
      .openWindow(notificationClickUrl(data))
      .then((windowClient) => {
        // openWindow resolves to null, when the browser does not open the window.
        if (!windowClient) console.warn("The notification window did not open");
      })
      .catch((err) => console.warn("Failed to open notification", err)),
  );
});
