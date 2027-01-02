import { QueryKey } from "@tanstack/react-query";

import { UserReadMinimal } from "@/types/user/user";

/** What the viewer needs to know about a file. File and report reads fit it. */
export interface ViewerFile {
  id: string;
  /** The name without its extension. */
  name: string;
  /** With or without the leading dot. */
  extension: string;
  mime_type?: string;
  file_category?: string;
  created_date?: string;
  uploaded_by?: UserReadMinimal | null;
  is_archived?: boolean;
  archive_reason?: string;
  archived_by?: UserReadMinimal | null;
  archived_datetime?: string | null;
}

/** Fetches the signed URL the viewer reads a file from. */
export interface ViewerUrlQuery {
  queryKey: QueryKey;
  queryFn: () => Promise<string>;
}

/** Commands the viewer's toolbar and keyboard send to the open renderer. */
export interface ViewHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  rotate: (direction: 1 | -1) => void;
  toggleAdjust?: () => void;
  pageBy?: (delta: 1 | -1) => void;
}

/** Signed URLs last for minutes; refetch them well before they expire. */
export const VIEWER_URL_STALE_TIME = 4 * 60 * 1000;
