import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUpCircle,
  BadgeCheck,
  Download,
  ExternalLink,
  PackageX,
  Settings2,
  WifiOff,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Markdown } from "@/components/ui/markdown";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { CareUIPageTitle } from "@/components/ui/typography";

import BackButton from "@/components/Common/BackButton";
import { ButtonLink } from "@/components/Common/ButtonLink";
import Page from "@/components/Common/Page";

import { navigate } from "@/lib/router/navigate";
import { useQueryParams } from "@/lib/router/queryParams";
import { appDetailSearch } from "@/lib/router/search/admin";
import { AppBackdrop } from "@/pages/Apps/components/AppBackdrop";
import { AppCapabilities } from "@/pages/Apps/components/AppCapabilities";
import { AppIcon } from "@/pages/Apps/components/AppIcon";
import { AppScreenshots } from "@/pages/Apps/components/AppScreenshots";
import {
  AppSourceBadge,
  AppStatusBadge,
} from "@/pages/Apps/components/AppStatusBadge";
import { InstallAppDialog } from "@/pages/Apps/components/InstallAppDialog";
import { ManageAppSheet } from "@/pages/Apps/components/ManageAppSheet";
import { PublisherName } from "@/pages/Apps/components/PublisherName";
import {
  getInstalledAppName,
  InstalledApp,
  useInstalledApps,
  useSaveApp,
  useStoreApp,
} from "@/pages/Apps/useAppStore";
import {
  AppStoreOrganisation,
  AppStorePlugin,
} from "@/types/appStore/appStore";
import {
  AppStoreError,
  buildUpdatedPlugConfig,
  extractReadmeImages,
  getAppTags,
  getHostname,
  humanize,
  isNewApp,
  resolveAppIconUrl,
} from "@/Utils/appStore";
import { formatDateTime, relativeTime } from "@/Utils/utils";

