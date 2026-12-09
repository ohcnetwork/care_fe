import { ArrowUpRight, Plus, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Frame,
  FrameFooter,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/ui/frame";
import { Skeleton } from "@/components/ui/skeleton";

import { detectedIssueAccess } from "@/components/DetectedIssue/detectedIssueAccess";
import { DetectedIssueFormDialog } from "@/components/DetectedIssue/DetectedIssueFormDialog";
import { useDetectedIssueList } from "@/components/DetectedIssue/detectedIssueQueries";
import { DetectedIssueRow } from "@/components/DetectedIssue/DetectedIssueRow";
import { DetectedIssueSheet } from "@/components/DetectedIssue/DetectedIssueSheet";
import { useWriteState } from "@/components/DetectedIssue/useWriteState";

import { navigate } from "@/lib/router/navigate";
import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { parseEncounterWorkspace } from "@/pages/Encounters/workspace/parseEncounterWorkspace";
import { useEncounterWorkspaces } from "@/pages/Encounters/workspace/useEncounterWorkspaces";
import { SYSTEM_PAGE_KEYS } from "@/types/workspace/encounterWorkspace";
import { detectedIssuesConfigSchema } from "@/types/workspace/widgetConfigSchemas";

interface EncounterDetectedIssuesWidgetProps {
  title?: string;
  showEmpty?: boolean;
  config?: Record<string, unknown>;
}

/**
 * The issues of the encounter that still need attention, most severe first.
 * With nothing open the card stays out of the way, unless `showEmpty` is set.
 */
export function EncounterDetectedIssuesWidget({
  title,
  showEmpty = false,
  config = {},
}: EncounterDetectedIssuesWidgetProps) {
  const { t } = useTranslation();
  const {
    selectedEncounter,
    selectedEncounterId,
    primaryEncounterId,
    selectedEncounterPermissions,
    patientId,
  } = useEncounter();
  const [openIssueId, setOpenIssueId] = useState<string>();
  const { defaults, list, workspace } = useEncounterWorkspaces(
    selectedEncounter?.encounter_class,
  );
  // The tab is absent from workspaces that do not list it.
  const canViewAll =
    !defaults.isLoading &&
    !list.isLoading &&
    (!workspace ||
      parseEncounterWorkspace(workspace.template, SYSTEM_PAGE_KEYS).pages.some(
        (page) =>
          page.kind === "system" &&
          page.key === "detected_issues" &&
          !page.hidden,
      ));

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
  const [reporting, setReporting] = useWriteState(canWrite, false);
  const parsedConfig = detectedIssuesConfigSchema.safeParse(config);
  const issues = useDetectedIssueList({
    patientId,
    encounterId: selectedEncounterId,
    view: "open",
    enabled: canRead && parsedConfig.success,
  });

  // A summary card has nothing to say when the list is refused, or when the
  // server predates detected issues (a super admin passes every local check).
  if (!encounter || !canRead || issues.isDenied || issues.isUnavailable)
    return null;

  const heading = title ?? t("detected_issues");
  if (!parsedConfig.success) {
    return (
      <section aria-label={heading}>
        <Alert variant="destructive">
          <AlertDescription>
            {t("encounter_widget_config_invalid")}
          </AlertDescription>
        </Alert>
      </section>
    );
  }

  // Most encounters have no open issue. Until one shows up, the card takes
  // no room, so the page does not jump for the common case.
  const showCard = showEmpty || issues.isError || issues.issues.length > 0;
  const limit = parsedConfig.data.limit ?? 5;
  const visible = issues.issues.slice(0, limit);
  const hasHighSeverity = issues.issues.some(
    (issue) => issue.severity === "high",
  );

  // The sheet and the form keep their place in the tree whether the card
  // shows or not: resolving the last open issue must not remount the sheet
  // it was resolved in, nor drop a report that is being written.
  return (
    <>
      {showCard && (
        <section
          className="min-w-0"
          aria-label={heading}
          data-cy="detected-issues-widget"
        >
          <Frame
            spacing="sm"
            className={
              hasHighSeverity
                ? "min-w-0 border-red-300 bg-red-50/60 dark:border-red-400/40 dark:bg-red-400/10"
                : "min-w-0"
            }
          >
            <FrameHeader className="flex-row flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <ShieldAlert
                  aria-hidden="true"
                  className={
                    hasHighSeverity
                      ? "size-4 shrink-0 text-red-700 dark:text-red-300"
                      : "size-4 shrink-0 text-muted-foreground"
                  }
                />
                <FrameTitle>{heading}</FrameTitle>
                {!issues.isLoading && !issues.isError && (
                  <Badge
                    variant={hasHighSeverity ? "destructive" : "neutral"}
                    size="xs"
                    counter
                  >
                    {issues.count}
                  </Badge>
                )}
              </div>
              {canWrite && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => setReporting(true)}
                >
                  <Plus aria-hidden="true" />
                  {t("detected_issue_report")}
                </Button>
              )}
            </FrameHeader>
            <FramePanel className="min-w-0 overflow-hidden p-0">
              {issues.isLoading ? (
                <div
                  className="space-y-3 p-4"
                  role="status"
                  aria-label={t("loading")}
                >
                  <Skeleton className="h-12 w-full bg-muted" />
                  <Skeleton className="h-12 w-full bg-muted" />
                </div>
              ) : issues.isError ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 p-4"
                >
                  <p className="text-sm text-muted-foreground">
                    {t("detected_issue_list_load_failed")}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={issues.isFetching}
                    onClick={issues.refetch}
                  >
                    {t("retry")}
                  </Button>
                </div>
              ) : visible.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">
                  {t("detected_issue_none_open")}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {visible.map((issue) => (
                    <li key={issue.id}>
                      <DetectedIssueRow
                        issue={issue}
                        onSelect={() => setOpenIssueId(issue.id)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </FramePanel>
            {canViewAll && (
              <FrameFooter>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() =>
                    navigate({
                      // Relative: the detected issues tab of the encounter on screen.
                      href:
                        selectedEncounterId !== primaryEncounterId
                          ? `detected_issues?${new URLSearchParams({ selectedEncounter: selectedEncounterId })}`
                          : "detected_issues",
                    })
                  }
                >
                  {issues.count > visible.length
                    ? t("detected_issue_view_all_count", {
                        total: issues.count,
                      })
                    : t("detected_issue_view_all")}
                  <ArrowUpRight className="size-4" />
                </Button>
              </FrameFooter>
            )}
          </Frame>
        </section>
      )}
      <DetectedIssueSheet
        patientId={patientId}
        encounterId={encounter.id}
        issueId={openIssueId}
        facilityId={encounter.facility.id}
        canWrite={canWrite}
        onClose={() => setOpenIssueId(undefined)}
      />
      {reporting && (
        <DetectedIssueFormDialog
          patientId={patientId}
          encounterId={encounter.id}
          facilityId={encounter.facility.id}
          onClose={() => setReporting(false)}
          onSaved={(issue) => setOpenIssueId(issue.id)}
        />
      )}
    </>
  );
}
