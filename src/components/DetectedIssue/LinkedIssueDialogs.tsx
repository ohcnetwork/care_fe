import { DetectedIssueFormDialog } from "@/components/DetectedIssue/DetectedIssueFormDialog";
import { DetectedIssueSheet } from "@/components/DetectedIssue/DetectedIssueSheet";
import { LinkedIssueDialogsState } from "@/components/DetectedIssue/useLinkedIssues";

/**
 * The issue a list opened, in a side sheet, and the report it started. Takes
 * the `dialogs` of `useLinkedIssues`.
 */
export function LinkedIssueDialogs({
  patientId,
  encounterId,
  facilityId,
  canWrite,
  openIssueId,
  reporting,
  onOpenIssue,
  onReportDone,
}: LinkedIssueDialogsState) {
  return (
    <>
      <DetectedIssueSheet
        patientId={patientId}
        encounterId={encounterId}
        issueId={openIssueId}
        facilityId={facilityId}
        canWrite={canWrite}
        onClose={() => onOpenIssue(undefined)}
      />
      {reporting && (
        <DetectedIssueFormDialog
          // A report for another record starts from an empty form.
          key={`${reporting.resource_type}:${reporting.resource_id}`}
          patientId={patientId}
          encounterId={encounterId}
          facilityId={facilityId}
          initialRecords={[reporting]}
          onClose={onReportDone}
          onSaved={(issue) => onOpenIssue(issue.id)}
        />
      )}
    </>
  );
}
