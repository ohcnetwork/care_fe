import careConfig from "@careConfig";
import { t } from "i18next";
import { toast } from "sonner";

import { CareTeamResponse, toCareTeamMembers } from "@/types/careTeam/careTeam";
import careTeamApi from "@/types/careTeam/careTeamApi";
import {
  EncounterClass,
  EncounterCreate,
  EncounterRead,
  EncounterStatus,
} from "@/types/emr/encounter/encounter";
import encounterApi from "@/types/emr/encounter/encounterApi";
import { ScheduleEncounterDefaults } from "@/types/scheduling/schedule";
import mutate from "@/Utils/request/mutate";

/** The schedule's encounter type, or the deployment default if this
 * deployment doesn't offer it. */
export function getScheduleEncounterClass(
  defaults?: ScheduleEncounterDefaults,
): EncounterClass {
  const type = defaults?.encounter_type;
  return type && careConfig.encounterClasses.includes(type)
    ? type
    : careConfig.defaultEncounterType;
}

/** The schedule supplies every value the encounter form would ask for: an
 * encounter type this deployment offers and a department. */
export function canCreateEncounterFromSchedule(
  defaults?: ScheduleEncounterDefaults,
) {
  return (
    !!defaults?.encounter_type &&
    getScheduleEncounterClass(defaults) === defaults.encounter_type &&
    !!defaults.organizations?.length
  );
}

/** The encounter the schedule's defaults describe, starting now. */
export function getScheduleEncounterRequest({
  patientId,
  facilityId,
  appointmentId,
  defaults,
  status,
}: {
  patientId: string;
  facilityId: string;
  appointmentId?: string;
  defaults?: ScheduleEncounterDefaults;
  status: EncounterStatus;
}): EncounterCreate {
  return {
    patient: patientId,
    facility: facilityId,
    appointment: appointmentId,
    status,
    encounter_class: getScheduleEncounterClass(defaults),
    priority: "routine",
    organizations: defaults?.organizations?.map(({ id }) => id) ?? [],
    period: { start: new Date().toISOString() },
    tags: [],
  };
}

/** Creates the encounter, then assigns the care team. The encounter exists by
 * then, so a care team failure only tells the user to add it themselves. */
export async function createEncounterWithCareTeam(
  request: EncounterCreate,
  careTeam: CareTeamResponse[] = [],
): Promise<EncounterRead> {
  const encounter = await mutate(encounterApi.create)(request);
  if (careTeam.length) {
    await mutate(careTeamApi.setCareTeam, {
      pathParams: { encounterId: encounter.id },
    })({ members: toCareTeamMembers(careTeam) }).catch(() =>
      toast.error(t("encounter_schedule_care_team_failed")),
    );
  }
  return encounter;
}
