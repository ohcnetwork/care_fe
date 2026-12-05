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

  // Build-time value on purpose: a service worker cannot read the runtime env on `window`.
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

  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const title = str(data.title) || fallbackTitle;
  const body = str(data.body) || str(data.message) || "";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/images/icons/pwa-192x192.png",
      badge: "/images/icons/pwa-192x192.png",
      tag: str(data.external_id) || undefined,
      data,
    }),
  );
});

// The notifications plugin owns `/notifications/<external_id>` and resolves the page from it.
function notificationClickUrl(data: Record<string, unknown>) {
  return typeof data.external_id === "string" && data.external_id
    ? `/notifications/${encodeURIComponent(data.external_id)}`
    : "/";
}

// With an open window, hand the click to the page (the notifications plugin
// listens), so it navigates with the router. Otherwise open a new tab.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const data = (e.notification.data as Record<string, unknown>) || {};

  e.waitUntil(
    self.clients
      .matchAll({ type: "window" })
      .then(async (clients) => {
        const target = clients.find((c) => c.focused) ?? clients[0];
        if (target) {
          await target.focus();
          target.postMessage({ type: "NOTIFICATION_CLICK", data });
          return;
        }
        const windowClient = await self.clients.openWindow(
          notificationClickUrl(data),
        );
        // openWindow resolves to null, when the browser does not open the window.
        if (!windowClient) console.warn("The notification window did not open");
      })
      .catch((err) => console.warn("Failed to open notification", err)),
  );
});
