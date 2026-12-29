import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import Loading from "@/components/Common/Loading";
import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";
import { defaultPlotWindow } from "@/components/Plots/plotData";
import { PlotsBoard } from "@/components/Plots/PlotsBoard";

import useBreakpoints from "@/hooks/useBreakpoints";
import { useScopedQueryParams } from "@/hooks/useScopedQueryParams";
import { plotsSearch } from "@/lib/router/search/encounter";

import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { plotsConfigQueryOptions } from "@/pages/Encounters/utils/plotsConfigQuery";

export const EncounterPlotsTab = () => {
  const { t } = useTranslation();
  const [qParams, setQParams] = useScopedQueryParams(plotsSearch);

  const {
    patientId,
    selectedEncounterId: encounterId,
    selectedEncounter,
    isSelectedEncounterLoading,
    isPatientLoading,
    canReadPatientHistory,
    patient,
  } = useEncounter();

  const plotColumns = useBreakpoints({ default: 1, lg: 2 });

  const { data, isError, isFetching, refetch } = useQuery(
    plotsConfigQueryOptions,
  );

  if (!data && isError) {
    return <ClinicalListError isFetching={isFetching} onRetry={refetch} />;
  }
  // The default window depends on the encounter class, and whose readings
  // load on access to the patient's history, so wait for both instead of
  // loading the encounter's readings and then the patient's. The wait is the
  // tab's own, so the encounter's controls stay usable.
  if (!data || isSelectedEncounterLoading || isPatientLoading) {
    return <Loading holdLoadingScreen={false} />;
  }

  const currentTab = data.find((tab) => tab.id === qParams.plot) ?? data[0];
  const window =
    qParams.window ?? defaultPlotWindow(selectedEncounter?.encounter_class);

  if (!currentTab) {
    return <div>{t("no_plots_configured")}</div>;
  }

  return (
    <div className="space-y-4">
      <Tabs
        value={currentTab.id}
        onValueChange={(value) =>
          setQParams({ plot: value }, { overwrite: false })
        }
      >
        {/* As on the files tab. Narrow screens scroll the tabs sideways,
            without a scrollbar track under them. */}
        <div className="max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <TabsList>
            {data.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id}>
                {tab.name}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {data.map((tab) => (
          <TabsContent key={tab.id} value={tab.id}>
            <PlotsBoard
              patientId={patientId}
              encounterId={encounterId}
              encounterPeriod={selectedEncounter?.period}
              canReadPatientHistory={canReadPatientHistory}
              groups={tab.groups}
              window={window}
              onWindowChange={(next) =>
                setQParams({ window: next }, { overwrite: false })
              }
              view={qParams.view ?? "chart"}
              onViewChange={(next) =>
                setQParams({ view: next }, { overwrite: false })
              }
              columns={plotColumns}
              subject={{ patient, encounter: selectedEncounter }}
            />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
};
