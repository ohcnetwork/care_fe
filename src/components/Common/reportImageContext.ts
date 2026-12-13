import { createContext } from "react";

import type { FileReadMinimal } from "@/types/files/file";

export interface ReportImages {
  reportId: string;
  files?: FileReadMinimal[];
  sourceIds?: string[];
  openSource?: (fileId: string) => void;
  incoming?: {
    reportId: string;
    id: string;
    caption: string;
    heading?: string;
  };
  acknowledge?: () => void;
}

export const ReportImageContext = createContext<ReportImages | null>(null);
