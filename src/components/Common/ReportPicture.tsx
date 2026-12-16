import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageOff, ScanSearch } from "lucide-react";
import { useContext } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";

import {
  ReportImageContext,
  type ReportImages,
} from "@/components/Common/reportImageContext";
import { reportImageQuery } from "@/components/Common/reportImageQuery";

import { isReportImage } from "@/Utils/reportImage";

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
    // A span, not Skeleton's div: thumbnails render inside a button.
    return (
      <span
        role="status"
        className="block h-16 animate-pulse rounded-md bg-muted"
      >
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
            {t("report_image_unavailable")}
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
        alt={caption || t("report_image_alt")}
        referrerPolicy="no-referrer"
        draggable={false}
        onError={() => client.setQueryData(picture.queryKey, null)}
        className={cn(
          "m-0! block w-full rounded-md bg-muted-background object-contain",
          thumbnail ? "h-24" : "h-auto",
        )}
      />
      {!thumbnail && sourceIds?.includes(fileId) && openSource && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="mx-auto mt-1 flex max-md:h-11"
          onClick={() => openSource(fileId)}
        >
          <ScanSearch data-icon="inline-start" aria-hidden="true" />
          {t("report_image_source")}
        </Button>
      )}
    </>
  );
}
