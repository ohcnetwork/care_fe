import { Permissions } from "@/common/Permissions";
import {
  EncounterRead,
  inactiveEncounterStatus,
} from "@/types/emr/encounter/encounter";

/**
 * What the user may do with an encounter's detected issues. The backend
 * grants both through the encounter, and refuses every write once the
 * encounter has ended.
 */
export function detectedIssueAccess(
  encounter: Pick<EncounterRead, "status"> | undefined,
  permissions: Pick<
    Permissions,
    "canReadDetectedIssue" | "canWriteDetectedIssue"
  >,
) {
  const ended =
    !encounter ||
    (inactiveEncounterStatus as readonly string[]).includes(encounter.status);
  return {
    canRead: !!encounter && permissions.canReadDetectedIssue,
    canWrite: !ended && permissions.canWriteDetectedIssue,
  };
}
