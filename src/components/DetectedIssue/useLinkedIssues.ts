import { useState } from "react";

import { detectedIssueAccess } from "@/components/DetectedIssue/detectedIssueAccess";
import {
  OpenIssuesByRecord,
  useOpenIssuesByRecord,
} from "@/components/DetectedIssue/detectedIssueQueries";
import { DetectedIssuePickedRecord } from "@/components/DetectedIssue/DetectedIssueRecordPicker";

import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { DetectedIssueResourceType } from "@/types/emr/detectedIssue/detectedIssue";

/** What `LinkedIssueDialogs` needs to show an issue and to report one. */
export interface LinkedIssueDialogsState {
  patientId: string;
  encounterId: string;
  facilityId: string;
  canWrite: boolean;
  openIssueId?: string;
  /** The record of the report in progress. */
  reporting?: DetectedIssuePickedRecord;
  onOpenIssue: (issueId: string | undefined) => void;
  onReportDone: () => void;
}

export interface LinkedIssues {
  /** The open issues that link each record, most severe first. */
  issuesByRecord: OpenIssuesByRecord;
  openIssue: (issueId: string) => void;
  /**
   * Starts a report with the record linked. Absent when the user may not
   * write issues on the encounter.
   */
  reportIssue?: (record: DetectedIssuePickedRecord) => void;
  /** Absent until the encounter has loaded, and without read access. */
  dialogs?: LinkedIssueDialogsState;
}

/**
 * The detected issues of the encounter on screen that link the records of a
 * list, for example its medication orders. Show them with `LinkedIssueAlerts`
 * on each record, and render `LinkedIssueDialogs` once for the list.
 */
export function useLinkedIssues({
  resourceType,
  resourceIds,
}: {
  resourceType: DetectedIssueResourceType;
  resourceIds: readonly string[];
}): LinkedIssues {
  const {
    selectedEncounter,
    selectedEncounterId,
    selectedEncounterPermissions,
    patientId,
  } = useEncounter();
  const encounter =
    selectedEncounter &&
    selectedEncounter.id === selectedEncounterId &&
    selectedEncounter.patient.id === patientId
      ? selectedEncounter
      : undefined;
  const { canRead, canWrite } = detectedIssueAccess(
    encounter,
    selectedEncounterPermissions,
  );

  const [openIssueId, setOpenIssueId] = useState<string>();
  const [report, setReport] = useState<{
    encounterId: string;
    record: DetectedIssuePickedRecord;
  }>();
  // A report belongs to the encounter it started on, and needs write access.
  // Without either it is dropped, so that it cannot come back later.
  if (report && (!canWrite || report.encounterId !== selectedEncounterId))
    setReport(undefined);

  const issuesByRecord = useOpenIssuesByRecord({
    patientId,
    encounterId: selectedEncounterId,
    resourceType,
    resourceIds,
    enabled: canRead,
  });

  return {
    issuesByRecord,
    openIssue: setOpenIssueId,
    reportIssue: canWrite
      ? (record) => setReport({ encounterId: selectedEncounterId, record })
      : undefined,
    dialogs:
      encounter && canRead
        ? {
            patientId,
            encounterId: encounter.id,
            facilityId: encounter.facility.id,
            canWrite,
            openIssueId,
            reporting:
              canWrite && report?.encounterId === encounter.id
                ? report.record
                : undefined,
            onOpenIssue: setOpenIssueId,
            onReportDone: () => setReport(undefined),
          }
        : undefined,
  };
}
