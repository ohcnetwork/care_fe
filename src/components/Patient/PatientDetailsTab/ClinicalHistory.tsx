import { useEffect } from "react";

import { navigate } from "@/lib/router/navigate";
import { useClinicalHistoryEntryTab } from "@/pages/Encounters/workspace/useClinicalHistoryEntryTab";

interface ClinicalHistoryProps {
  patientId: string;
  facilityId?: string;
}

export function ClinicalHistory({
  patientId,
  facilityId,
}: ClinicalHistoryProps) {
  const { tab, isLoading } = useClinicalHistoryEntryTab();

  useEffect(() => {
    // Wait for the workspace, so its own history tab opens first.
    if (isLoading) return;
    const historyUrl = facilityId
      ? `/facility/${facilityId}/patient/${patientId}/history/${tab}`
      : `/patient/${patientId}/history/${tab}`;

    // Replace the tab URL so going back does not land here and redirect again.
    navigate({ href: historyUrl, replace: true });
  }, [patientId, facilityId, tab, isLoading]);

  return null;
}
