import { useQuery, useQueryClient } from "@tanstack/react-query";
import DOMPurify from "dompurify";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Columns2,
  ImageOff,
  Rows2,
  ScanSearch,
  X,
} from "lucide-react";
import { useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";

import {
  ReportImageContext,
  type ReportImages,
} from "@/components/Common/reportImageContext";
import { reportImageQuery } from "@/components/Common/reportImageQuery";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { richTextMarkdown } from "@/Utils/markdown";
import {
  isReportImage,
  reportImageBlocks,
  type ReportImageItem,
} from "@/Utils/reportImage";

function canLoadReportImage(context: ReportImages | null, fileId: string) {
  if (!context?.reportId) return false;
  // Read-only summaries can omit the file list. Always check the response
  // against the current report before displaying its signed URL.
  return (
    !context.files ||
    context.files.some(
      (file) => file.id === fileId && isReportImage(file, context.reportId),
    )
  );
}

interface ReportPictureProps {
  fileId: string;
  caption: string;
  thumbnail?: boolean;
}

/** Resolve a report's own file at display time. Never interpret Markdown as a fetch URL. */
export function ReportPicture({
  fileId,
  caption,
  thumbnail = false,
}: ReportPictureProps) {
  const { t } = useTranslation();
  const context = useContext(ReportImageContext);
  const { reportId, sourceIds, openSource } = context ?? {};
  const available = canLoadReportImage(context, fileId);
  const client = useQueryClient();
  const picture = reportImageQuery(reportId, fileId);
  const {
    data: url,
    isPending,
    isError,
    isFetching,
    refetch,
  } = useQuery({ ...picture, enabled: available });
  if (isPending && available)
    return (
      <span role="status" className="block animate-pulse rounded bg-muted h-16">
        {t("loading")}
      </span>
    );
  if (!available || !url || isError) {
    return (
      <span
        role="alert"
        className="flex items-center justify-center gap-2 p-3 text-sm text-destructive"
      >
        <ImageOff className="size-4" aria-hidden />
        {!thumbnail && (
          <>
            {t("report_image.unavailable")}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!available || isFetching}
              onClick={() => void refetch()}
            >
              {t("try_again")}
            </Button>
          </>
        )}
      </span>
    );
  }
  return (
    <>
      <img
        src={url}
        alt={caption || t("report_image.image")}
        referrerPolicy="no-referrer"
        draggable={false}
        onError={() => client.setQueryData(picture.queryKey, null)}
        className={cn(
          "m-0! block w-full rounded object-contain bg-black",
          thumbnail ? "h-24" : "h-auto",
        )}
      />
      {!thumbnail && sourceIds?.includes(fileId) && openSource && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mx-auto mt-1 flex h-7 gap-1 text-xs"
          onClick={() => openSource(fileId)}
        >
          <ScanSearch className="size-4" />
          {t("report_image.source")}
        </Button>
      )}
    </>
  );
}

interface ReportImageFigureProps {
  images: ReportImageItem[];
  onChange?: (images: ReportImageItem[]) => void;
  onPair?: () => void;
  onSplit?: () => void;
  onMove?: (direction: "up" | "down") => void;
}

const alignmentOptions = [
  ["left", AlignLeft],
  ["center", AlignCenter],
  ["right", AlignRight],
] as const;

const moveOptions = [
  ["up", ArrowUp],
  ["down", ArrowDown],
] as const;

