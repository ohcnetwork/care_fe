import { createFileRoute } from "@tanstack/react-router";

import { type AreaContext, requireStaff } from "@/lib/router/auth";
import { isAwaitingPluginRoute } from "@/lib/router/pluginRoutes";

/**
 * Staff area. Signed-out users and patients go to the staff sign-in. The
 * root route renders the staff shell around these pages.
 */
export const Route = createFileRoute("/_app")({
  beforeLoad: (options): AreaContext =>
    options.context.auth.status !== "user" &&
    isAwaitingPluginRoute(options.matches)
      ? {}
      : requireStaff(options),
});
