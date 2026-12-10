import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { cn } from "@/lib/utils";
import { AppBackdrop } from "@/pages/Apps/components/AppBackdrop";
import { AppIcon } from "@/pages/Apps/components/AppIcon";
import { AppInstalledBadge } from "@/pages/Apps/components/AppStatusBadge";
import { PublisherName } from "@/pages/Apps/components/PublisherName";
import { InstalledApp, useStoreApp } from "@/pages/Apps/useAppStore";
import { AppStorePlugin } from "@/types/appStore/appStore";
import {
  extractReadmeImages,
  getAppCategories,
  getCategoryLabel,
  resolveAppIconUrl,
} from "@/Utils/appStore";

/**
 * A large spotlight card, washed in the colours of the app's icon, with the
 * first screenshot of its README (or its icon) as artwork.
 */
export function FeaturedAppCard({
  app,
  installedApp,
}: {
  app: AppStorePlugin;
  installedApp?: InstalledApp;
}) {
  const iconUrl = resolveAppIconUrl(app);
  // The README comes with the app's own listing, not the catalogue.
  const { data } = useStoreApp(app.id);
  const [screenshot] = extractReadmeImages(data?.readme);
  const [category] = getAppCategories(app);

  return (
    <article className="group relative isolate flex h-full min-h-80 flex-col overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg has-[a[data-card-link]:focus-visible]:ring-2 has-[a[data-card-link]:focus-visible]:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <AppBackdrop src={iconUrl} />
      {screenshot ? (
        <ScreenshotArtwork key={screenshot.src} src={screenshot.src} />
      ) : (
        <IconArtwork src={iconUrl} />
      )}
      {category && (
        <p className="w-fit rounded-full bg-card/80 px-2.5 py-1 text-[11px] font-semibold tracking-wider text-primary-700 uppercase shadow-xs backdrop-blur-sm dark:text-primary-300">
          {getCategoryLabel(category, app.tags)}
        </p>
      )}
      <div className="mt-auto space-y-3 pt-6">
        <AppIcon
          src={iconUrl}
          size="lg"
          className="transition-transform group-hover:scale-105 motion-reduce:transition-none"
        />
        <div className="space-y-1">
          <h3 className="text-xl font-semibold tracking-tight">
            <Link
              data-card-link
              to="/admin/apps/$appId"
              params={{ appId: app.id }}
              className="outline-none after:absolute after:inset-0 after:rounded-2xl"
            >
              {app.name}
            </Link>
          </h3>
          <p className="line-clamp-2 text-sm text-muted-foreground">
            {app.description}
          </p>
        </div>
        <div className="flex min-h-6 items-center justify-between gap-3">
          <PublisherName organisation={app.organisation} />
          {installedApp && <AppInstalledBadge app={installedApp} />}
        </div>
      </div>
    </article>
  );
}

// Fades out towards the card's text, so the text stays readable over it.
const FADE =
  "[mask-image:linear-gradient(to_bottom,black_30%,transparent_88%)]";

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
