import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

import { ReadmeImage } from "@/Utils/appStore";

/** A strip of screenshots that open full size. */
export function AppScreenshots({
  images,
  appName,
}: {
  images: ReadmeImage[];
  appName: string;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const [openIndex, setOpenIndex] = useState<number>();

  const shown = images.filter((image) => !failed.has(image.src));
  if (shown.length === 0) {
    return null;
  }
  const current = openIndex !== undefined ? shown[openIndex] : undefined;
  const step = (delta: number) =>
    setOpenIndex((index) =>
      index === undefined
        ? index
        : (index + delta + shown.length) % shown.length,
    );

  return (
    <section aria-labelledby="app-preview" className="space-y-4">
      <h2 id="app-preview" className="text-xl font-semibold tracking-tight">
        {t("preview")}
      </h2>
      <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:scroll-px-0 md:px-0">
        {shown.map((image, index) => (
          <button
            key={image.src}
            type="button"
            onClick={() => setOpenIndex(index)}
            aria-label={
              image.alt || t("app_store_screenshot", { index: index + 1 })
            }
            className="group shrink-0 snap-start overflow-hidden rounded-xl border border-border bg-muted-background shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img
              src={image.src}
              alt={image.alt}
              loading="lazy"
              className="h-56 w-auto max-w-[80vw] object-cover object-left-top transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none sm:h-72"
              onError={() =>
                setFailed((previous) => new Set(previous).add(image.src))
              }
            />
          </button>
        ))}
      </div>

      <Dialog
        open={current !== undefined}
        onOpenChange={(open) => !open && setOpenIndex(undefined)}
      >
        <DialogContent
          className="max-w-[min(64rem,calc(100vw-2rem))] gap-3 p-3 sm:max-w-[min(64rem,calc(100vw-2rem))]"
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") step(1);
            if (event.key === "ArrowLeft") step(-1);
          }}
        >
          <DialogTitle className="sr-only">
            {t("app_store_screenshots_of", { name: appName })}
          </DialogTitle>
          {current && (
            <>
              <img
                src={current.src}
                alt={current.alt}
                className="max-h-[75vh] w-full rounded-lg bg-muted-background object-contain"
              />
              <div className="flex items-center gap-3 px-1">
                <DialogDescription className="min-w-0 flex-1 text-sm">
                  {current.alt}
                </DialogDescription>
                {shown.length > 1 && (
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="mr-1 text-xs text-muted-foreground tabular-nums">
                      {openIndex! + 1} / {shown.length}
                    </span>
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-8"
                      aria-label={t("previous")}
                      onClick={() => step(-1)}
                    >
                      <ChevronLeft />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-8"
                      aria-label={t("next")}
                      onClick={() => step(1)}
                    >
                      <ChevronRight />
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
