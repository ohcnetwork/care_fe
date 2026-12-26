import { useTranslation } from "react-i18next";

import { FileActionsMenu } from "@/components/Files/FileActionsMenu";
import { FileListItem } from "@/components/Files/FileListItem";

import useFileManager from "@/hooks/useFileManager";

import { FileReadMinimal } from "@/types/files/file";

interface FileListTableProps {
  files: FileReadMinimal[];
  type: "diagnostic_report" | "patient" | "encounter";
  associatingId: string;
  canEdit?: boolean;
}

/** Files attached to a record, such as a diagnostic report's scans. */
export function FileListTable({
  files,
  type,
  associatingId,
  canEdit = false,
}: FileListTableProps) {
  const { t } = useTranslation();

  const fileManager = useFileManager({
    type,
    uploadedFiles: files.map((file) => ({
      ...file,
      associating_id: associatingId,
    })),
    title: t("attachments"),
    canEdit,
  });

  return (
    <div>
      {files.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {files.map((file) => {
            const editable = canEdit && !file.is_archived;
            return (
              <FileListItem
                key={file.id}
                file={file}
                className="border bg-background hover:border-stronger-border hover:bg-background"
                onOpen={() => fileManager.viewFile(file, associatingId)}
                actions={
                  <FileActionsMenu
                    label={t("actions")}
                    onDownload={() =>
                      fileManager.downloadFile(file, associatingId)
                    }
                    onRename={
                      editable
                        ? () => fileManager.editFile(file, associatingId)
                        : undefined
                    }
                    onArchive={
                      editable
                        ? () => fileManager.archiveFile(file, associatingId)
                        : undefined
                    }
                  />
                }
              />
            );
          })}
        </ul>
      ) : (
        <div className="py-4 text-center text-muted-foreground">
          {t("no_files_found")}
        </div>
      )}
      {fileManager.Dialogues}
    </div>
  );
}
