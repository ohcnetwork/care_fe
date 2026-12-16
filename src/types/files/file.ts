import { UserReadMinimal } from "@/types/user/user";

export enum FileCategory {
  UNSPECIFIED = "unspecified",
  XRAY = "xray",
  AUDIO = "audio",
  IDENTITY_PROOF = "identity_proof",
  CONSENT_ATTACHMENT = "consent_attachment",
  DISCHARGE_SUMMARY = "discharge_summary",
}

export enum FileType {
  PATIENT = "patient",
  ENCOUNTER = "encounter",
  CONSENT = "consent",
  DIAGNOSTIC_REPORT = "diagnostic_report",
  SERVICE_REQUEST = "service_request",
  REFERRAL = "referral",
}

export interface FileBase {
  name: string;
  file_type: FileType;
  file_category: FileCategory;
  associating_id: string;
  mime_type: string;
}

export interface FileCreate extends FileBase {
  original_name: string;
}

export interface FileUploadQuestion extends Omit<FileCreate, "mime_type"> {
  file_data: File;
}

export interface FileUploadRequest extends Omit<
  FileUploadQuestion,
  "file_data"
> {
  /** Contents of the file, base64 encoded without the data URL prefix. */
  file_data: string;
  encounter?: string;
}

export interface FileUpdate {
  id: string;
  name: string;
}

export interface FileReadMinimal extends FileBase {
  id: string;
  archived_by: UserReadMinimal | null;
  archived_datetime: string;
  upload_completed: boolean;
  is_archived?: boolean;
  archive_reason?: string;
  created_date: string;
  uploaded_by: UserReadMinimal;
  extension: string;
}

export interface FileRead extends FileReadMinimal {
  signed_url: string;
  read_signed_url: string;
  internal_name: string;
}

export const DEFAULT_ALLOWED_EXTENSIONS = [
  "image/*",
  "video/*",
  "audio/*",
  "text/plain",
  "text/csv",
  "application/rtf",
  "application/msword",
  "application/vnd.oasis.opendocument.text",
  "application/pdf",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.oasis.opendocument.spreadsheet,application/pdf",
];

export const BACKEND_ALLOWED_EXTENSIONS = [
  "jpg",
  "jpeg",
  "png",
  "gif",
  "bmp",
  "tiff",
  "mp4",
  "mov",
  "avi",
  "wmv",
  "mp3",
  "wav",
  "ogg",
  "txt",
  "csv",
  "rtf",
  "doc",
  "odt",
  "pdf",
  "xls",
  "xlsx",
  "ods",
];

export const FILE_EXTENSIONS = {
  IMAGE: ["jpeg", "jpg", "png", "gif", "svg", "bmp", "webp", "jfif"],
  AUDIO: ["mp3", "wav"],
  VIDEO: [
    "webm",
    "mpg",
    "mp2",
    "mpeg",
    "mpe",
    "mpv",
    "ogg",
    "mp4",
    "m4v",
    "avi",
    "wmv",
    "mov",
    "qt",
    "flv",
    "swf",
    "mkv",
  ],
  PRESENTATION: ["pptx"],
  DOCUMENT: ["pdf", "docx"],
} as const;
