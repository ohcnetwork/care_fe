import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import { getPermissions } from "@/common/Permissions";
import { viewEncounterParams } from "@/components/Encounter/EncounterCardParts";
import { usePermissions } from "@/context/PermissionContext";
import EncounterDetailsHeader from "@/pages/Encounters/EncounterDetailsHeader";
import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";
import { EncounterRead } from "@/types/emr/encounter/encounter";

interface ServiceRequestEncounterProps {
  encounter: EncounterRead;
  facilityId: string;
}

export function ServiceRequestEncounter({
  encounter,
  facilityId,
}: ServiceRequestEncounterProps) {
  const { t } = useTranslation();
  const { facility } = useCurrentFacility();
  const { hasPermission } = usePermissions();
  const { canReadEncounter } = getPermissions(
    hasPermission,
    facility?.permissions ?? [],
  );

  return (
    <EncounterDetailsHeader
      encounter={encounter}
      isLoading={false}
      isHistorical={false}
      currentFacilityId={facilityId}
      actions={
        canReadEncounter && (
          <Button variant="outline" className="w-full sm:w-auto" asChild>
            <Link
              to="/facility/$facilityId/patient/$patientId/encounter/$encounterId/$tab"
              params={viewEncounterParams(encounter, facilityId)}
            >
              {t("view_encounter")}
              <ArrowUpRight data-icon="inline-end" aria-hidden="true" />
            </Link>
          </Button>
        )
      }
      actionsClassName="w-full sm:w-auto"
    />
  );
}
