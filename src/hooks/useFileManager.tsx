import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { FileArchiveForm } from "@/components/Files/FileViewer/FileArchiveForm";
import { FileRenameForm } from "@/components/Files/FileViewer/FileRenameForm";
import { FileViewer } from "@/components/Files/FileViewer/FileViewer";
import { getFullFileName } from "@/components/Files/FileViewer/fileActions";
import { getFileKind } from "@/components/Files/FileViewer/fileKind";
import { ViewerUrlQuery } from "@/components/Files/FileViewer/types";

import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { FILE_EXTENSIONS, FileReadMinimal } from "@/types/files/file";
import fileApi from "@/types/files/fileApi";

export interface FileManagerOptions {
  type: string;
  uploadedFiles?: FileReadMinimal[];
  /** Names the files in the viewer's filmstrip, such as "Files". */
  title?: string;
  /** Lets the viewer rename and archive files. */
  canEdit?: boolean;
}
export interface FileManagerResult {
  viewFile: (file: FileReadMinimal, associating_id: string) => void;
  archiveFile: (
    file: FileReadMinimal,
    associating_id: string,
    skipPrompt?: { reason: string },
  ) => void;
  editFile: (file: FileReadMinimal, associating_id: string) => void;
  Dialogues: React.ReactNode;
  isPreviewable: (file: FileReadMinimal) => boolean;
  getFileType: (
    file: FileReadMinimal,
  ) => keyof typeof FILE_EXTENSIONS | "UNKNOWN";
  downloadFile: (
    file: FileReadMinimal,
    associating_id: string,
  ) => Promise<void>;
  /** The query for a file's signed URL, shared with the viewer's cache. */
  getUrlQuery: (file: FileReadMinimal) => ViewerUrlQuery;
  type: string;
}

type FileWithContext = FileReadMinimal & { associating_id: string };

