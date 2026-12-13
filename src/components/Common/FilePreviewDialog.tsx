import { lazy, ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ReactZoomPanPinchRef,
  TransformComponent,
  TransformWrapper,
} from "react-zoom-pan-pinch";
import { toast } from "sonner";
import useKeyboardShortcut from "use-keyboard-shortcut";

import { cn } from "@/lib/utils";

import CareIcon, { IconName } from "@/CAREUI/icons/CareIcon";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TooltipComponent } from "@/components/ui/tooltip";

import CircularProgress from "@/components/Common/CircularProgress";

import {
  FILE_EXTENSIONS,
  FileReadMinimal,
  getVideoMimeType,
} from "@/types/files/file";
import { convertHeicBlobToJpeg, HEIC_EXTENSIONS } from "@/Utils/heic";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import { Printer } from "lucide-react";

const PDFViewer = lazy(() => import("@/components/Common/PDFViewer"));
export interface StateInterface {
  open: boolean;
  isImage: boolean;
  name: string;
  extension: string;
  isZoomInDisabled: boolean;
  isZoomOutDisabled: boolean;
  id?: string;
  associating_id?: string;
}
type FilePreviewProps = {
  title?: ReactNode;
  description?: ReactNode;
  show: boolean;
  onClose: () => void;
  file_state: StateInterface;
  downloadURL?: string;
  fileUrl: string;
  className?: string;
  titleAction?: ReactNode;
  fixedWidth?: boolean;
  uploadedFiles?: FileReadMinimal[];
  loadFile?: (file: FileReadMinimal, associating_id: string) => void;
  currentIndex: number;
};
const previewExtensions = [
  ".html",
  ".htm",
  ".pdf",
  ".mp4",
  ".webm",
  ".avi",
  ".mov",
  ".mkv",
  ".flv",
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
];

function getRotationClass(rotation: number) {
  const normalizedRotation = rotation % 360;
  switch (normalizedRotation) {
    case 90:
      return "rotate-90";
    case 180:
      return "rotate-180";
    case 270:
      return "-rotate-90";
    default:
      return "";
  }
}

