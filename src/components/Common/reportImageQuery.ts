import { queryOptions } from "@tanstack/react-query";

import fileApi from "@/types/files/fileApi";
import { isReportImage } from "@/Utils/reportImage";
import { callApi } from "@/Utils/request/query";

// Review and the editor observe the same decoded image. File metadata alone
// is insufficient for approval, since the download or decode can still fail.
export function reportImageQuery(reportId: string | undefined, fileId: string) {
  return queryOptions({
    // File manager invalidates this prefix on archive, including mounted readers.
    queryKey: ["files", "diagnostic_report", reportId, "image", fileId],
    queryFn: async ({ signal }): Promise<string | null> => {
      if (!reportId) return null;
      const file = await callApi(fileApi.get, {
        pathParams: { fileId },
        signal,
      });
      if (
        file.id !== fileId ||
        !isReportImage(file, reportId) ||
        !file.read_signed_url
      )
        return null;
      const image = new Image();
      image.referrerPolicy = "no-referrer";
      image.src = file.read_signed_url;
      await image.decode();
      return file.read_signed_url;
    },
    meta: { persist: false },
    retry: false,
    refetchOnWindowFocus: true,
    staleTime: 60_000,
  });
}
