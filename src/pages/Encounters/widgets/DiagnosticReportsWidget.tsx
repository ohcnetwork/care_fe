import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";
import { EncounterAccordionLayout } from "@/components/Patient/EncounterAccordionLayout";

import { DiagnosticReportTestSheet } from "@/pages/Encounters/DiagnosticReportTestSheet";
import {
  DiagnosticReportTest,
  testLabel,
  useDiagnosticReportTests,
} from "@/pages/Encounters/useDiagnosticReportTests";
import { DIAGNOSTIC_REPORT_STATUS_COLORS } from "@/types/emr/diagnosticReport/diagnosticReport";
import { diagnosticReportsConfigSchema } from "@/types/workspace/widgetConfigSchemas";
import { formatDateTime, relativeTime } from "@/Utils/utils";

interface DiagnosticReportsWidgetProps {
  patientId: string;
  /** Without one, the widget reads across the patient's encounters. */
  encounterId?: string;
  facilityId?: string;
  canRead: boolean;
  title?: string;
  showEmpty?: boolean;
  config?: Record<string, unknown>;
}

const DEFAULT_LIMIT = 5;

/**
 * The latest result of each test, most recent first. A test that is repeated
 * stays one row, which opens on its results over time.
 */
export function DiagnosticReportsWidget({
  patientId,
  encounterId,
  facilityId,
  canRead,
  title,
  showEmpty = false,
  config = {},
}: DiagnosticReportsWidgetProps) {
  const { t } = useTranslation();
  const parsedConfig = diagnosticReportsConfigSchema.safeParse(config);
  const { status, limit = DEFAULT_LIMIT } = parsedConfig.data ?? {};
  const [openTest, setOpenTest] = useState<DiagnosticReportTest>();
  const [showAll, setShowAll] = useState(false);
  const { tests, mayMissUncoded, isLoading, isError, isFetching, refetch } =
    useDiagnosticReportTests({
      patientId,
      encounterId,
      status,
      enabled: canRead && parsedConfig.success,
    });

  if (!canRead) return null;
  const heading = title ?? t("workspace_test_results");
  if (!parsedConfig.success) {
    return (
      <section aria-label={heading}>
        <Alert variant="destructive">
          <AlertDescription>
            {t("encounter_widget_config_invalid")}
          </AlertDescription>
        </Alert>
      </section>
    );
  }
  if (!isLoading && !isError && !tests.length && !showEmpty) return null;

  const visible = showAll ? tests : tests.slice(0, limit);

  return (
    <section aria-label={heading} className="min-w-0">
      <EncounterAccordionLayout
        title={heading}
        readOnly
        presentation="panel"
        className="min-w-0 overflow-hidden"
        summary={
          !isLoading && tests.length ? (
            <span className="text-xs text-soft-foreground">
              {t("diagnostic_report_tests", { count: tests.length })}
            </span>
          ) : undefined
        }
      >
        {isLoading ? (
          <div role="status" aria-label={t("loading")}>
            <Skeleton className="h-24 w-full" />
          </div>
        ) : isError ? (
          <ClinicalListError isFetching={isFetching} onRetry={refetch} />
        ) : !tests.length ? (
          <p className="px-2 py-5 text-sm text-soft-foreground">
            {t("no_diagnostic_reports_found")}
          </p>
        ) : (
          <>
            <ul className="-mx-1 divide-y divide-soft-border">
              {visible.map((test) => (
                <li key={test.key}>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setOpenTest(test)}
                    className="h-auto w-full min-w-0 justify-between gap-3 whitespace-normal rounded-md px-1 py-2.5 text-left font-normal tracking-normal"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-foreground [overflow-wrap:anywhere]">
                        {testLabel(test) ??
                          t("diagnostic_report", { count: 1 })}
                      </span>
                      {test.latest && (
                        <span className="mt-0.5 block text-xs text-soft-foreground">
                          <time
                            dateTime={test.latest.created_date}
                            title={formatDateTime(
                              test.latest.created_date,
                              "D MMM YYYY, h:mm A",
                            )}
                          >
                            {t("diagnostic_report_latest_on", {
                              date: relativeTime(test.latest.created_date),
                            })}
                          </time>
                          {test.count !== undefined && test.count > 1 && (
                            <>
                              {" · "}
                              {t("diagnostic_report_result_count", {
                                count: test.count,
                              })}
                            </>
                          )}
                        </span>
                      )}
                    </span>
                    {test.latest && (
                      <Badge
                        variant={
                          DIAGNOSTIC_REPORT_STATUS_COLORS[test.latest.status]
                        }
                        size="xs"
                      >
                        {t(test.latest.status)}
                      </Badge>
                    )}
                    <ChevronRight
                      aria-hidden="true"
                      className="size-4 shrink-0 text-soft-foreground"
                    />
                  </Button>
                </li>
              ))}
            </ul>
            {tests.length > limit && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-1 w-full"
                aria-expanded={showAll}
                onClick={() => setShowAll((shown) => !shown)}
              >
                {showAll
                  ? t("show_less")
                  : t("diagnostic_report_show_all_tests", {
                      count: tests.length,
                    })}
              </Button>
            )}
            {/* Once the list ends, say what it leaves out */}
            {mayMissUncoded && (showAll || tests.length <= limit) && (
              <p className="mt-1 text-xs text-soft-foreground">
                {t("diagnostic_report_older_uncoded_tab_hint")}
              </p>
            )}
          </>
        )}
      </EncounterAccordionLayout>
      <DiagnosticReportTestSheet
        test={openTest}
        onOpenChange={(open) => !open && setOpenTest(undefined)}
        patientId={patientId}
        encounterId={encounterId}
        facilityId={facilityId}
        status={status}
      />
    </section>
  );
}
