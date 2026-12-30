import { Link } from "@tanstack/react-router";
import {
  ArrowUpCircle,
  Download,
  ExternalLink,
  MoreHorizontal,
  Settings2,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useInView } from "react-intersection-observer";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { cn } from "@/lib/utils";
import { AppBackdrop } from "@/pages/Apps/components/AppBackdrop";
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
  useStoreApp,
} from "@/pages/Apps/useAppStore";
import { AppStorePlugin } from "@/types/appStore/appStore";
import {
  buildUpdatedPlugConfig,
  extractReadmeImages,
  getAppTags,
  isNewApp,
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
 * An app in the grid, washed in the colours of its icon, with the first
 * screenshot of its README (or its icon) as artwork. The card opens the app
 * page, where apps are installed; its menu has the quick actions.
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
  const iconUrl = app && resolveAppIconUrl(app);
  const [tag] = app ? getAppTags(app) : [];
  // Fetch the README for the artwork only once the card scrolls into view,
  // not for the whole catalogue at once.
  const { ref, inView } = useInView({ triggerOnce: true });

  return (
    <article
      ref={ref}
      className="group relative isolate flex h-full min-h-80 min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg has-[a[data-card-link]:focus-visible]:ring-2 has-[a[data-card-link]:focus-visible]:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <AppBackdrop src={iconUrl} />
      {app ? (
        <StoreAppArtwork app={app} iconUrl={iconUrl} isVisible={inView} />
      ) : (
        <IconArtwork />
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {tag ? (
            <p className="w-fit rounded-full bg-card/80 px-2.5 py-1 text-[11px] font-semibold tracking-wider text-primary-700 uppercase shadow-xs backdrop-blur-sm dark:text-primary-300">
              {tag.name}
            </p>
          ) : (
            !app && installedApp && <AppSourceBadge app={installedApp} />
          )}
          {app && isNewApp(app) && (
            <p className="w-fit rounded-full bg-primary-700 px-2.5 py-1 text-[11px] font-semibold tracking-wider text-white uppercase shadow-xs dark:bg-primary-500 dark:text-primary-950">
              {t("new")}
            </p>
          )}
        </div>
        <div className="relative z-10 -mt-1 -mr-1 ml-auto shrink-0">
          <AppCardMenu
            app={app}
            installedApp={installedApp}
            name={name}
            onManage={onManage}
            onUninstall={onUninstall}
          />
        </div>
      </div>
      <div className="mt-auto space-y-3 pt-6">
        <AppIcon
          src={iconUrl}
          size="lg"
          className="transition-transform group-hover:scale-105 motion-reduce:transition-none"
        />
        <div className="space-y-1">
          <h3 className="line-clamp-2 text-xl font-semibold tracking-tight">
            <Link
              data-card-link
              to="/admin/apps/$appId"
              params={{ appId }}
              className="outline-none after:absolute after:inset-0 after:rounded-2xl"
            >
              {name}
            </Link>
          </h3>
          <p className="line-clamp-2 text-sm text-muted-foreground">
            {description}
          </p>
        </div>
        <div className="flex min-h-6 items-center justify-between gap-3">
          {app && <PublisherName organisation={app.organisation} />}
          {installedApp && (
            <div className="ml-auto shrink-0">
              <AppInstalledBadge app={installedApp} />
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

// Fades out towards the card's text, so the text stays readable over it.
const FADE =
  "[mask-image:linear-gradient(to_bottom,black_30%,transparent_88%)]";

/** The first README screenshot of a store app, or else its icon. */
function StoreAppArtwork({
  app,
  iconUrl,
  isVisible,
}: {
  app: AppStorePlugin;
  iconUrl?: string;
  /** Whether the card has been in view, so its README is worth fetching. */
  isVisible: boolean;
}) {
  // The README comes with the app's own listing, not the catalogue.
  const { data } = useStoreApp(app.id, { enabled: isVisible });
  const [screenshot] = extractReadmeImages(data?.readme);

  return screenshot ? (
    <ScreenshotArtwork key={screenshot.src} src={screenshot.src} />
  ) : (
    <IconArtwork src={iconUrl} />
  );
}

/** A screenshot in a tilted window that fades into the card. */
function ScreenshotArtwork({ src }: { src: string }) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  if (hasFailed) {
    return null;
  }
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-0 top-0 -z-5 h-3/4 overflow-hidden dark:opacity-60",
        FADE,
      )}
    >
      <div
        className={cn(
          "absolute top-10 -right-6 w-[82%] origin-top-left -rotate-3 overflow-hidden rounded-xl bg-white shadow-2xl ring-1 ring-black/10 transition duration-500 group-hover:-translate-y-1 group-hover:-rotate-2 motion-reduce:transition-none dark:ring-white/10",
          isLoaded ? "opacity-100" : "opacity-0",
        )}
      >
        <img
          src={src}
          alt=""
          loading="lazy"
          className="block w-full"
          onLoad={() => setIsLoaded(true)}
          onError={() => setHasFailed(true)}
        />
      </div>
    </div>
  );
}

/** For an app without screenshots: its icon, large and tilted. */
function IconArtwork({ src }: { src?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute -top-8 -right-8 -z-5 rotate-12 transition-transform duration-500 group-hover:rotate-6 motion-reduce:transition-none dark:opacity-50",
        FADE,
      )}
    >
      <AppIcon src={src} className="size-48 shadow-2xl" />
    </div>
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
          className="size-8 rounded-full bg-card/80 text-muted-foreground shadow-xs backdrop-blur-sm hover:bg-card"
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