export default function useFileManager(
  options: FileManagerOptions,
): FileManagerResult {
  const { type: fileType, uploadedFiles, title, canEdit = false } = options;

  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [viewing, setViewing] = useState<FileWithContext | null>(null);
  // Whether the open file came from `uploadedFiles`. Fixed when it opens, so
  // archiving it (which drops it from an "Active" list) keeps the filmstrip.
  const [viewingFromList, setViewingFromList] = useState(false);
  const [archiving, setArchiving] = useState<FileWithContext | null>(null);
  const [renaming, setRenaming] = useState<FileWithContext | null>(null);

  const retrieveUpload = async (
    file: FileReadMinimal,
    associating_id: string,
  ) => {
    return queryClient.query({
      queryKey: ["file", fileType, associating_id, file.id],
      queryFn: query(fileApi.get, {
        queryParams: {
          file_type: fileType,
          associating_id,
        },
        pathParams: { fileId: file.id || "" },
      }),
    });
  };

  const getUrlQuery = useCallback(
    (file: FileReadMinimal): ViewerUrlQuery => {
      const associating_id = file.associating_id || viewing?.associating_id;
      return {
        queryKey: ["file-url", fileType, associating_id, file.id],
        queryFn: async () => {
          // The viewer shows its own error, so no toast; an expired session
          // still goes to the session-expired page.
          const data = await query(fileApi.get, {
            queryParams: { file_type: fileType, associating_id },
            pathParams: { fileId: file.id },
            silent: (res) => res.status !== 401,
          })({ signal: new AbortController().signal });
          return data.read_signed_url;
        },
      };
    },
    [fileType, viewing?.associating_id],
  );

  const viewFile = (file: FileReadMinimal, associating_id: string) => {
    setViewing({ ...file, associating_id });
    setViewingFromList(!!uploadedFiles?.some(({ id }) => id === file.id));
  };

  const { mutateAsync: archiveUpload } = useMutation({
    mutationFn: (body: {
      id: string;
      archive_reason: string;
      associating_id: string;
    }) =>
      mutate(fileApi.archive, {
        pathParams: { fileId: body.id },
      })({ archive_reason: body.archive_reason }),
    onSuccess: (_, body) => {
      toast.success(t("file_archived_successfully"));
      queryClient.invalidateQueries({
        queryKey: ["files", fileType, body.associating_id],
      });
    },
  });

  const archive = (file: FileWithContext, reason: string) =>
    archiveUpload({
      id: file.id,
      archive_reason: reason,
      associating_id: file.associating_id,
    });

  const archiveFile = (
    file: FileReadMinimal,
    associating_id: string,
    skipPrompt?: { reason: string },
  ) => {
    if (skipPrompt) {
      archive({ ...file, associating_id }, skipPrompt.reason);
      return;
    }
    setArchiving({ ...file, associating_id });
  };

  const { mutateAsync: editUpload } = useMutation({
    mutationFn: (data: { id: string; name: string }) =>
      mutate(fileApi.update, {
        pathParams: { fileId: data.id },
      })(data),
    onSuccess: (data) => {
      toast.success(t("file_name_changed_successfully"));
      queryClient.invalidateQueries({
        queryKey: ["files", fileType, data.associating_id],
      });
    },
  });

  const editFile = (file: FileReadMinimal, associating_id: string) => {
    setRenaming({ ...file, associating_id });
  };

  const viewerFiles =
    viewing && viewingFromList && uploadedFiles
      ? uploadedFiles
      : viewing
        ? [viewing]
        : [];

  const Dialogues = (
    <>
      <FileViewer
        open={!!viewing}
        onClose={() => setViewing(null)}
        files={viewerFiles}
        fileId={viewing?.id}
        urlQuery={getUrlQuery}
        title={title}
        onRename={
          canEdit
            ? (file, name) => editUpload({ id: file.id, name })
            : undefined
        }
        onArchive={
          canEdit
            ? (file, reason) =>
                archive(
                  {
                    ...file,
                    associating_id:
                      file.associating_id || viewing?.associating_id || "",
                  },
                  reason,
                )
            : undefined
        }
      />
      <Dialog
        open={!!archiving}
        onOpenChange={(open) => !open && setArchiving(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("archive_file")}</DialogTitle>
          </DialogHeader>
          {archiving && (
            <FileArchiveForm
              fileName={getFullFileName(archiving)}
              onSubmit={async (reason) => {
                await archive(archiving, reason);
                setArchiving(null);
              }}
              onCancel={() => setArchiving(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!renaming}
        onOpenChange={(open) => !open && setRenaming(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("rename_file")}</DialogTitle>
          </DialogHeader>
          {renaming && (
            <FileRenameForm
              name={renaming.name}
              extension={renaming.extension}
              onSubmit={async (name) => {
                await editUpload({ id: renaming.id, name });
                setRenaming(null);
              }}
              onCancel={() => setRenaming(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );

  const isPreviewable = (file: FileReadMinimal) =>
    getFileKind(file.extension, file.mime_type) !== "other";

  const getFileType: (
    f: FileReadMinimal,
  ) => keyof typeof FILE_EXTENSIONS | "UNKNOWN" = (file: FileReadMinimal) => {
    if (!file.extension) return "UNKNOWN";
    const ftype = (
      Object.keys(FILE_EXTENSIONS) as (keyof typeof FILE_EXTENSIONS)[]
    ).find((type) =>
      FILE_EXTENSIONS[type].includes((file.extension?.slice(1) || "") as never),
    );
    return ftype || "UNKNOWN";
  };

  const downloadFile = async (
    file: FileReadMinimal,
    associating_id: string,
  ) => {
    try {
      if (!file.id) return;
      toast.success(t("file_download_started"));
      const fileData = await retrieveUpload(file, associating_id);
      const response = await fetch(fileData?.read_signed_url || "");
      if (!response.ok) throw new Error("Network response was not ok.");

      const data = await response.blob();
      const blobUrl = window.URL.createObjectURL(data);

      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = getFullFileName(file) || "file";
      document.body.appendChild(a);
      a.click();

      // Clean up
      window.URL.revokeObjectURL(blobUrl);
      document.body.removeChild(a);
      toast.success(t("file_download_completed"));
    } catch {
      toast.error(t("file_download_failed"));
    }
  };

  return {
    viewFile,
    archiveFile,
    editFile,
    Dialogues,
    isPreviewable,
    getFileType,
    downloadFile,
    getUrlQuery,
    type: fileType,
  };
}
