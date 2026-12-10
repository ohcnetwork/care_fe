import { Link } from "@tanstack/react-router";
import {
  ArrowUpCircle,
  Download,
  ExternalLink,
  MoreHorizontal,
  Settings2,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { AppIcon } from "@/pages/Apps/components/AppIcon";
import {
  AppInstalledBadge,
  AppSourceBadge,
} from "@/pages/Apps/components/AppStatusBadge";
import { PublisherName } from "@/pages/Apps/components/PublisherName";
import {
  getInstalledAppName,
  InstalledApp,
  useSaveApp,
} from "@/pages/Apps/useAppStore";
import { AppStorePlugin } from "@/types/appStore/appStore";
import {
  buildUpdatedPlugConfig,
  getAppCategories,
  getCategoryLabel,
  resolveAppIconUrl,
} from "@/Utils/appStore";

interface AppCardProps {
  /** The App Store listing; unset for a built-in or custom app. */
  app?: AppStorePlugin;
  installedApp?: InstalledApp;
  onManage: (app: InstalledApp) => void;
  onUninstall: (app: InstalledApp) => void;
}

/**
 * An app in the grid. The card opens the app page, where apps are installed;
 * its menu has the quick actions.
 */
export function AppCard({
  app,
  installedApp,
  onManage,
  onUninstall,
}: AppCardProps) {
  const { t } = useTranslation();
  const appId = app?.id ?? installedApp?.slug ?? "";
  const name =
    app?.name ?? (installedApp ? getInstalledAppName(installedApp) : appId);
  const description =
    app?.description ??
    (installedApp?.config.source === "build"
      ? t("app_store_built_in_description")
      : t("app_store_custom_description"));
  const categories = app ? getAppCategories(app).slice(0, 3) : [];

  return (
    <article className="group relative flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-xs transition hover:-translate-y-0.5 hover:border-stronger-border/60 hover:shadow-md has-[a[data-card-link]:focus-visible]:ring-2 has-[a[data-card-link]:focus-visible]:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <div className="flex items-start gap-3">
        <AppIcon src={app && resolveAppIconUrl(app)} />
        <div className="min-w-0 flex-1 pt-0.5">
          <h3 className="line-clamp-2 text-base leading-snug font-semibold">
            <Link
              data-card-link
              to="/admin/apps/$appId"
              params={{ appId }}
              className="outline-none after:absolute after:inset-0 after:rounded-xl"
            >
              {name}
            </Link>
          </h3>
          {app && <PublisherName organisation={app.organisation} />}
        </div>
        <div className="relative z-10 -mt-1 -mr-1 shrink-0">
          <AppCardMenu
            app={app}
            installedApp={installedApp}
            name={name}
            onManage={onManage}
            onUninstall={onUninstall}
          />
        </div>
      </div>
      <p className="line-clamp-2 text-sm text-muted-foreground">
        {description}
      </p>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
        <ul className="flex flex-wrap gap-1.5">
          {categories.map((category) => (
            <li
              key={category}
              className="rounded-md bg-muted-background px-2 py-0.5 text-xs font-medium text-accent-foreground"
            >
              {getCategoryLabel(category, app?.tags)}
            </li>
          ))}
          {!app && installedApp && (
            <li>
              <AppSourceBadge app={installedApp} />
            </li>
          )}
        </ul>
        {installedApp && <AppInstalledBadge app={installedApp} />}
      </div>
    </article>
  );
}

function AppCardMenu({
  app,
  installedApp,
  name,
  onManage,
  onUninstall,
}: AppCardProps & { name: string }) {
  const { t } = useTranslation();
  const { mutate: save, isPending: isUpdating } = useSaveApp();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground"
          aria-label={t("app_store_more_actions", { name })}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {app && !installedApp && (
          <DropdownMenuItem asChild>
            <Link
              to="/admin/apps/$appId"
              params={{ appId: app.id }}
              search={{ install: true }}
            >
              <Download />
              {t("install")}
            </Link>
          </DropdownMenuItem>
        )}
        {app && installedApp?.hasUpdate && (
          <DropdownMenuItem
            disabled={isUpdating}
            onClick={() =>
              save(buildUpdatedPlugConfig(installedApp.config, app), {
                onSuccess: () =>
                  toast.success(t("app_store_updated_toast", { name })),
              })
            }
          >
            <ArrowUpCircle />
            {t("app_store_update")}
          </DropdownMenuItem>
        )}
        {installedApp && (
          <DropdownMenuItem onClick={() => onManage(installedApp)}>
            <Settings2 />
            {t("manage")}
          </DropdownMenuItem>
        )}
        {app?.repository && (
          <DropdownMenuItem asChild>
            <a href={app.repository} target="_blank" rel="noopener noreferrer">
              <ExternalLink />
              {t("app_store_source_code")}
            </a>
          </DropdownMenuItem>
        )}
        {installedApp && !installedApp.config.isReadOnly && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onUninstall(installedApp)}
            >
              <Trash2 />
              {t("app_store_uninstall")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
