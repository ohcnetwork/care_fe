import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";

import { ObservationVisualizer } from "@/components/Common/Charts/ObservationChart";
import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";
import { EncounterAccordionLayout } from "@/components/Patient/EncounterAccordionLayout";

import { plotsConfigQueryOptions } from "@/pages/Encounters/utils/plotsConfigQuery";
import { plotGroupCodes } from "@/types/emr/observation/plotConfig";
import { observationChartConfigSchema } from "@/types/workspace/widgetConfigSchemas";

interface ObservationChartWidgetProps {
  patientId: string;
  /** Omit on history pages to chart readings across encounters. */
  encounterId?: string;
  canRead: boolean;
  title?: string;
  config?: Record<string, unknown>;
}

/** One or more chart groups from the plots configuration, without the plot tabs. */
export function ObservationChartWidget({
  patientId,
  encounterId,
  canRead: canReadClinicalData,
  title,
  config = {},
}: ObservationChartWidgetProps) {
  const { t } = useTranslation();
  const parsedConfig = observationChartConfigSchema.safeParse(config);
  const {
    plot: plotId,
    groups: groupTitles,
    height,
    columns,
  } = parsedConfig.data ?? {};
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    ...plotsConfigQueryOptions,
    enabled: canReadClinicalData && parsedConfig.success,
  });

  if (!canReadClinicalData) return null;
  const heading = title ?? t("workspace_observation_chart");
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

  const plot = plotId
    ? data?.find((candidate) => candidate.id === plotId)
    : data?.[0];
  const wantedGroups = groupTitles ? new Set(groupTitles) : undefined;
  const groups = (plot?.groups ?? []).filter(
    (group) => !wantedGroups || wantedGroups.has(group.title),
  );

  return (
    <section aria-label={heading} className="min-w-0">
      <EncounterAccordionLayout title={heading} readOnly presentation="panel">
        {isLoading ? (
          <div role="status" aria-label={t("loading")}>
            <Skeleton className="h-40 w-full" />
          </div>
        ) : isError ? (
          <ClinicalListError isFetching={isFetching} onRetry={refetch} />
        ) : !groups.length ? (
          <p className="p-2 text-sm text-soft-foreground">
            {t("workspace_observation_chart_no_groups")}
          </p>
        ) : (
          <div className="@container">
            <ObservationVisualizer
              patientId={patientId}
              encounterId={encounterId}
              codeGroups={groups.map((group) => ({
                title: group.title,
                codes: plotGroupCodes(group),
              }))}
              height={height}
              gridCols={columns ?? 1}
            />
          </div>
        )}
      </EncounterAccordionLayout>
    </section>
  );
}
