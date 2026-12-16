import { createContext } from "react";

import type { FileReadMinimal } from "@/types/files/file";

/** An attachment another panel asks the editor to place in the text. */
export interface ReportImageInsertion {
  reportId: string;
  id: string;
  caption: string;
  heading?: string;
}

export interface ReportImages {
  reportId: string;
  files?: FileReadMinimal[];
  sourceIds?: string[];
  openSource?: (fileId: string) => void;
  incoming?: ReportImageInsertion;
  acknowledge?: () => void;
}

export const ReportImageContext = createContext<ReportImages | null>(null);
