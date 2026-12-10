import {
  BadgeCheck,
  PackageOpen,
  Plus,
  Search,
  SearchX,
  Store,
  WifiOff,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { CareUIPageTitle } from "@/components/ui/typography";

import { useQueryParams } from "@/lib/router/queryParams";
import { appStoreSearch } from "@/lib/router/search/admin";
import { cn } from "@/lib/utils";
import { AddCustomAppDialog } from "@/pages/Apps/components/AddCustomAppDialog";
import { AppCard } from "@/pages/Apps/components/AppCard";
import { FeaturedAppCard } from "@/pages/Apps/components/FeaturedAppCard";
import { ManageAppSheet } from "@/pages/Apps/components/ManageAppSheet";
import { UninstallAppDialog } from "@/pages/Apps/components/UninstallAppDialog";
import {
  getInstalledAppName,
  InstalledApp,
  isAppStoreEnabled,
  useInstalledApps,
  useStoreApps,
} from "@/pages/Apps/useAppStore";
import {
  AppStoreOrganisation,
  AppStorePlugin,
} from "@/types/appStore/appStore";
import {
  getAppCategories,
  getCategoryLabel,
  isFeaturedByStore,
} from "@/Utils/appStore";

const FEATURED_COUNT = 3;

/** An app on the page: a store listing, an install, or both. */
interface CatalogueEntry {
  id: string;
  name: string;
  app?: AppStorePlugin;
  installedApp?: InstalledApp;
}

interface Publisher {
  id: string;
  organisation: AppStoreOrganisation;
  count: number;
}

const byName = (a: CatalogueEntry, b: CatalogueEntry) =>
  a.name.localeCompare(b.name);

const byRecentlyUpdated = (a: CatalogueEntry, b: CatalogueEntry) =>
  (b.app?.updated_at ?? "").localeCompare(a.app?.updated_at ?? "") ||
  byName(a, b);

/**
 * The apps page: featured apps, then every app of the store and every app
 * installed on this CARE, to search and filter in one grid.
 */
export function AppStoreHome() {
  const { t } = useTranslation();
  const [{ q, category, show, publisher, sort }, setQueryParams] =
    useQueryParams(appStoreSearch);
  const [search, setSearch] = useState(q ?? "");
  const searchRef = useRef<HTMLInputElement>(null);

  // Follow the URL when it changes from outside the search box (back,
  // forward, a link), but not when it only catches up with the typing.
  const [urlSearch, setUrlSearch] = useState(q);
  if (q !== urlSearch) {
    setUrlSearch(q);
    if ((q ?? "") !== search.trim()) {
      setSearch(q ?? "");
    }
  }

  const { apps, isLoading: isStoreLoading, isError, refetch } = useStoreApps();
  const { installed, isLoading: isInstalledLoading } = useInstalledApps();
  const isLoading = isStoreLoading || isInstalledLoading;

  const [managedSlug, setManagedSlug] = useState<string>();
  const [isManageOpen, setIsManageOpen] = useState(false);
  const [uninstalling, setUninstalling] = useState<InstalledApp>();
  const [isUninstallOpen, setIsUninstallOpen] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const managedApp = installed.find((app) => app.slug === managedSlug);

  // Keep the URL in step with the search box, without an entry per key.
  useEffect(() => {
    const timeout = setTimeout(() => {
      if ((q ?? "") !== search.trim()) {
        setQueryParams(
          { q: search.trim() || undefined },
          { overwrite: false, replace: true },
        );
      }
    }, 300);
    return () => clearTimeout(timeout);
  }, [search, q, setQueryParams]);

  // "/" focuses the search, as in most stores and docs sites.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const entries = useMemo<CatalogueEntry[]>(() => {
    const installedBySlug = new Map(installed.map((app) => [app.slug, app]));
    return [
      ...apps.map((app) => ({
        id: app.id,
        name: app.name,
        app,
        installedApp: installedBySlug.get(app.id),
      })),
      // Built-in and custom apps have no listing.
      ...installed
        .filter((app) => !app.storeApp)
        .map((app) => ({
          id: app.slug,
          name: getInstalledAppName(app),
          installedApp: app,
        })),
    ];
  }, [apps, installed]);

  const installedSlugs = useMemo(
    () => new Set(installed.map((app) => app.slug)),
    [installed],
  );
  const updateCount = installed.filter((app) => app.hasUpdate).length;

  const allTags = useMemo(() => apps.flatMap((app) => app.tags), [apps]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const app of apps) {
      for (const slug of getAppCategories(app)) {
        counts.set(slug, (counts.get(slug) ?? 0) + 1);
      }
    }
    return Array.from(counts, ([slug, count]) => ({
      slug,
      count,
      label: getCategoryLabel(slug, allTags),
    })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [apps, allTags]);

  const publishers = useMemo(() => {
    const byId = new Map<string, Publisher>();
    for (const app of apps) {
      const entry = byId.get(app.publisher);
      if (entry) {
        entry.count += 1;
      } else {
        byId.set(app.publisher, {
          id: app.publisher,
          organisation: app.organisation,
          count: 1,
        });
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      a.organisation.name.localeCompare(b.organisation.name),
    );
  }, [apps]);
  const selectedPublisher = publishers.find((entry) => entry.id === publisher);

  const normalizedSearch = search.trim().toLowerCase();
  const isFiltering = !!normalizedSearch || !!category || !!show || !!publisher;

  const results = useMemo(() => {
    const matchesSearch = ({ name, app, installedApp }: CatalogueEntry) =>
      [
        name,
        installedApp?.slug,
        app?.description,
        app?.publisher,
        app?.organisation.name,
        ...(app ? getAppCategories(app) : []).map((slug) =>
          getCategoryLabel(slug, allTags),
        ),
      ].some((value) => value?.toLowerCase().includes(normalizedSearch));

    return entries
      .filter(
        (entry) =>
          (show !== "installed" || entry.installedApp) &&
          (show !== "updates" || entry.installedApp?.hasUpdate) &&
          (!category ||
            (entry.app && getAppCategories(entry.app).includes(category))) &&
          (!publisher || entry.app?.publisher === publisher) &&
          (!normalizedSearch || matchesSearch(entry)),
      )
      .sort(sort === "updated" ? byRecentlyUpdated : byName);
  }, [entries, allTags, show, category, publisher, normalizedSearch, sort]);

  // The store can feature apps with a tag. Otherwise feature what's worth
  // discovering: apps of verified publishers, not installed yet, newest first.
  const featured = useMemo(
    () =>
      [...apps]
        .sort(
          (a, b) =>
            Number(isFeaturedByStore(b)) - Number(isFeaturedByStore(a)) ||
            Number(b.organisation.verified) - Number(a.organisation.verified) ||
            Number(installedSlugs.has(a.id)) -
              Number(installedSlugs.has(b.id)) ||
            (b.updated_at ?? "").localeCompare(a.updated_at ?? ""),
        )
        .slice(0, FEATURED_COUNT),
    [apps, installedSlugs],
  );

  const setFilter = (filter: {
    show?: "installed" | "updates";
    category?: string;
  }) => setQueryParams(filter, { overwrite: false, replace: true });

  const clearFilters = () => {
    setSearch("");
    setQueryParams(
      {
        q: undefined,
        category: undefined,
        show: undefined,
        publisher: undefined,
      },
      { overwrite: false, replace: true },
    );
  };

  const showStore = isAppStoreEnabled && !isError;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-8 pt-2 pb-16">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <CareUIPageTitle>{t("app_store_title")}</CareUIPageTitle>
          <p className="text-muted-foreground">{t("app_store_tagline")}</p>
        </div>
        <Button
          variant="outline"
          className="w-fit"
          onClick={() => setIsAddOpen(true)}
        >
          <Plus />
          {t("app_store_add_custom")}
        </Button>
      </header>

      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={searchRef}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && search) {
              event.preventDefault();
              setSearch("");
            }
          }}
          placeholder={t("app_store_search_placeholder")}
          aria-label={t("app_store_search_placeholder")}
          enterKeyHint="search"
          autoComplete="off"
          className="h-12 rounded-xl bg-card pr-12 pl-12 text-base shadow-sm md:h-12"
        />
        <div className="absolute top-1/2 right-3 -translate-y-1/2">
          {search ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={t("clear_search")}
              onClick={() => {
                setSearch("");
                searchRef.current?.focus();
              }}
            >
              <X />
            </Button>
          ) : (
            <Kbd className="hidden sm:inline-flex">/</Kbd>
          )}
        </div>
      </div>

      {!isAppStoreEnabled && (
        <StoreNotice
          icon={<Store />}
          title={t("app_store_not_configured")}
          description={t("app_store_not_configured_description")}
        />
      )}

      {isLoading ? (
        <AppsSkeleton />
      ) : isAppStoreEnabled && isError ? (
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <WifiOff />
            </EmptyMedia>
            <EmptyTitle>{t("app_store_load_error")}</EmptyTitle>
            <EmptyDescription>
              {t("app_store_load_error_description")}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => refetch()}>
              {t("retry")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          {showStore && !isFiltering && featured.length > 0 && (
            <section aria-labelledby="app-store-featured" className="space-y-4">
              <h2
                id="app-store-featured"
                className="text-xl font-semibold tracking-tight"
              >
                {t("app_store_featured")}
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {featured.map((app, index) => (
                  <div
                    key={app.id}
                    // Two columns leave the third card alone in a row.
                    className={cn("min-w-0", index === 2 && "sm:max-lg:hidden")}
                  >
                    <FeaturedAppCard
                      app={app}
                      installedApp={installed.find(
                        (entry) => entry.slug === app.id,
                      )}
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          {selectedPublisher && (
            <PublisherBanner
              publisher={selectedPublisher}
              onClear={() =>
                setQueryParams(
                  { publisher: undefined },
                  { overwrite: false, replace: true },
                )
              }
            />
          )}

          <section aria-labelledby="app-store-catalogue" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="app-store-catalogue"
                className="text-xl font-semibold tracking-tight"
              >
                {isFiltering
                  ? t("app_store_results", { count: results.length })
                  : t("app_store_all_apps")}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label={t("show")}
                  className="inline-flex gap-0.5 rounded-lg bg-muted-background p-0.5"
                >
                  <SegmentButton
                    label={t("all")}
                    active={!show}
                    onClick={() => setFilter({ show: undefined })}
                  />
                  <SegmentButton
                    label={t("app_store_installed")}
                    count={installed.length}
                    active={show === "installed"}
                    onClick={() => setFilter({ show: "installed" })}
                  />
                  {(updateCount > 0 || show === "updates") && (
                    <SegmentButton
                      label={t("app_store_updates")}
                      count={updateCount}
                      highlight
                      active={show === "updates"}
                      onClick={() => setFilter({ show: "updates" })}
                    />
                  )}
                </div>
                {publishers.length > 1 && (
                  <Select
                    value={publisher ?? "all"}
                    onValueChange={(value) =>
                      setQueryParams(
                        { publisher: value === "all" ? undefined : value },
                        { overwrite: false, replace: true },
                      )
                    }
                  >
                    <SelectTrigger
                      size="sm"
                      className="w-56!"
                      aria-label={t("publisher")}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="end">
                      <SelectItem value="all">
                        {t("app_store_all_publishers")}
                      </SelectItem>
                      {publishers.map((entry) => (
                        <SelectItem key={entry.id} value={entry.id}>
                          {entry.organisation.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <Select
                  value={sort ?? "name"}
                  onValueChange={(value) =>
                    setQueryParams(
                      { sort: value === "name" ? undefined : value },
                      { overwrite: false, replace: true },
                    )
                  }
                >
                  <SelectTrigger
                    size="sm"
                    className="w-48!"
                    aria-label={t("sort_by")}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end">
                    <SelectItem value="name">
                      {t("app_store_sort_name")}
                    </SelectItem>
                    <SelectItem value="updated">
                      {t("app_store_sort_updated")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {showStore && categories.length > 0 && (
              <div
                role="group"
                aria-label={t("categories")}
                className="flex flex-wrap gap-2"
              >
                <FilterChip
                  label={t("all")}
                  active={!category}
                  onClick={() => setFilter({ category: undefined })}
                />
                {categories.map((entry) => (
                  <FilterChip
                    key={entry.slug}
                    label={entry.label}
                    count={entry.count}
                    active={category === entry.slug}
                    onClick={() =>
                      setFilter({
                        category:
                          category === entry.slug ? undefined : entry.slug,
                      })
                    }
                  />
                ))}
              </div>
            )}

            {results.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {results.map((entry) => (
                  <AppCard
                    key={entry.id}
                    app={entry.app}
                    installedApp={entry.installedApp}
                    onManage={(app) => {
                      setManagedSlug(app.slug);
                      setIsManageOpen(true);
                    }}
                    onUninstall={(app) => {
                      setUninstalling(app);
                      setIsUninstallOpen(true);
                    }}
                  />
                ))}
              </div>
            ) : installed.length === 0 &&
              (show === "installed" || !isFiltering) ? (
              <Empty className="py-16">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <PackageOpen />
                  </EmptyMedia>
                  <EmptyTitle>{t("no_installed_apps")}</EmptyTitle>
                  <EmptyDescription>
                    {t("no_installed_apps_description")}
                  </EmptyDescription>
                </EmptyHeader>
                {isFiltering && (
                  <EmptyContent>
                    <Button variant="outline" onClick={clearFilters}>
                      {t("app_store_browse")}
                    </Button>
                  </EmptyContent>
                )}
              </Empty>
            ) : (
              <Empty className="py-16">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <SearchX />
                  </EmptyMedia>
                  <EmptyTitle>
                    {normalizedSearch
                      ? t("app_store_no_results_for", {
                          query: search.trim(),
                        })
                      : t("app_store_no_results")}
                  </EmptyTitle>
                  <EmptyDescription>
                    {t("app_store_no_results_description")}
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button variant="outline" onClick={clearFilters}>
                    {t("clear_filters")}
                  </Button>
                </EmptyContent>
              </Empty>
            )}
          </section>
        </>
      )}

      <ManageAppSheet
        app={managedApp}
        open={isManageOpen && !!managedApp}
        onOpenChange={setIsManageOpen}
      />
      <UninstallAppDialog
        app={uninstalling}
        open={isUninstallOpen}
        onOpenChange={setIsUninstallOpen}
      />
      <AddCustomAppDialog
        open={isAddOpen}
        onOpenChange={setIsAddOpen}
        installedSlugs={installedSlugs}
      />
    </div>
  );
}

function FilterChip({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count?: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-primary-700 bg-primary-700 text-white dark:border-primary-500 dark:bg-primary-500 dark:text-primary-950"
          : "border-border bg-card text-foreground hover:bg-muted-background",
      )}
    >
      {label}
      {count !== undefined && (
        <span
          className={cn(
            "text-xs tabular-nums",
            active ? "opacity-80" : "text-muted-foreground",
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}

function SegmentButton({
  label,
  count,
  active,
  highlight,
  onClick,
}: {
  label: string;
  count?: number;
  active: boolean;
  /** Draws attention to the count, for updates. */
  highlight?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "bg-card text-foreground shadow-sm"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
      {count !== undefined && (
        <span
          className={cn(
            "rounded-full px-1.5 text-xs tabular-nums",
            highlight
              ? "bg-primary-600 text-white"
              : "bg-muted text-muted-foreground",
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}

/** Heads the grid when it shows one publisher's apps. */
function PublisherBanner({
  publisher,
  onClear,
}: {
  publisher: Publisher;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const { organisation } = publisher;

  return (
    <section
      aria-label={organisation.name}
      className="flex items-start gap-4 rounded-2xl border border-border bg-card p-5 shadow-xs sm:items-center sm:gap-5"
    >
      {organisation.logo && (
        <img
          src={organisation.logo}
          alt=""
          className="hidden h-14 w-auto max-w-40 shrink-0 rounded-lg bg-white object-contain p-2 ring-1 ring-black/8 sm:block"
          onError={(event) => {
            event.currentTarget.hidden = true;
          }}
        />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          {t("publisher")} ·{" "}
          {t("app_store_results", { count: publisher.count })}
        </p>
        <h2 className="flex items-center gap-1.5 text-xl font-semibold tracking-tight">
          {organisation.name}
          {organisation.verified && (
            <BadgeCheck
              aria-label={t("app_store_verified_publisher")}
              className="size-5 shrink-0 text-primary"
            />
          )}
        </h2>
        {organisation.description && (
          <p className="line-clamp-2 max-w-3xl text-sm whitespace-pre-line text-muted-foreground">
            {organisation.description}
          </p>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0"
        aria-label={t("app_store_show_all_publishers")}
        onClick={onClear}
      >
        <X />
      </Button>
    </section>
  );
}

function StoreNotice({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-muted-background/60 p-4 text-sm [&>svg]:mt-0.5 [&>svg]:size-5 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
      {icon}
      <div className="space-y-0.5">
        <p className="font-medium">{title}</p>
        <p className="text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

function AppsSkeleton() {
  return (
    <div className="space-y-8" aria-hidden>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <Skeleton
            key={index}
            className={cn(
              "h-80 rounded-2xl",
              index === 2 && "sm:max-lg:hidden",
            )}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {[64, 88, 72, 96, 80].map((width) => (
          <Skeleton
            key={width}
            className="h-8 rounded-full"
            style={{ width }}
          />
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <Skeleton key={index} className="h-40 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