/** The product page of an app: store listing, install state and details. */
export function AppDetail({ appId }: { appId: string }) {
  const { t } = useTranslation();
  const storeQuery = useStoreApp(appId);
  const { installed, isLoading: isInstalledLoading } = useInstalledApps();
  const [{ install }, setQueryParams] = useQueryParams(appDetailSearch);
  const [isInstallOpen, setIsInstallOpen] = useState(false);
  const [isManageOpen, setIsManageOpen] = useState(false);
  const { mutate: save, isPending: isUpdating } = useSaveApp();

  const installedApp = installed.find((entry) => entry.slug === appId);
  const app = storeQuery.data ?? installedApp?.storeApp;

  // The Install item of an app's menu opens the dialog here, once the page
  // knows that the app isn't installed already.
  const [isInstallRequested, setIsInstallRequested] = useState(!!install);
  if (isInstallRequested && app && !isInstalledLoading) {
    setIsInstallRequested(false);
    if (!installedApp) {
      setIsInstallOpen(true);
    }
  }
  // The page shows the app's name already; drop the README's own title.
  const readme = app?.readme?.replace(/^\s*#\s[^\n]*\n/, "");
  const images = extractReadmeImages(readme);

  if (!app && !installedApp) {
    if (storeQuery.isLoading || isInstalledLoading) {
      return <AppDetailSkeleton />;
    }
    const isMissing =
      !storeQuery.isError ||
      (storeQuery.error instanceof AppStoreError &&
        storeQuery.error.status === 404);
    return (
      <PageShell>
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              {isMissing ? <PackageX /> : <WifiOff />}
            </EmptyMedia>
            <EmptyTitle>
              {isMissing
                ? t("app_store_app_not_found")
                : t("app_store_load_error")}
            </EmptyTitle>
            <EmptyDescription>
              {isMissing
                ? t("app_store_app_not_found_description")
                : t("app_store_load_error_description")}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {isMissing ? (
              <ButtonLink
                variant="outline"
                to="/admin/apps"
                search={{ show: "store" }}
              >
                {t("app_store_browse")}
              </ButtonLink>
            ) : (
              <Button variant="outline" onClick={() => storeQuery.refetch()}>
                {t("retry")}
              </Button>
            )}
          </EmptyContent>
        </Empty>
      </PageShell>
    );
  }

  const name = app?.name ?? getInstalledAppName(installedApp!);
  const description =
    app?.description ??
    (installedApp?.config.source === "build"
      ? t("app_store_built_in_description")
      : t("app_store_custom_description"));
  const iconUrl = app && resolveAppIconUrl(app);
  const isReadmeLoading = storeQuery.isPlaceholderData || storeQuery.isFetching;

  const update = () =>
    installedApp &&
    app &&
    save(buildUpdatedPlugConfig(installedApp.config, app), {
      onSuccess: () => toast.success(t("app_store_updated_toast", { name })),
    });

  return (
    <PageShell>
      <section className="relative isolate overflow-hidden rounded-3xl border border-border bg-card px-5 py-6 shadow-sm sm:px-8 sm:py-8">
        <AppBackdrop src={iconUrl} />
        <div className="flex flex-col gap-5 md:flex-row md:items-center md:gap-7">
          <AppIcon src={iconUrl} size="xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <CareUIPageTitle>{name}</CareUIPageTitle>
              {app && isNewApp(app) && <Badge>{t("new")}</Badge>}
              {installedApp && <AppSourceBadge app={installedApp} />}
            </div>
            {app && (
              <PublisherName
                organisation={app.organisation}
                className="text-base"
              />
            )}
            <p className="max-w-2xl text-pretty text-muted-foreground">
              {description}
            </p>
            {app && getAppTags(app).length > 0 && (
              <ul aria-label={t("tags")} className="flex flex-wrap gap-1.5">
                {getAppTags(app).map((tag) => (
                  <li key={tag.slug}>
                    <Link
                      to="/admin/apps"
                      search={{ show: "store", tag: tag.slug }}
                      className="inline-flex h-6 items-center rounded-full border border-border bg-card/80 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {tag.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 md:flex-col md:items-end">
            {installedApp ? (
              <>
                <AppStatusBadge status={installedApp.status} />
                <div className="flex gap-2">
                  {installedApp.hasUpdate && app && (
                    <Button disabled={isUpdating} onClick={update}>
                      {isUpdating ? <Spinner /> : <ArrowUpCircle />}
                      {t("app_store_update")}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => setIsManageOpen(true)}
                  >
                    <Settings2 />
                    {t("manage")}
                  </Button>
                </div>
              </>
            ) : (
              app && (
                <Button size="lg" onClick={() => setIsInstallOpen(true)}>
                  <Download />
                  {t("install")}
                </Button>
              )
            )}
          </div>
        </div>
      </section>

      {app && <InfoStrip app={app} />}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-10">
          <AppScreenshots images={images} appName={name} />
          <section aria-labelledby="app-about" className="space-y-4">
            <h2 id="app-about" className="text-xl font-semibold tracking-tight">
              {t("app_store_about")}
            </h2>
            {readme ? (
              <Markdown
                content={readme}
                className="prose-headings:tracking-tight prose-code:wrap-anywhere prose-img:rounded-xl prose-img:border prose-img:border-border prose-img:shadow-sm"
              />
            ) : app && isReadmeLoading ? (
              <div className="space-y-3" aria-hidden>
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-48 w-full rounded-xl" />
              </div>
            ) : (
              <p className="text-muted-foreground">{description}</p>
            )}
          </section>
        </div>

        <aside className="space-y-8 lg:sticky lg:top-6 lg:self-start">
          {installedApp && <AppCapabilities app={installedApp} />}
          <InformationPanel app={app} installedApp={installedApp} />
          {app && (
            <PublisherPanel
              publisher={app.publisher}
              organisation={app.organisation}
            />
          )}
        </aside>
      </div>

      {app && (
        <InstallAppDialog
          app={app}
          open={isInstallOpen}
          onOpenChange={(open) => {
            setIsInstallOpen(open);
            if (!open && install) {
              setQueryParams({ install: undefined }, { replace: true });
            }
          }}
        />
      )}
      <ManageAppSheet
        app={installedApp}
        open={isManageOpen && !!installedApp}
        onOpenChange={setIsManageOpen}
        onUninstalled={() => {
          // A custom app has no page once it's gone.
          if (!app) {
            navigate({ to: "/admin/apps", replace: true });
          }
        }}
      />
    </PageShell>
  );
}

function PageShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();

  return (
    <Page title={t("app_store_title")} hideTitleOnPage>
      <div className="mx-auto w-full max-w-6xl space-y-4 pb-8">
        <BackButton
          variant="ghost"
          size="sm"
          fallback="/admin/apps"
          className="-ml-2 text-muted-foreground"
        >
          <ArrowLeft />
          {t("app_store_title")}
        </BackButton>
        {children}
      </div>
    </Page>
  );
}

function AppDetailSkeleton() {
  return (
    <PageShell>
      <div aria-hidden className="space-y-8">
        <Skeleton className="h-52 rounded-3xl" />
        <div className="flex gap-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-16 flex-1" />
          ))}
        </div>
        <div className="flex gap-4 overflow-hidden">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-56 w-96 shrink-0 rounded-xl" />
          ))}
        </div>
      </div>
    </PageShell>
  );
}

