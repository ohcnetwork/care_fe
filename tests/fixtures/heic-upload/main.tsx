import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import AvatarEditModal from "@/components/Common/AvatarEditModal";
import FilePreviewDialog from "@/components/Common/FilePreviewDialog";
import FileUploadDialog from "@/components/Files/FileUploadDialog";
import { Toaster } from "sonner";

import useFileUpload from "@/hooks/useFileUpload";
import { BACKEND_ALLOWED_EXTENSIONS, FileType } from "@/types/files/file";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en",
  resources: { en: { translation: en } },
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false },
    mutations: { retry: false },
  },
});

interface UploadedAvatarMeta {
  name: string;
  type: string;
  size: number;
  isJpegHeader: boolean;
}

function Fixture() {
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [uploadedAvatar, setUploadedAvatar] =
    useState<UploadedAvatarMeta | null>(null);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const fileUpload = useFileUpload({
    type: FileType.PATIENT,
    multiple: true,
    allowedExtensions: BACKEND_ALLOWED_EXTENSIONS,
    allowNameFallback: false,
    compress: false,
  });

  useEffect(() => {
    const timeline = (
      window as Window & {
        __uploadTimeline?: { converting: boolean; fileCount: number }[];
      }
    ).__uploadTimeline;
    timeline?.push({
      converting: Boolean(fileUpload.converting),
      fileCount: fileUpload.files.length,
    });
  }, [fileUpload.converting, fileUpload.files.length]);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => setAvatarOpen(true)}>
          Open Avatar Modal
        </button>
        <button type="button" onClick={() => setUploadDialogOpen(true)}>
          Open File Upload Dialog
        </button>
        <button type="button" onClick={() => setPreviewOpen(true)}>
          Open HEIC Preview
        </button>
      </div>

      <output aria-label="Uploaded Avatar">
        {uploadedAvatar ? JSON.stringify(uploadedAvatar) : ""}
      </output>

      <output aria-label="Selected Upload Files">
        {JSON.stringify(
          fileUpload.files.map((file) => ({
            name: file.name,
            type: file.type,
            size: file.size,
          })),
        )}
      </output>

      <fileUpload.Input data-testid="standalone-upload-input" />

      <AvatarEditModal
        title="Edit Avatar"
        open={avatarOpen}
        onOpenChange={setAvatarOpen}
        aspectRatio={1}
        handleUpload={async (file, onSuccess) => {
          const header = new Uint8Array(await file.slice(0, 3).arrayBuffer());
          const isJpegHeader =
            header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
          setUploadedAvatar({
            name: file.name,
            type: file.type,
            size: file.size,
            isJpegHeader,
          });
          onSuccess();
        }}
        handleDelete={async (onSuccess) => {
          onSuccess();
        }}
      />

      <FileUploadDialog
        open={uploadDialogOpen}
        onOpenChange={setUploadDialogOpen}
        fileUpload={fileUpload}
        associatingId="patient-1"
        type="patient"
      />

      <FilePreviewDialog
        show={previewOpen}
        onClose={() => setPreviewOpen(false)}
        file_state={{
          open: previewOpen,
          isImage: true,
          name: "sample-photo",
          extension: "heic",
          isZoomInDisabled: false,
          isZoomOutDisabled: false,
        }}
        fileUrl="/__heic-test/sample.heic"
        currentIndex={0}
      />

      <Toaster />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <I18nextProvider i18n={i18next}>
      <Fixture />
    </I18nextProvider>
  </QueryClientProvider>,
);
