import { useTranslation } from "react-i18next";

import { HealthWorkerIcon } from "@/CAREUI/icons/CustomIcons";
import { EncounterResponsesTab } from "@/pages/Encounters/tabs/responses";

export const ResponsesHistory = ({
  patientId,
  embedded = false,
}: {
  patientId: string;
  embedded?: boolean;
}) => {
  const { t } = useTranslation();
  return (
    <div
      className={
        embedded ? "min-w-0" : "-mb-8 flex h-[calc(100dvh-9rem-2px)] flex-col"
      }
    >
      <EncounterResponsesTab
        patientId={patientId}
        embedded={embedded}
        readOnly
        heading={
          !embedded && (
            <div className="flex min-w-0 items-center gap-2">
              <HealthWorkerIcon className="size-8 bg-teal-200 border border-teal-500 text-teal-800 rounded-md p-1" />
              <h4 className="truncate text-xl">{t("responses")}</h4>
            </div>
          )
        }
      />
    </div>
  );
};