/** The listing's key facts in a row, as app stores show them. */
function InfoStrip({ app }: { app: AppStorePlugin }) {
  const { t } = useTranslation();
  // The publisher's categories show only here; the store filters by tags.
  const [category, ...moreCategories] = (app.categories ?? []).map(humanize);

  const items: { label: string; value: ReactNode; detail?: string }[] = [];
  if (category) {
    items.push({
      label: t("category"),
      value: category,
      detail: moreCategories.join(", ") || undefined,
    });
  }
  if (app.care_version) {
    items.push({
      label: t("app_store_built_for"),
      value: `CARE ${app.care_version}`,
      detail: app.branch,
    });
  }
  if (app.updated_at) {
    items.push({
      label: t("app_store_updated"),
      value: relativeTime(app.updated_at),
      detail: formatDateTime(app.updated_at, "D MMM YYYY"),
    });
  }
  if (app.license) {
    items.push({ label: t("license"), value: app.license });
  }
  items.push({
    label: t("publisher"),
    value: app.organisation.verified ? (
      <span className="inline-flex items-center gap-1">
        <BadgeCheck className="size-5 text-primary" />
        {t("app_store_verified")}
      </span>
    ) : (
      t("app_store_unverified")
    ),
    detail: app.organisation.name,
  });

  return (
    <dl className="-mx-4 flex divide-x divide-border overflow-x-auto px-4 md:mx-0 md:px-0">
      {items.map((item) => (
        <div
          key={item.label}
          className="min-w-36 flex-1 space-y-1 px-4 text-center"
        >
          <dt className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            {item.label}
          </dt>
          <dd className="text-lg font-semibold whitespace-nowrap">
            {item.value}
          </dd>
          {item.detail && (
            <dd className="truncate text-xs text-muted-foreground">
              {item.detail}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function InformationPanel({
  app,
  installedApp,
}: {
  app?: AppStorePlugin;
  installedApp?: InstalledApp;
}) {
  const { t } = useTranslation();
  const url =
    app?.frontend.url ??
    (typeof installedApp?.config.meta.url === "string"
      ? installedApp.config.meta.url
      : undefined);
  const repository = app?.repository;
  const commitUrl =
    repository && app?.commit && /^https:\/\/github\.com\//.test(repository)
      ? `${repository.replace(/\/$/, "")}/commit/${app.commit}`
      : undefined;

  const rows: { label: string; value: ReactNode }[] = [
    {
      label: t("app_store_app_id"),
      value: (
        <span className="font-mono text-xs break-all">
          {app?.id ?? installedApp?.slug}
        </span>
      ),
    },
  ];
  if (app?.commit || app?.branch) {
    const version = [app.branch, app.commit?.slice(0, 7)]
      .filter(Boolean)
      .join(" · ");
    rows.push({
      label: t("version"),
      value: commitUrl ? (
        <ExternalAnchor href={commitUrl}>{version}</ExternalAnchor>
      ) : (
        version
      ),
    });
  }
  if (repository) {
    rows.push({
      label: t("app_store_source_code"),
      value: (
        <ExternalAnchor href={repository}>
          {repository.replace(/^https?:\/\/(www\.)?/, "")}
        </ExternalAnchor>
      ),
    });
  }
  if (url) {
    rows.push({ label: t("app_store_loads_from"), value: getHostname(url) });
  }
  if (app) {
    rows.push({
      label: t("app_store_server_plugin"),
      value: app.backend?.healthCheck
        ? t("app_store_server_plugin_required")
        : t("app_store_server_plugin_not_required"),
    });
  }
  if (app?.approved_at) {
    rows.push({
      label: t("app_store_listed"),
      value: formatDateTime(app.approved_at, "D MMM YYYY"),
    });
  }

  return (
    <section aria-labelledby="app-information" className="space-y-3">
      <h2 id="app-information" className="text-base font-semibold">
        {t("app_store_information")}
      </h2>
      <dl className="divide-y divide-border rounded-xl border border-border bg-card text-sm">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-baseline justify-between gap-4 px-3 py-2.5"
          >
            <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 text-right">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function PublisherPanel({
  publisher,
  organisation,
}: {
  publisher: string;
  organisation: AppStoreOrganisation;
}) {
  const { t } = useTranslation();

  return (
    <section aria-labelledby="app-publisher" className="space-y-3">
      <h2 id="app-publisher" className="text-base font-semibold">
        {t("app_store_about_publisher")}
      </h2>
      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        {organisation.logo && (
          <img
            src={organisation.logo}
            alt=""
            className="h-12 w-auto max-w-full rounded-md bg-white p-2"
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
          />
        )}
        <PublisherName
          organisation={organisation}
          className="font-medium text-foreground"
        />
        {organisation.description && (
          <p className="line-clamp-6 text-sm whitespace-pre-line text-muted-foreground">
            {organisation.description}
          </p>
        )}
        <ButtonLink
          variant="outline"
          size="sm"
          className="w-full"
          to="/admin/apps"
          search={{ publisher }}
        >
          {t("app_store_publisher_apps")}
        </ButtonLink>
      </div>
    </section>
  );
}

function ExternalAnchor({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex max-w-full items-center gap-1 text-primary-700 underline-offset-2 hover:underline dark:text-primary-400"
    >
      <span className="truncate">{children}</span>
      <ExternalLink className="size-3 shrink-0" />
    </a>
  );
}
