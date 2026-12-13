import { Toolbar } from "@base-ui/react/toolbar";
import { activeEditor$, readOnly$ } from "@mdxeditor/editor";
import { useCellValue } from "@mdxeditor/gurx";
import {
  $getSelection,
  $isRangeSelection,
  $setSelection,
  type RangeSelection,
} from "lexical";
import { ImagePlus } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { ReportImageContext } from "@/components/Common/reportImageContext";
import { ReportPicture } from "@/components/Common/ReportImageFigure";
import { $insertReportImage } from "@/components/Common/ReportImagePlugin";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { isReportImage } from "@/Utils/reportImage";

// The small and wide toolbars coexist in the DOM, so insert exactly once.
export function useIncomingReportImage() {
  const editor = useCellValue(activeEditor$);
  const context = useContext(ReportImageContext);
  const inserted = useRef<string | null>(null);
  useEffect(() => {
    const incoming = context?.incoming;
    if (
      !editor?.isEditable() ||
      !incoming ||
      incoming.reportId !== context?.reportId ||
      inserted.current === incoming.id ||
      !context.files?.some(
        (file) =>
          file.id === incoming.id && isReportImage(file, incoming.reportId),
      )
    )
      return;
    inserted.current = incoming.id;
    editor.update(
      () =>
        $insertReportImage(incoming.id, incoming.caption, {
          heading: incoming.heading,
        }),
      {
        discrete: true,
      },
    );
    context.acknowledge?.();
  }, [context, editor]);
}

export function ReportImagePicker({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const editor = useCellValue(activeEditor$);
  const context = useContext(ReportImageContext);
  const readOnly = useCellValue(readOnly$);
  const [open, setOpen] = useState(false);
  const caret = useRef<RangeSelection | null>(null);
  if (!context?.files || readOnly) return null;
  const files = context.files.filter((file) =>
    isReportImage(file, context.reportId),
  );
  // Preserve the single-row editing controls on phones with no images.
  if (compact && !files.length) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Toolbar.Button
            render={<Button variant="ghost" size="sm" type="button" />}
          />
        }
        className={
          compact ? "size-11 min-w-11 p-0" : "h-8 gap-1.5 px-2 text-sm"
        }
        aria-label={t("report_image.insert")}
        onMouseDown={(e) => {
          e.preventDefault();
          editor?.getEditorState().read(() => {
            const selection = $getSelection();
            caret.current = $isRangeSelection(selection)
              ? selection.clone()
              : null;
          });
        }}
      >
        <ImagePlus className="size-4" />
        {!compact && t("report_image.insert")}
        {!compact && files.length > 0 && (
          <span className="rounded bg-primary-100 px-1.5 text-xs text-primary-900">
            {files.length}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        finalFocus={false}
        className="w-[min(24rem,90vw)] p-3"
      >
        <h4 className="mb-2 text-sm font-semibold">
          {t("report_image.saved")}
        </h4>
        {!files.length ? (
          <p className="text-sm text-muted-foreground">
            {t("report_image.empty")}
          </p>
        ) : (
          <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto">
            {files.map((file) => (
              <button
                key={file.id}
                type="button"
                disabled={!editor}
                aria-label={file.name}
                title={file.name}
                className="min-w-0 rounded-md border border-border p-1 text-left hover:border-primary-500 focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  if (!editor || !editor.isEditable()) return;
                  const range = caret.current;
                  caret.current = null;
                  setOpen(false);
                  editor.update(
                    () => {
                      if (range) $setSelection(range);
                      $insertReportImage(file.id, file.name);
                    },
                    {
                      discrete: true,
                      onUpdate: () =>
                        editor.getRootElement()?.focus({ preventScroll: true }),
                    },
                  );
                }}
              >
                <ReportPicture fileId={file.id} caption={file.name} thumbnail />
                <span className="mt-1 block truncate px-1 text-xs font-medium">
                  {file.name}
                </span>
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
