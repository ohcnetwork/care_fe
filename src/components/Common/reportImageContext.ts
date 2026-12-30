import { createContext } from "react";

import type { FileReadMinimal } from "@/types/files/file";

export interface ReportImages {
  reportId: string;
  files?: FileReadMinimal[];
}

export const ReportImageContext = createContext<ReportImages | null>(null);
