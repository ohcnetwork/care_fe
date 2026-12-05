import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";

import type { RangeSubject } from "@/components/Plots/referenceRange";

import { useEncounterSilently } from "@/pages/Encounters/utils/EncounterProvider";
import patientApi from "@/types/emr/patient/patientApi";
import query from "@/Utils/request/query";

/**
 * Who a widget's readings are of, for the conditions of configured ranges
 * (age, gender, tags…). History pages have no encounter, so the patient is
 * loaded there, as the page itself loads it.
 */
export function usePlotSubject(
  patientId: string,
  encounterId?: string,
): RangeSubject {
  const encounter = useEncounterSilently();
  const { facilityId } = useParams({ strict: false });
  const known = encounter?.patient;
  const { data } = useQuery({
    queryKey: ["patient", patientId, facilityId],
    queryFn: query(patientApi.get, {
      pathParams: { id: patientId },
      queryParams: { facility: facilityId },
      silent: true,
    }),
    enabled: !known,
  });
  return {
    patient: known ?? data,
    encounter: encounterId ? encounter?.selectedEncounter : undefined,
  };
}
