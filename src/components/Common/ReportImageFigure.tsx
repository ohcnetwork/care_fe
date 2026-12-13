import { useQuery } from "@tanstack/react-query";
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
import { createContext, useContext, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { FileReadMinimal } from "@/types/files/file";
import fileApi from "@/types/files/fileApi";
import { reportImageBlocks, type ReportImageItem } from "@/Utils/reportImage";
import query from "@/Utils/request/query";

export interface ReportImages {
  reportId: string;
  files?: FileReadMinimal[];
  sourceIds?: string[];
  openSource?: (fileId: string) => void;
  incoming?: {
    reportId: string;
    id: string;
    caption: string;
    heading?: string;
  };
  acknowledge?: () => void;
}

export const ReportImageContext = createContext<ReportImages | null>(null);

export function isReportImage(file: FileReadMinimal, reportId: string) {
  return (
    file.associating_id === reportId &&
    file.file_type === "diagnostic_report" &&
    !file.is_archived &&
    file.upload_completed &&
    /^\.?(png|jpe?g|webp|gif)$/i.test(file.extension)
  );
}

/** Resolve a report's own file at display time. Never interpret Markdown as a fetch URL. */
export function ReportPicture({
  fileId,
  caption,
  thumbnail = false,
}: {
  fileId: string;
  caption: string;
  thumbnail?: boolean;
}) {
  const { t } = useTranslation();
  const { reportId, files, sourceIds, openSource } =
    useContext(ReportImageContext) ?? {};
  const available =
    !!reportId &&
    (!files ||
      files.some(
        (file) => file.id === fileId && isReportImage(file, reportId),
      ));
  const [broken, setBroken] = useState(false);
  const { data, isPending, isFetching, refetch } = useQuery({
    queryKey: ["diagnostic_report_file_url", reportId, fileId],
    queryFn: query(fileApi.get, { pathParams: { fileId } }),
    enabled: available,
    meta: { persist: false },
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60000,
  });
  if (isPending && available)
    return (
      <span role="status" className="block animate-pulse rounded bg-muted h-16">
        {t("loading")}
      </span>
    );
  if (
    !available ||
    !data ||
    !reportId ||
    data.id !== fileId ||
    !isReportImage(data, reportId) ||
    !data.read_signed_url ||
    broken
  ) {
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
              disabled={isFetching}
              onClick={async () => {
                const result = await refetch();
                if (result.isSuccess) setBroken(false);
              }}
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
        src={data.read_signed_url}
        alt={caption || t("report_image.image")}
        referrerPolicy="no-referrer"
        draggable={false}
        onError={() => setBroken(true)}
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

type FigureProps = {
  images: ReportImageItem[];
  onChange?: (images: ReportImageItem[]) => void;
  onPair?: () => void;
  onSplit?: () => void;
  onMove?: (direction: "up" | "down") => void;
};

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
}: FigureProps) {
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
            key={index}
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
              <ReportPicture
                key={layout.fileId}
                fileId={layout.fileId}
                caption={caption}
              />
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
                    if (e.key === "Enter") {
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

export function ReportConclusion({
  reportId,
  content,
  className,
  sources,
}: {
  sources?: Pick<ReportImages, "sourceIds" | "openSource">;
  reportId: string;
  content: string;
  className?: string;
}) {
  const lines = content.split(/\r\n?|\n/);
  const parts = [];
  let at = 0;
  function addText(end: number) {
    const text = lines.slice(at, end).join("\n");
    if (text.trim())
      parts.push(
        <Markdown
          richText
          hideImages
          key={"text-" + at}
          content={text}
          className={className}
        />,
      );
  }
  for (const { images, start, end } of reportImageBlocks(content)) {
    addText(start);
    parts.push(<ReportImageFigure key={start} images={images} />);
    at = end;
  }
  addText(lines.length);
  return (
    <ReportImageContext.Provider value={{ reportId, ...sources }}>
      {parts}
    </ReportImageContext.Provider>
  );
}
