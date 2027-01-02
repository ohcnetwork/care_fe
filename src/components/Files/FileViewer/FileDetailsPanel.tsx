import { Archive, Download, Keyboard, Pencil, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

import { Avatar } from "@/components/Common/Avatar";
import { getFullFileName } from "@/components/Files/FileViewer/fileActions";
import { FileArchiveForm } from "@/components/Files/FileViewer/FileArchiveForm";
import {
  FileKind,
  normalizeExtension,
} from "@/components/Files/FileViewer/fileKind";
import { FileRenameForm } from "@/components/Files/FileViewer/FileRenameForm";
import { ViewerFile } from "@/components/Files/FileViewer/types";

import { formatDateTime, formatName, relativeTime } from "@/Utils/utils";

export type DetailsPanelMode = "details" | "rename" | "archive";

/**
 * Who added a file, when and why it was archived, and the actions that change
 * it. On phones it is a bottom sheet; on wider screens a side panel.
 */
export function FileDetailsPanel({
  file,
  kind,
  mode,
  onModeChange,
  onRename,
  onArchive,
  onDownload,
  onShowShortcuts,
  onClose,
  className,
}: {
  file: ViewerFile;
  kind: FileKind;
  mode: DetailsPanelMode;
  onModeChange: (mode: DetailsPanelMode) => void;
  onRename?: (name: string) => Promise<unknown>;
  onArchive?: (reason: string) => Promise<unknown>;
  onDownload: () => void;
  onShowShortcuts: () => void;
  onClose: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const extension = normalizeExtension(file.extension);
  const canRename = !!onRename && !file.is_archived;
  const canArchive = !!onArchive && !file.is_archived;
  const category =
    file.file_category && file.file_category !== "unspecified"
      ? t(`file_category__${file.file_category}`)
      : null;

  const title = {
    details: t("details"),
    rename: t("rename_file"),
    archive: t("archive_file"),
  }[mode];

  return (
    <aside
      aria-label={title}
      className={cn("flex min-h-0 flex-col bg-background", className)}
    >
      <div className="flex justify-center pt-2 md:hidden">
        <span aria-hidden className="h-1 w-10 rounded-full bg-strong-border" />
      </div>
      <div className="flex items-center justify-between gap-2 py-2 pr-2 pl-4 md:pt-3">
        <h2 className="text-base font-semibold">{title}</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("hide_details")}
          onClick={onClose}
        >
          <X />
        </Button>
      </div>

      {mode === "rename" && onRename && (
        <div className="px-4 pt-1 pb-4">
          <FileRenameForm
            name={file.name}
            extension={file.extension}
            onSubmit={onRename}
            onCancel={() => onModeChange("details")}
          />
        </div>
      )}

      {mode === "archive" && onArchive && (
        <FileArchiveForm
          fileName={getFullFileName(file)}
          onSubmit={onArchive}
          onCancel={() => onModeChange("details")}
          className="min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-4"
          actionsClassName="mt-auto"
        />
      )}

      {mode === "details" && (
        <>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pt-1 pb-4">
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-soft-foreground">
                {t("file_name")}
              </span>
              <div className="flex items-start gap-1">
                <p className="flex-1 text-[15px] leading-snug font-semibold break-words">
                  {file.name}
                  {extension && (
                    <span className="font-medium text-soft-foreground">
                      .{extension}
                    </span>
                  )}
                </p>
                {canRename && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="-mt-1 text-muted-foreground"
                    aria-label={t("rename_file")}
                    onClick={() => onModeChange("rename")}
                  >
                    <Pencil />
                  </Button>
                )}
              </div>
            </div>

            <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-3.5 text-sm">
              <dt className="text-soft-foreground">{t("file_type")}</dt>
              <dd>
                {t(`file_kind__${kind}`)}
                {extension &&
                  extension.toUpperCase() !== t(`file_kind__${kind}`) &&
                  ` · ${extension.toUpperCase()}`}
              </dd>
              {category && (
                <>
                  <dt className="text-soft-foreground">{t("category")}</dt>
                  <dd>{category}</dd>
                </>
              )}
              {file.uploaded_by && (
                <>
                  <dt className="text-soft-foreground">{t("uploaded_by")}</dt>
                  <dd className="flex min-w-0 items-center gap-2">
                    <Avatar
                      name={formatName(file.uploaded_by)}
                      imageUrl={file.uploaded_by.profile_picture_url}
                      className="size-6 shrink-0 text-[10px]"
                    />
                    <span className="truncate">
                      {formatName(file.uploaded_by)}
                    </span>
                  </dd>
                </>
              )}
              {file.created_date && (
                <>
                  <dt className="text-soft-foreground">{t("uploaded_on")}</dt>
                  <dd className="flex flex-col">
                    <span>
                      {formatDateTime(
                        file.created_date,
                        "DD MMM YYYY, hh:mm A",
                      )}
                    </span>
                    <span className="text-soft-foreground">
                      {relativeTime(file.created_date)}
                    </span>
                  </dd>
                </>
              )}
            </dl>

            {file.is_archived && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Archive className="size-4" />
                  {t("archived")}
                </p>
                {file.archive_reason && (
                  <p className="break-words">“{file.archive_reason}”</p>
                )}
                <p className="text-amber-800 dark:text-amber-300">
                  {[
                    file.archived_by && formatName(file.archived_by),
                    file.archived_datetime &&
                      formatDateTime(
                        file.archived_datetime,
                        "DD MMM YYYY, hh:mm A",
                      ),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={onShowShortcuts}
              className="mt-auto hidden items-center gap-2 self-start rounded-sm text-sm text-muted-foreground outline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring md:flex"
            >
              <Keyboard className="size-4" />
              {t("keyboard_shortcuts")}
              <Kbd>?</Kbd>
            </button>
          </div>

          <div
            className={cn(
              "flex gap-2 border-t px-4 pt-3 pb-4 *:flex-1",
              !canArchive && "md:hidden",
            )}
          >
            <Button
              variant="outline"
              className="md:hidden"
              onClick={onDownload}
            >
              <Download />
              {t("download")}
            </Button>
            {canArchive && (
              <Button
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => onModeChange("archive")}
              >
                <Archive />
                {t("archive")}
              </Button>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
