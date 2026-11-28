import { HTTPError } from "@/Utils/request/types";

export function isEncounterAccessDenied({
  isPrimaryEncounterLoading,
  isPatientLoading,
  isSelectedEncounterLoading,
  canReadClinicalData,
  canReadSelectedEncounter,
  primaryEncounterError,
}: {
  isPrimaryEncounterLoading: boolean;
  isPatientLoading: boolean;
  isSelectedEncounterLoading: boolean;
  canReadClinicalData: boolean;
  canReadSelectedEncounter: boolean;
  primaryEncounterError: Error | null;
}): boolean {
  if (isPrimaryEncounterLoading || isPatientLoading) {
    return false;
  }

  if (
    primaryEncounterError instanceof HTTPError &&
    primaryEncounterError.status === 403
  ) {
    return true;
  }

  if (primaryEncounterError || isSelectedEncounterLoading) {
    return false;
  }

  return !canReadClinicalData && !canReadSelectedEncounter;
}