export function ReportImageFigure({
  images,
  onChange,
  onPair,
  onSplit,
  onMove,
}: ReportImageFigureProps) {
  const { t } = useTranslation();
  const paired = images.length === 2;
  const { width, align } = images[0].layout;
  const tool =
    "size-7 p-0 text-muted-foreground hover:text-foreground aria-pressed:bg-primary-100 aria-pressed:text-primary-900";
  const labelTool = "h-7 gap-1.5 px-2 text-xs font-medium";
  const removeButton = (index: number) => {
    const label = !paired
      ? t("report_image.remove")
      : index === 0
        ? t("report_image.remove_left")
        : t("report_image.remove_right");
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn(
          tool,
          "hover:text-destructive",
          paired &&
            "absolute right-1 top-1 rounded-full bg-black/70 text-white hover:bg-white",
        )}
        onClick={() => onChange?.(images.filter((_, i) => i !== index))}
        title={label}
        aria-label={label}
      >
        <X className="size-4" />
      </Button>
    );
  };
  const changeLayout = (next: Partial<ReportImageItem["layout"]>) =>
    onChange?.([{ ...images[0], layout: { ...images[0].layout, ...next } }]);
  return (
    <div
      contentEditable={false}
      className={cn(
        "not-prose my-3 min-w-0",
        onChange &&
          "rounded-lg border border-border bg-soft-background p-2 sm:p-3",
      )}
      data-report-row={images.length}
    >
      <div
        className={cn(paired && "grid grid-cols-2 items-start gap-2 sm:gap-4")}
      >
        {images.map(({ layout, caption }, index) => (
          <div
            key={
              index === 1 && layout.fileId === images[0].layout.fileId
                ? "copy-" + layout.fileId
                : layout.fileId
            }
            className="relative min-w-0"
            data-report-figure={layout.fileId}
          >
            <figure
              className={cn(
                "my-0!",
                paired || align === "center"
                  ? "mx-auto!"
                  : align === "right"
                    ? "mr-0! ml-auto!"
                    : "ml-0! mr-auto!",
              )}
              style={{ width: paired ? "100%" : width + "%" }}
            >
              <ReportPicture fileId={layout.fileId} caption={caption} />
              {!onChange && caption && (
                <figcaption className="mt-2 text-center text-sm text-soft-foreground wrap-anywhere">
                  {caption}
                </figcaption>
              )}
            </figure>
            {onChange && (
              <>
                {paired && removeButton(index)}
                <Textarea
                  className="mt-2 min-h-8 resize-none bg-background py-1.5 text-center text-sm"
                  rows={paired ? 2 : 1}
                  maxLength={240}
                  value={caption}
                  aria-label={t("report_image.caption")}
                  placeholder={t("report_image.caption")}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  onChange={(e) =>
                    onChange(
                      images.map((item, i) =>
                        i === index
                          ? { ...item, caption: e.target.value }
                          : item,
                      ),
                    )
                  }
                />
              </>
            )}
          </div>
        ))}
      </div>
      {onChange && (
        <div
          className="mt-2 flex flex-wrap items-center justify-center gap-1"
          role="group"
          aria-label={t("report_image.format")}
        >
          {paired ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={labelTool}
                onClick={() => onChange([images[1], images[0]])}
              >
                <ArrowLeftRight className="size-4" />
                {t("report_image.swap")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={labelTool}
                onClick={onSplit}
              >
                <Rows2 className="size-4" />
                {t("report_image.split")}
              </Button>
            </>
          ) : (
            <>
              {onPair && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={labelTool}
                  onClick={onPair}
                >
                  <Columns2 className="size-4" />
                  {t("report_image.pair")}
                </Button>
              )}
              {([25, 50, 75, 100] as const).map((size) => (
                <Button
                  key={size}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={width === size}
                  className={cn(tool, "w-auto min-w-10 text-xs tabular-nums")}
                  onClick={() => changeLayout({ width: size })}
                >
                  {size}%
                </Button>
              ))}
              <span className="mx-1 h-4 border-l" />
              {alignmentOptions.map(([value, Icon]) => (
                <Button
                  key={value}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={align === value}
                  aria-label={t(`report_image.${value}`)}
                  title={t(`report_image.${value}`)}
                  className={tool}
                  onClick={() => changeLayout({ align: value })}
                >
                  <Icon className="size-4" />
                </Button>
              ))}
            </>
          )}
          <span className="mx-1 h-4 border-l" />
          {moveOptions.map(([direction, Icon]) => {
            const moveLabel = paired
              ? t(`report_image.row_${direction}`)
              : t(`report_image.${direction}`);
            return (
              <Button
                key={direction}
                type="button"
                variant="ghost"
                size="sm"
                aria-label={moveLabel}
                title={moveLabel}
                className={tool}
                onClick={() => onMove?.(direction)}
              >
                <Icon className="size-4" />
              </Button>
            );
          })}
          {!paired && removeButton(0)}
        </div>
      )}
    </div>
  );
}

interface ReportConclusionProps {
  sources?: Pick<ReportImages, "sourceIds" | "openSource">;
  reportId: string;
  content: string;
  className?: string;
}

function renderConclusion(content: string, className?: string) {
  // Resolve references across the entire document before separating figures.
  const env = {};
  const tokens = richTextMarkdown.parse(content, env);
  const parts = [];
  let at = 0;
  function addText(end: number) {
    if (at === end) return;
    const html = richTextMarkdown.renderer.render(
      tokens.slice(at, end),
      richTextMarkdown.options,
      env,
    );
    // Images may only be displayed by ReportPicture after checking the file.
    parts.push(
      <article
        key={"text-" + at}
        className={cn("prose max-w-none dark:prose-invert", className)}
        dangerouslySetInnerHTML={{
          __html: DOMPurify.sanitize(html, { FORBID_TAGS: ["img"] }),
        }}
      />,
    );
  }
  for (const { images, tokenIndex } of reportImageBlocks(tokens)) {
    // Replace the whole paragraph (open, inline, close) with its figure.
    addText(tokenIndex - 1);
    parts.push(<ReportImageFigure key={tokenIndex} images={images} />);
    at = tokenIndex + 2;
  }
  addText(tokens.length);
  return parts;
}

export function ReportConclusion({
  reportId,
  content,
  className,
  sources,
}: ReportConclusionProps) {
  const { sourceIds, openSource } = sources ?? {};
  const context = useMemo(
    () => ({ reportId, sourceIds, openSource }),
    [reportId, sourceIds, openSource],
  );
  const parts = useMemo(
    () => renderConclusion(content, className),
    [content, className],
  );
  return (
    <ReportImageContext.Provider value={context}>
      {parts}
    </ReportImageContext.Provider>
  );
}
