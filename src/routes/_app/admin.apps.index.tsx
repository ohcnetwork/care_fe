import { createFileRoute } from "@tanstack/react-router";

import { appStoreSearch } from "@/lib/router/search/admin";
import { AppStoreHome } from "@/pages/Apps/AppStoreHome";

export const Route = createFileRoute("/_app/admin/apps/")({
  validateSearch: appStoreSearch,
  component: AppStoreHome,
});
