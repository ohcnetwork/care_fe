import {
  AudioLines,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  LucideIcon,
} from "lucide-react";

/** How the file viewer shows a file. */
export type FileKind =
  "image" | "pdf" | "audio" | "video" | "csv" | "text" | "other";

// Formats browsers can draw in an <img>. TIFF and HEIC are left out: most
// browsers can't decode them, so they get the download state instead.
const IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "jfif",
  "png",
  "gif",
  "webp",
  "bmp",
  "svg",
  "avif",
];
const AUDIO_EXTENSIONS = ["mp3", "wav", "m4a", "aac", "oga", "opus", "weba"];
const VIDEO_EXTENSIONS = [
  "mp4",
  "m4v",
  "webm",
  "mov",
  "qt",
  "ogg",
  "ogv",
  "mkv",
  "avi",
  "wmv",
  "flv",
  "mpg",
  "mpeg",
  "mpe",
  "mpv",
  "mp2",
  "3gp",
];

/** The extension in lower case, without the leading dot. */
export function normalizeExtension(extension?: string | null) {
  return (extension ?? "").replace(/^\./, "").toLowerCase();
}

/**
 * The viewer's renderer for a file. The MIME type wins over the extension for
 * audio, since recordings are saved as `.mp3` whatever their container is.
 */
export function getFileKind(extension?: string | null, mimeType?: string) {
  const ext = normalizeExtension(extension);
  const mime = mimeType?.toLowerCase() ?? "";
  let kind: FileKind = "other";
  if (ext === "pdf" || mime === "application/pdf") kind = "pdf";
  else if (mime.startsWith("audio/") || AUDIO_EXTENSIONS.includes(ext))
    kind = "audio";
  else if (IMAGE_EXTENSIONS.includes(ext)) kind = "image";
  else if (VIDEO_EXTENSIONS.includes(ext) || mime.startsWith("video/"))
    kind = "video";
  else if (ext === "csv" || mime === "text/csv") kind = "csv";
  else if (ext === "txt" || mime === "text/plain") kind = "text";
  return kind;
}

/** Image and video are judged on a dark surround; the rest on paper. */
export const isDarkStageKind = (kind: FileKind) =>
  kind === "image" || kind === "video";

export const FILE_KIND_STYLES: Record<
  FileKind,
  { icon: LucideIcon; className: string }
> = {
  image: {
    icon: FileImage,
    className:
      "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
  },
  pdf: {
    icon: FileText,
    className: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  },
  audio: {
    icon: AudioLines,
    className:
      "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  },
  video: {
    icon: FileVideo,
    className:
      "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  },
  csv: {
    icon: FileSpreadsheet,
    className:
      "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300",
  },
  text: {
    icon: FileText,
    className: "bg-muted-background text-muted-foreground",
  },
  other: {
    icon: File,
    className: "bg-muted-background text-muted-foreground",
  },
};
