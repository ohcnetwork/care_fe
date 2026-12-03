import { Stethoscope } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import { ButtonHrefLink } from "@/components/Common/ButtonHrefLink";
import { usePathname } from "@/lib/router/location";
import { useQueryParams } from "@/lib/router/queryParams";
import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { useClinicalHistoryEntryTab } from "@/pages/Encounters/workspace/useClinicalHistoryEntryTab";

export const ClinicalHistoryLink = () => {
  const { t } = useTranslation();
  const { facilityId, patientId } = useEncounter();
  const { tab: historyTab, isLoading } = useClinicalHistoryEntryTab();
  const path = usePathname();
  const [queryParams] = useQueryParams();
  const search = new URLSearchParams(queryParams).toString();
  const sourceUrl = search ? `${path}?${search}` : path;
  const patientPath = facilityId
    ? `/facility/${facilityId}/patient/${patientId}`
    : `/patient/${patientId}`;

  return (
    <ButtonHrefLink
      variant="outline"
      size="sm"
      className="h-8 shrink-0 rounded-lg border-gray-300 bg-white px-2 text-gray-950 shadow-none hover:bg-gray-50 @min-[28rem]/encounter-bar:px-3"
      href={`${patientPath}/history/${historyTab}?sourceUrl=${encodeURIComponent(sourceUrl)}`}
      aria-label={t("clinical_history")}
      // It opens the workspace's first history tab, so wait for the workspace.
      disabled={isLoading}
    >
      <Stethoscope aria-hidden="true" className="size-4" strokeWidth={1.75} />
      <span className="hidden @min-[28rem]/encounter-bar:inline">
        {t("clinical_history")}
      </span>
      <ShortcutBadge actionId="clinical-history" alwaysShow={false} />
    </ButtonHrefLink>
  );
};
