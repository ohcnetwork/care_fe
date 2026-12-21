import { createFileRoute, useParams } from "@tanstack/react-router";

import { appDetailSearch } from "@/lib/router/search/admin";
import { AppDetail } from "@/pages/Apps/AppDetail";

export const Route = createFileRoute("/_app/admin/apps/$appId")({
  validateSearch: appDetailSearch,
  component: RouteComponent,
});

function RouteComponent() {
  const { appId } = useParams({ from: "/_app/admin/apps/$appId" });
  return <AppDetail key={appId} appId={appId} />;
}
