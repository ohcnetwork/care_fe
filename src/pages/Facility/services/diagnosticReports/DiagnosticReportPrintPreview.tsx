import { useQueries, useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

import TypstPrintPreview from "@/CAREUI/misc/TypstPrintPreview";

import useAuthUser from "@/hooks/useAuthUser";
import {
  buildDiagnosticReportPrintContent,
  sharedServiceRequestTitle,
} from "@/pages/Facility/services/diagnosticReports/diagnosticReportPrintData";
import {
  type ReportAttachment,
  renderReportAttachments,
} from "@/pages/Facility/services/diagnosticReports/reportAttachments";
import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { prepareReportImages } from "@/print/reportImages";
import {
  DiagnosticReportRead,
  DiagnosticReportStatus,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import { PrintTemplateType } from "@/types/facility/printTemplate";
import { FileReadMinimal } from "@/types/files/file";
import fileApi from "@/types/files/fileApi";
import { activeReportFile, belongsToReport } from "@/Utils/reportImage";
import query from "@/Utils/request/query";
import { formatName } from "@/Utils/utils";

export const DiagnosticReportPrintPreview = ({
  diagnosticReports,
  allFiles,
  embedded = false,
  isLoading,
}: {
  diagnosticReports: DiagnosticReportRead[];
  allFiles: { reportId: string; file: FileReadMinimal }[];
  isLoading?: boolean;
  embedded?: boolean;
}) => {
  const { facility } = useCurrentFacilitySilently();
  const user = useAuthUser();
  const { t } = useTranslation();

  const printableFiles = allFiles.filter(
    ({ reportId, file }) =>
      activeReportFile(file, reportId) &&
      /^\.?(pdf|jpe?g|png|gif|webp)$/i.test(file.extension),
  );

  const diagnosticReportLength = diagnosticReports.length;

  // Fetch a signed URL for each file across all reports via parallel queries.
  const { fileUrls, isFetchingFileUrls, isFileUrlsError } = useQueries({
    queries: printableFiles.map(({ reportId, file }) => ({
      queryKey: ["diagnostic_report_file_url", reportId, file.id],
      meta: { persist: false },
      queryFn: query(fileApi.get, {
        queryParams: {
          file_type: "diagnostic_report",
          associating_id: reportId,
        },
        pathParams: { fileId: file.id },
      }),
    })),
    combine: (results) => {
      // Keep each URL bound to the matching report/file query in a combined print.
      const fileUrls = printableFiles.map(({ reportId, file }, index) => {
        const detail = results[index]?.data;
        if (
          detail?.read_signed_url &&
          detail.id === file.id &&
          detail.extension === file.extension &&
          activeReportFile(detail, reportId)
        ) {
          return detail.read_signed_url;
        }
        return undefined;
      });
      return {
        fileUrls,
        isFetchingFileUrls: results.some((result) => result.isFetching),
        isFileUrlsError: results.some(
          (result) =>
            result.isError ||
            (result.isSuccess && !result.data.read_signed_url),
        ),
      };
    },
  });

  const attachments: ReportAttachment[] = printableFiles.flatMap(
    ({ reportId, file }, index) => {
      const url = fileUrls[index];
      return url
        ? [
            {
              reportId,
              fileId: file.id,
              url,
              isPdf: /pdf$/i.test(file.extension),
            },
          ]
        : [];
    },
  );

  const rendered = useQuery({
    queryKey: ["diagnostic_report_attachments", attachments],
    meta: { persist: false },
    queryFn: () => renderReportAttachments(attachments),
    enabled: !isFetchingFileUrls,
    staleTime: Infinity,
    retry: false,
  });

  if (rendered.isError) {
    return (
      <div role="alert" className="text-red-600">
        {t("diagnostic_report_print_load_error")}
      </div>
    );
  }

  const isReady = !isLoading && !isFetchingFileUrls && !!rendered.data;

  // Show the report without attachments that couldn't be loaded, but don't let
  // an incomplete report be printed.
  const failedFileIds = new Set(rendered.data?.failedFileIds);
  const failedFiles = isReady
    ? printableFiles.filter(
        ({ file }, index) => !fileUrls[index] || failedFileIds.has(file.id),
      )
    : [];
  const reportImages = isReady
    ? Object.fromEntries(
        diagnosticReports.map((report) => [
          report.id,
          prepareReportImages(
            report.conclusion ?? "",
            rendered.data.pagesByReport[report.id] ?? [],
          ),
        ]),
      )
    : undefined;
  const hasAttachmentError =
    isFileUrlsError ||
    allFiles.some(({ reportId, file }) => !belongsToReport(file, reportId)) ||
    failedFiles.length > 0 ||
    (reportImages &&
      Object.values(reportImages).some((report) => report.missingImage));
  const failedFileNames = failedFiles
    .map(({ file }) => file.name)
    .filter(Boolean);

  return (
    <TypstPrintPreview
      template="diagnostic-report"
      title={[
        t("diagnostic_report", { count: diagnosticReportLength }),
        sharedServiceRequestTitle(diagnosticReports),
      ]
        .filter(Boolean)
        .join(" - ")}
      content={
        reportImages
          ? buildDiagnosticReportPrintContent({
              diagnosticReports,
              reportImages,
              printedBy: formatName(user),
              t,
            })
          : undefined
      }
      facility={facility}
      templateSlug={PrintTemplateType.diagnostic_report}
      files={rendered.data?.files}
      printDisabled={hasAttachmentError}
      showBackButton={!embedded}
      suppressAutoPrint={
        embedded ||
        diagnosticReports.some(
          (report) => report.status !== DiagnosticReportStatus.final,
        )
      }
      toolbar={
        hasAttachmentError && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>{t("diagnostic_report_print_load_error")}</AlertTitle>
            {failedFileNames.length > 0 && (
              <AlertDescription>
                {t("diagnostic_report_print_failed_attachments", {
                  files: failedFileNames.join(", "),
                })}
              </AlertDescription>
            )}
          </Alert>
        )
      }
    />
  );
};
