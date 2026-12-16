import { useQuery } from "@tanstack/react-query";
import { ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { useInView } from "react-intersection-observer";

import { cn } from "@/lib/utils";

import { ArchivedBadge } from "@/components/Files/ArchivedBadge";
import { getFullFileName } from "@/components/Files/FileViewer/fileActions";
import {
  FILE_KIND_STYLES,
  getFileKind,
  normalizeExtension,
} from "@/components/Files/FileViewer/fileKind";
import {
  VIEWER_URL_STALE_TIME,
  ViewerUrlQuery,
} from "@/components/Files/FileViewer/types";

import { formatDateTime, formatName } from "@/Utils/utils";
import { FileReadMinimal } from "@/types/files/file";

/**
 * A file as a card. Images load a thumbnail once the card scrolls into view;
 * other types show their icon, so the grid fetches only what it shows.
 */
export function FileGridCard({
  file,
  urlQuery,
  onOpen,
  actions,
}: {
  file: FileReadMinimal;
  urlQuery: ViewerUrlQuery;
  onOpen: () => void;
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const kind = getFileKind(file.extension, file.mime_type);
  const extension = normalizeExtension(file.extension);
  const { icon: Icon, className: tone } = FILE_KIND_STYLES[kind];
  const { ref, inView } = useInView({ triggerOnce: true, rootMargin: "200px" });
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const { data: url } = useQuery({
    ...urlQuery,
    enabled: inView && kind === "image",
    staleTime: VIEWER_URL_STALE_TIME,
  });
  const showThumbnail = kind === "image" && url && !thumbnailFailed;

  return (
    <li
      ref={ref}
      className="relative flex flex-col overflow-hidden rounded-xl border bg-background transition-[border-color,box-shadow] hover:border-stronger-border hover:shadow-md"
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={t("open_file", { name: getFullFileName(file) })}
        className="absolute inset-0 z-1 rounded-xl outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-ring"
      />
      <div
        className={cn(
          "flex h-36 items-center justify-center overflow-hidden border-b [&_svg]:size-9 [&_svg]:stroke-[1.5]",
          showThumbnail ? "bg-neutral-950" : tone,
          file.is_archived && "opacity-60",
        )}
      >
        {showThumbnail ? (
          <img
            src={url}
            alt=""
            loading="lazy"
            draggable={false}
            onError={() => setThumbnailFailed(true)}
            className="size-full object-cover"
          />
        ) : (
          <Icon aria-hidden />
        )}
      </div>
      <div className="flex items-start gap-1 py-2.5 pr-1.5 pl-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium" title={getFullFileName(file)}>
            {file.name}
            {extension && (
              <span className="font-normal text-soft-foreground">
                .{extension}
              </span>
            )}
          </p>
          <p className="truncate text-xs text-soft-foreground">
            {[
              file.uploaded_by && formatName(file.uploaded_by),
              formatDateTime(file.created_date, "DD MMM, hh:mm A"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {file.is_archived && (
            <ArchivedBadge
              className="relative z-2 mt-1.5"
              reason={file.archive_reason}
              archivedBy={file.archived_by}
              archivedAt={file.archived_datetime}
            />
          )}
        </div>
        {actions && <div className="relative z-2 shrink-0">{actions}</div>}
      </div>
    </li>
  );
}