export default function FilePreviewDialog(props: FilePreviewProps) {
  const {
    show,
    onClose,
    file_state,
    downloadURL,
    fileUrl,
    uploadedFiles,
    loadFile,
    currentIndex,
  } = props;
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [rotation, setRotation] = useState<number>(0);
  const [numPages, setNumPages] = useState(1);
  const [index, setIndex] = useState<number>(currentIndex);
  const transformRef = useRef<ReactZoomPanPinchRef>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [parsedPdfUrl, setParsedPdfUrl] = useState<string | null>(null);
  const [convertedImage, setConvertedImage] = useState<{
    sourceUrl: string;
    objectUrl: string;
  } | null>(null);

  const normalizedExtension = file_state.extension
    .replace(/^\./, "")
    .toLowerCase();
  const isHeicImage =
    show &&
    file_state.isImage &&
    Boolean(fileUrl) &&
    (HEIC_EXTENSIONS as readonly string[]).includes(normalizedExtension);

  useEffect(() => {
    if (!isHeicImage) {
      return;
    }

    let active = true;
    let createdObjectUrl: string | null = null;

    void (async () => {
      try {
        const response = await fetch(fileUrl);
        if (!response.ok) {
          throw new Error("Failed to fetch HEIC image");
        }
        const blob = await response.blob();
        const convertedFile = await convertHeicBlobToJpeg(
          blob,
          `${file_state.name || "image"}.${normalizedExtension}`,
          { quality: 0.92 },
        );
        if (!active) {
          return;
        }
        createdObjectUrl = URL.createObjectURL(convertedFile);
        setConvertedImage({ sourceUrl: fileUrl, objectUrl: createdObjectUrl });
      } catch {
        if (active) {
          setConvertedImage({ sourceUrl: fileUrl, objectUrl: fileUrl });
        }
      }
    })();

    return () => {
      active = false;
      if (createdObjectUrl) {
        const revokedUrl = createdObjectUrl;
        URL.revokeObjectURL(revokedUrl);
        setConvertedImage((prev) =>
          prev?.objectUrl === revokedUrl ? null : prev,
        );
      }
    };
  }, [isHeicImage, fileUrl, file_state.name, normalizedExtension]);

  const resolvedImageUrl = isHeicImage
    ? convertedImage?.sourceUrl === fileUrl
      ? convertedImage.objectUrl
      : null
    : fileUrl;

  // Browser detection function
  const isSafari = () => {
    const userAgent = navigator.userAgent;
    return /Safari/.test(userAgent) && !/Chrome/.test(userAgent);
  };

  // Check if video should be skipped (MOV files in non-Safari browsers)
  const shouldSkipVideo = () => {
    return file_state.extension === "mov" && !isSafari();
  };

  useEffect(() => {
    if (uploadedFiles && show) {
      setIndex(currentIndex);
    }
  }, [uploadedFiles, show, currentIndex]);

  useEffect(() => {
    if (transformRef.current && show) {
      transformRef.current.resetTransform();
    }
  }, [index, show]);

  const handleZoomIn = () => {
    if (transformRef.current) {
      transformRef.current.zoomIn(0.5);
    }
  };

  const handleZoomOut = () => {
    if (transformRef.current) {
      transformRef.current.zoomOut(0.5);
    }
  };

  const handleRotate = (angle: number) => {
    setRotation((prev) => {
      const newRotation = (prev + angle + 360) % 360;
      return newRotation;
    });
  };

  const fileName = file_state?.name
    ? file_state.name + "." + file_state.extension
    : "";

  const fileNameTooltip =
    fileName.length > 30 ? fileName.slice(0, 30) + "..." : fileName;

  const isVideo = (FILE_EXTENSIONS.VIDEO as unknown as string[]).includes(
    file_state.extension,
  );

  // Print only files rendered by the PDF viewer that pdf.js parsed.
  const canPrint =
    !file_state.isImage &&
    file_state.extension === "pdf" &&
    parsedPdfUrl === fileUrl;

  const handleNext = (newIndex: number) => {
    if (
      !uploadedFiles?.length ||
      !loadFile ||
      newIndex < 0 ||
      newIndex >= uploadedFiles.length
    ) {
      return;
    }
    const nextFile = uploadedFiles[newIndex];
    if (!nextFile?.id) return;
    const associating_id = nextFile.associating_id || "";
    loadFile(nextFile, associating_id);
    setIndex(newIndex);
  };

  const handleClose = () => {
    setPage(1);
    setNumPages(1);
    setIndex(-1);
    setRotation(0);
    onClose?.();
  };

  useKeyboardShortcut(["ArrowLeft"], () => index > 0 && handleNext(index - 1));

  useKeyboardShortcut(
    ["ArrowRight"],
    () => index < (uploadedFiles?.length || 0) - 1 && handleNext(index + 1),
  );

  const handleDownload = async () => {
    if (!downloadURL) return;

    try {
      const response = await fetch(downloadURL);
      if (!response.ok) throw new Error();

      const data = await response.blob();
      const blobUrl = window.URL.createObjectURL(data);

      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `${file_state.name}.${file_state.extension}`;
      document.body.appendChild(a);
      a.click();

      // Clean up
      window.URL.revokeObjectURL(blobUrl);
      document.body.removeChild(a);
    } catch {
      toast.error(t("file_download_failed"));
    }
  };

  const handleResetView = () => {
    setRotation(0);
    transformRef.current?.resetTransform();
  };

  const createdDate = uploadedFiles?.[index]?.created_date;
  const createdDateLabel = createdDate
    ? new Date(createdDate).toLocaleString("en-US", {
        dateStyle: "long",
        timeStyle: "short",
      })
    : null;

  const imageControlButtons: {
    label: string;
    icon: IconName;
    action: () => void;
    disabled: boolean;
  }[] = [
    {
      label: t("zoom_in"),
      icon: "l-search-plus",
      action: handleZoomIn,
      disabled: false,
    },
    {
      label: t("reset"),
      icon: "l-refresh",
      action: handleResetView,
      disabled: false,
    },
    {
      label: t("zoom_out"),
      icon: "l-search-minus",
      action: handleZoomOut,
      disabled: false,
    },
    {
      label: t("rotate_left"),
      icon: "l-corner-up-left",
      action: () => handleRotate(-90),
      disabled: false,
    },
    {
      label: t("rotate_right"),
      icon: "l-corner-up-right",
      action: () => handleRotate(90),
      disabled: false,
    },
  ];

  const pdfControlButtons: {
    label: string;
    icon: IconName | null;
    action: () => void;
    disabled: boolean;
  }[] = [
    {
      label: t("previous"),
      icon: "l-arrow-left",
      action: () => setPage((prev) => prev - 1),
      disabled: page === 1,
    },
    {
      label: `${page}/${numPages}`,
      icon: null,
      action: () => {},
      disabled: false,
    },
    {
      label: t("next"),
      icon: "l-arrow-right",
      action: () => setPage((prev) => prev + 1),
      disabled: page === numPages,
    },
  ];

  return (
    <Dialog open={show} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="h-full w-full max-w-[100vw] flex-col gap-4 overflow-y-auto rounded-lg p-4 shadow-xl md:max-w-[80vw] md:p-6">
        <DialogHeader>
          <DialogTitle className="text-sm text-gray-600">
            {t("file_preview")}
          </DialogTitle>
        </DialogHeader>
        {fileUrl ? (
          <>
            <div className="mb-2 flex flex-col items-start gap-4 md:flex-row md:justify-between">
              <div>
                <TooltipComponent content={fileName}>
                  <p className="truncate text-xl font-bold text-gray-800">
                    {fileNameTooltip}
                  </p>
                </TooltipComponent>
                {createdDateLabel && (
                  <p className="mt-1 text-sm text-gray-600">
                    {t("created_on")} {createdDateLabel}
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                {canPrint && (
                  <Button
                    variant="outline"
                    aria-label={t("print")}
                    onClick={async () => {
                      try {
                        const response = await fetch(fileUrl);
                        if (!response.ok) throw new Error();
                        const bytes = await response.arrayBuffer();
                        // Never trust the storage Content-Type: only print
                        // real PDFs, as an inert application/pdf blob. Like
                        // pdf.js, accept the header in the first 1024 bytes.
                        const header = new TextDecoder("latin1").decode(
                          bytes.slice(0, 1024),
                        );
                        if (!header.includes("%PDF-")) throw new Error();
                        const blob = new Blob([bytes], {
                          type: "application/pdf",
                        });
                        const blobUrl = window.URL.createObjectURL(blob);
                        const iframe = document.createElement("iframe");
                        iframe.style.display = "none";
                        iframe.src = blobUrl;

                        iframe.onload = () => {
                          try {
                            iframe.contentWindow?.print();
                          } catch {
                            toast.error(t("print_failed"));
                          }
                          setTimeout(() => {
                            document.body.removeChild(iframe);
                            window.URL.revokeObjectURL(blobUrl);
                          }, 10000);
                        };

                        document.body.appendChild(iframe);
                      } catch {
                        toast.error(t("print_failed"));
                      }
                    }}
                  >
                    <Printer className="size-4" />
                    <span className="hidden sm:block">{t("print")}</span>
                    <ShortcutBadge actionId="print-button" />
                  </Button>
                )}
                {file_state.extension === "pdf" && fileUrl && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      window.open(fileUrl, "_blank", "noopener,noreferrer");
                    }}
                  >
                    <CareIcon icon="l-external-link-alt" className="size-4" />
                    <span>{t("open_in_browser")}</span>
                  </Button>
                )}
                {downloadURL && downloadURL.length > 0 && (
                  <Button variant="primary" onClick={handleDownload}>
                    <CareIcon icon="l-file-download" className="size-4" />
                    <span>{t("download")}</span>
                  </Button>
                )}
              </div>
            </div>
            <div className="flex flex-1 items-center justify-between gap-4">
              {uploadedFiles && uploadedFiles.length > 1 && (
                <Button
                  variant="primary"
                  onClick={() => handleNext(index - 1)}
                  disabled={index <= 0}
                  aria-label="Previous file"
                >
                  <CareIcon icon="l-arrow-left" className="size-4" />
                </Button>
              )}

              <div className="border-secondary-200 flex h-[50vh] w-full items-center justify-center overflow-hidden rounded-lg border md:h-[70vh]">
                {file_state.isImage ? (
                  resolvedImageUrl ? (
                    <TransformWrapper
                      ref={transformRef}
                      initialScale={1}
                      minScale={0.25}
                      maxScale={2}
                      centerOnInit
                      wheel={{ step: 0.5 }}
                      pinch={{ step: 5 }}
                      doubleClick={{ disabled: false, step: 0.7 }}
                      panning={{ velocityDisabled: true }}
                      onPanning={() => setIsPanning(true)}
                      onPanningStop={() => setIsPanning(false)}
                    >
                      <TransformComponent
                        wrapperStyle={{ width: "100%", height: "100%" }}
                        contentStyle={{ width: "100%", height: "100%" }}
                        wrapperClass={
                          isPanning ? "cursor-grabbing" : "cursor-grab"
                        }
                      >
                        <img
                          src={resolvedImageUrl}
                          alt={fileName}
                          className={cn(
                            "h-full w-full object-contain select-none",
                            getRotationClass(rotation),
                          )}
                          draggable={false}
                          loading="lazy"
                          decoding="async"
                        />
                      </TransformComponent>
                    </TransformWrapper>
                  ) : (
                    <CircularProgress />
                  )
                ) : file_state.extension === "pdf" ? (
                  <div className="h-full w-full overflow-auto">
                    <Suspense fallback={<CircularProgress />}>
                      <PDFViewer
                        url={fileUrl}
                        onDocumentLoadSuccess={(numPages: number) => {
                          setPage(1);
                          setNumPages(numPages);
                          setParsedPdfUrl(fileUrl);
                        }}
                        pageNumber={page}
                        scale={1}
                        className="max-md:max-w-[50vw]"
                      />
                    </Suspense>
                  </div>
                ) : isVideo ? (
                  shouldSkipVideo() ? (
                    <div className="flex h-full w-full flex-col items-center justify-center">
                      <CareIcon
                        icon="l-video"
                        className="text-secondary-600 mb-4 text-5xl"
                      />
                      <p className="mb-2 text-lg font-semibold text-gray-800">
                        {t("mov_file_not_supported")}
                      </p>
                      <p className="mb-4 max-w-md text-center text-sm text-gray-600">
                        {t("mov_file_safari_only")}
                      </p>
                      {downloadURL && (
                        <Button variant="primary" onClick={handleDownload}>
                          <CareIcon icon="l-file-download" className="size-4" />
                          <span>{t("download_to_play")}</span>
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="relative flex h-full w-full items-center justify-center">
                      <video
                        controls
                        className="max-h-full max-w-full object-contain"
                        preload="metadata"
                      >
                        <source
                          src={fileUrl}
                          type={getVideoMimeType(file_state.extension)}
                        />
                        {t("video_not_supported")}
                      </video>
                    </div>
                  )
                ) : previewExtensions.includes(file_state.extension) ? (
                  <iframe
                    sandbox=""
                    title={t("source_file")}
                    src={fileUrl}
                    className="h-[50vh] w-full md:h-[70vh]"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center">
                    <CareIcon
                      icon="l-file"
                      className="text-secondary-600 mb-4 text-5xl"
                    />
                    {t("file_preview_not_supported")}
                  </div>
                )}
              </div>
              {uploadedFiles && uploadedFiles.length > 1 && (
                <Button
                  variant="primary"
                  onClick={() => handleNext(index + 1)}
                  disabled={index >= uploadedFiles.length - 1}
                  aria-label={t("next_file")}
                >
                  <CareIcon icon="l-arrow-right" className="size-4" />
                </Button>
              )}
            </div>
            <div className="flex items-center justify-center">
              {file_state.isImage && (
                <div className="mt-2 grid grid-cols-3 gap-4 md:grid-cols-5">
                  {imageControlButtons.map((button, index) => (
                    <Button
                      variant="ghost"
                      key={index}
                      onClick={button.action}
                      className={cn(
                        "z-50 rounded bg-white/60 px-4 py-2 text-black backdrop-blur-sm transition hover:bg-white/70",
                        index === 3 && "col-start-1 md:col-auto",
                        index === 4 && "col-start-3 md:col-auto",
                      )}
                      disabled={button.disabled}
                    >
                      {button.icon && (
                        <CareIcon icon={button.icon} className="mr-2 text-lg" />
                      )}
                      {button.label}
                    </Button>
                  ))}
                </div>
              )}
              {file_state.extension === "pdf" && (
                <div className="mt-2 grid grid-cols-3 gap-4">
                  {pdfControlButtons.map((button, index) => (
                    <Button
                      variant="ghost"
                      key={index}
                      onClick={button.action}
                      className="z-50 rounded bg-white/60 px-4 py-2 text-black backdrop-blur-sm transition hover:bg-white/70"
                      disabled={button.disabled}
                    >
                      {button.icon && (
                        <CareIcon icon={button.icon} className="mr-2 text-lg" />
                      )}
                      {button.label}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex h-[50vh] items-center justify-center md:h-[70vh]">
            <CircularProgress />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
