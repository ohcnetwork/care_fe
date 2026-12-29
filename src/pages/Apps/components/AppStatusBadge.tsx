import { ArrowUpCircle, Check } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";

import { AppRuntimeStatus, InstalledApp } from "@/pages/Apps/useAppStore";

/** Whether an installed app is running, starting or failed to load. */
export function AppStatusBadge({ status }: { status: AppRuntimeStatus }) {
  const { t } = useTranslation();

  switch (status) {
    case "active":
      return (
        <Badge variant="success">
          <span aria-hidden className="size-1.5 rounded-full bg-current" />
          {t("app_store_status_active")}
        </Badge>
      );
    case "starting":
      return (
        <Badge variant="secondary">
          <Spinner className="size-3" />
          {t("app_store_status_starting")}
        </Badge>
      );
    case "failed":
      return (
        <Badge variant="destructive">{t("app_store_status_failed")}</Badge>
      );
  }
}

/** Marks an installed app that didn't come from the App Store. */
export function AppSourceBadge({ app }: { app: InstalledApp }) {
  const { t } = useTranslation();

  if (app.config.source === "build") {
    return <Badge variant="neutral">{t("app_store_source_built_in")}</Badge>;
  }
  if (!app.storeApp) {
    return <Badge variant="info">{t("app_store_source_custom")}</Badge>;
  }
  return null;
}

/** On a card: an installed app's update, or else its status. */
export function AppInstalledBadge({ app }: { app: InstalledApp }) {
  const { t } = useTranslation();

  if (app.hasUpdate) {
    return (
      <Badge variant="info">
        <ArrowUpCircle />
        {t("app_store_update_available")}
      </Badge>
    );
  }
  if (app.status === "active") {
    return (
      <Badge variant="secondary">
        <Check />
        {t("app_store_installed")}
      </Badge>
    );
  }
  return <AppStatusBadge status={app.status} />;
}
