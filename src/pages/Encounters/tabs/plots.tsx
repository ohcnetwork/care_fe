import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { ObservationVisualizer } from "@/components/Common/Charts/ObservationChart";
import Loading from "@/components/Common/Loading";

import useBreakpoints from "@/hooks/useBreakpoints";
import { useScopedQueryParams } from "@/hooks/useScopedQueryParams";
import { plotsSearch } from "@/lib/router/search/encounter";

import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { plotsConfigQueryOptions } from "@/pages/Encounters/utils/plotsConfigQuery";
import { plotGroupCodes } from "@/types/emr/observation/plotConfig";

export const EncounterPlotsTab = () => {
  const { t } = useTranslation();
  const [qParams, setQParams] = useScopedQueryParams(plotsSearch);

  const { patientId, selectedEncounterId: encounterId } = useEncounter();

  const plotColumns = useBreakpoints({ default: 1, lg: 2 });

  const { data, isLoading } = useQuery(plotsConfigQueryOptions);

  if (isLoading || !data) {
    return <Loading />;
  }

  const currentTab = data.find((tab) => tab.id === qParams.plot) ?? data[0];

  if (!currentTab) {
    return <div>{t("no_plots_configured")}</div>;
  }

  return (
    <div className="mt-2">
      <Tabs
        value={currentTab.id}
        onValueChange={(value) =>
          setQParams({ plot: value }, { overwrite: false })
        }
      >
        <div className="overflow-x-scroll w-full">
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
            <ObservationVisualizer
              patientId={patientId}
              encounterId={encounterId}
              codeGroups={tab.groups.map((group) => ({
                title: group.title,
                codes: plotGroupCodes(group),
              }))}
              gridCols={plotColumns}
            />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
};
