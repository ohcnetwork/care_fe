import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";

import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";
import { EncounterAccordionLayout } from "@/components/Patient/EncounterAccordionLayout";
import { defaultPlotWindow } from "@/components/Plots/plotData";
import { PlotsBoard } from "@/components/Plots/PlotsBoard";

import { useEncounterSilently } from "@/pages/Encounters/utils/EncounterProvider";
import { plotsConfigQueryOptions } from "@/pages/Encounters/utils/plotsConfigQuery";
import type { PlotView, PlotWindow } from "@/types/emr/observation/plotConfig";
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
    groups: wantedGroups,
    height,
    columns,
  } = parsedConfig.data ?? {};
  const encounter = useEncounterSilently();
  const [chosenWindow, setChosenWindow] = useState<PlotWindow>();
  const [view, setView] = useState<PlotView>("chart");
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
  // Saved widgets name groups by id; older ones by title.
  const wanted = wantedGroups ? new Set(wantedGroups) : undefined;
  const groups = (plot?.groups ?? []).filter(
    (group) => !wanted || wanted.has(group.id) || wanted.has(group.title),
  );
  const window =
    chosenWindow ??
    defaultPlotWindow(
      encounterId ? encounter?.selectedEncounter?.encounter_class : undefined,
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
          <PlotsBoard
            patientId={patientId}
            encounterId={encounterId}
            encounterPeriod={encounter?.selectedEncounter?.period}
            canReadPatientHistory={encounter?.canReadPatientHistory ?? false}
            groups={groups}
            window={window}
            onWindowChange={setChosenWindow}
            view={view}
            onViewChange={setView}
            columns={columns ?? 1}
            height={height ?? 180}
            compact
          />
        )}
      </EncounterAccordionLayout>
    </section>
  );
}
