import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Columns2,
  Rows2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Toggle } from "@/components/ui/toggle";
import { TooltipComponent } from "@/components/ui/tooltip";

import { ReportPicture } from "@/components/Common/ReportPicture";

import type { ReportImageItem, ReportImageLayout } from "@/Utils/reportImage";

interface ReportImageFigureProps {
  images: ReportImageItem[];
  onChange?: (images: ReportImageItem[]) => void;
  onFocusEditor?: () => void;
  onPair?: () => void;
  onSplit?: () => void;
  onMove?: (direction: "up" | "down") => void;
}

const WIDTH_CLASSES: Record<ReportImageLayout["width"], string> = {
  25: "w-1/4",
  50: "w-1/2",
  75: "w-3/4",
  100: "w-full",
};

const ALIGNMENT_OPTIONS = [
  ["left", AlignLeft],
  ["center", AlignCenter],
  ["right", AlignRight],
] as const;

const MOVE_OPTIONS = [
  ["up", ArrowUp],
  ["down", ArrowDown],
] as const;

// Same sizes as the editor toolbar: 44px touch targets below md, compact above.
const ICON_CONTROL = "max-md:size-11";
const LABEL_CONTROL = "max-md:h-11";

interface CaptionInputProps {
  caption: string;
  paired: boolean;
  onCommit: (caption: string) => void;
  onFocusEditor?: () => void;
}

function CaptionInput({
  caption,
  paired,
  onCommit,
  onFocusEditor,
}: CaptionInputProps) {
  const { t } = useTranslation();
  // Let the textarea own the caret and IME composition until blur. A single
  // Lexical update then records the entire caption edit as one undo step.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Textarea
      className="mt-2 min-h-8 resize-none bg-background py-1.5 text-center text-sm"
      rows={paired ? 2 : 1}
      maxLength={240}
      value={draft ?? caption}
      aria-label={t("report_image_caption")}
      placeholder={t("report_image_caption")}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== caption) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          setDraft(null);
        } else if (event.key === "Enter") {
          event.preventDefault();
          onFocusEditor?.();
        }
      }}
    />
  );
}

export function ReportImageFigure({
  images,
  onChange,
  onFocusEditor,
  onPair,
  onSplit,
  onMove,
}: ReportImageFigureProps) {
  const { t } = useTranslation();
  const paired = images.length === 2;
  const { width, align } = images[0].layout;
  const removeButton = (index: number) => {
    const label = !paired
      ? t("report_image_remove")
      : index === 0
        ? t("report_image_remove_left")
        : t("report_image_remove_right");
    return (
      <TooltipComponent content={label}>
        <Button
          type="button"
          variant={paired ? "outline" : "ghost"}
          size="icon-xs"
          className={cn(ICON_CONTROL, paired && "absolute end-1 top-1")}
          onClick={() => onChange?.(images.filter((_, i) => i !== index))}
          aria-label={label}
        >
          <X aria-hidden="true" />
        </Button>
      </TooltipComponent>
    );
  };
  const changeLayout = (next: Partial<ReportImageLayout>) =>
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
            {/* Left and right are the stored, printed alignment, not a
                reading direction, so they stay physical. */}
            <figure
              className={cn(
                "my-0!",
                paired ? "w-full" : WIDTH_CLASSES[width],
                paired || align === "center"
                  ? "mx-auto!"
                  : align === "right"
                    ? "mr-0! ml-auto!"
                    : "mr-auto! ml-0!",
              )}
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
                <CaptionInput
                  caption={caption}
                  paired={paired}
                  onFocusEditor={onFocusEditor}
                  onCommit={(next) =>
                    onChange(
                      images.map((item, i) =>
                        i === index ? { ...item, caption: next } : item,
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
          aria-label={t("report_image_format")}
        >
          {paired ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className={LABEL_CONTROL}
                onClick={() => onChange([images[1], images[0]])}
              >
                <ArrowLeftRight data-icon="inline-start" aria-hidden="true" />
                {t("report_image_swap")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className={LABEL_CONTROL}
                onClick={onSplit}
              >
                <Rows2 data-icon="inline-start" aria-hidden="true" />
                {t("report_image_split")}
              </Button>
            </>
          ) : (
            <>
              {onPair && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className={LABEL_CONTROL}
                  onClick={onPair}
                >
                  <Columns2 data-icon="inline-start" aria-hidden="true" />
                  {t("report_image_pair")}
                </Button>
              )}
              {([25, 50, 75, 100] as const).map((size) => (
                <Toggle
                  key={size}
                  size="sm"
                  className={cn(LABEL_CONTROL, "text-xs tabular-nums")}
                  pressed={width === size}
                  onPressedChange={() => changeLayout({ width: size })}
                >
                  {size}%
                </Toggle>
              ))}
              <Separator orientation="vertical" className="mx-1 h-4" />
              {ALIGNMENT_OPTIONS.map(([value, Icon]) => {
                const label = t(`report_image_${value}`);
                return (
                  <TooltipComponent key={value} content={label}>
                    <Toggle
                      size="sm"
                      className={cn(ICON_CONTROL, "max-md:min-w-11")}
                      aria-label={label}
                      pressed={align === value}
                      onPressedChange={() => changeLayout({ align: value })}
                    >
                      <Icon aria-hidden="true" />
                    </Toggle>
                  </TooltipComponent>
                );
              })}
            </>
          )}
          <Separator orientation="vertical" className="mx-1 h-4" />
          {MOVE_OPTIONS.map(([direction, Icon]) => {
            const label = paired
              ? t(`report_image_row_${direction}`)
              : t(`report_image_${direction}`);
            return (
              <TooltipComponent key={direction} content={label}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className={ICON_CONTROL}
                  aria-label={label}
                  onClick={() => onMove?.(direction)}
                >
                  <Icon aria-hidden="true" />
                </Button>
              </TooltipComponent>
            );
          })}
          {!paired && removeButton(0)}
        </div>
      )}
    </div>
  );
}
