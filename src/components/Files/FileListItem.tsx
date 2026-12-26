import { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";

import { Avatar } from "@/components/Common/Avatar";
import { ArchivedBadge } from "@/components/Files/ArchivedBadge";
import { getFullFileName } from "@/components/Files/FileViewer/fileActions";
import {
  getFileKind,
  normalizeExtension,
} from "@/components/Files/FileViewer/fileKind";
import { FileTypeIcon } from "@/components/Files/FileViewer/FileTypeIcon";

import { FileReadMinimal } from "@/types/files/file";
import { formatDateTime, formatName } from "@/Utils/utils";

/**
 * A file in a list. The whole row opens it in the viewer. With `columns`,
 * wide screens show who uploaded it and when in columns of their own.
 */
export function FileListItem({
  file,
  onOpen,
  actions,
  columns = false,
  dateFormat = "DD MMM YYYY",
  className,
}: {
  file: FileReadMinimal;
  onOpen: () => void;
  actions?: ReactNode;
  columns?: boolean;
  dateFormat?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const kind = getFileKind(file.extension, file.mime_type);
  const extension = normalizeExtension(file.extension);
  const uploader = file.uploaded_by ? formatName(file.uploaded_by) : "";
  const date = formatDateTime(file.created_date, dateFormat);
  const category =
    file.file_category && file.file_category !== "unspecified"
      ? t(`file_category__${file.file_category}`)
      : null;

  return (
    <li
      className={cn(
        "relative flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-soft-background md:gap-4",
        className,
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={t("open_file", { name: getFullFileName(file) })}
        className="absolute inset-0 z-1 rounded-lg outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-ring"
      />
      <FileTypeIcon
        kind={kind}
        size="lg"
        className={cn(file.is_archived && "opacity-60")}
      />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "truncate font-medium",
              file.is_archived && "text-muted-foreground",
            )}
            title={getFullFileName(file)}
          >
            {file.name}
            {extension && (
              <span className="font-normal text-soft-foreground">
                .{extension}
              </span>
            )}
          </span>
          {category && (
            <Badge variant="blue" size="sm" className="hidden sm:inline-flex">
              {category}
            </Badge>
          )}
          {file.is_archived && (
            <ArchivedBadge
              className="relative z-10"
              reason={file.archive_reason}
              archivedBy={file.archived_by}
              archivedAt={file.archived_datetime}
            />
          )}
        </div>
        <p className="mt-0.5 truncate text-[13px] text-soft-foreground">
          {t(`file_kind__${kind}`)}
          {uploader && (
            <span className={cn(columns && "lg:hidden")}> · {uploader}</span>
          )}
          <span className={cn(columns && "md:hidden")}> · {date}</span>
        </p>
      </div>
      {columns && uploader && file.uploaded_by && (
        <span className="hidden w-48 shrink-0 items-center gap-2 text-sm text-muted-foreground lg:flex">
          <Avatar
            name={uploader}
            imageUrl={file.uploaded_by.profile_picture_url}
            className="size-6 shrink-0 text-[10px]"
          />
          <span className="truncate">{uploader}</span>
        </span>
      )}
      {columns && (
        <span className="hidden w-24 shrink-0 text-right text-sm text-muted-foreground tabular-nums md:block">
          {date}
        </span>
      )}
      {actions && (
        <div className="relative z-10 flex shrink-0 items-center gap-0.5">
          {actions}
        </div>
      )}
    </li>
  );
}
