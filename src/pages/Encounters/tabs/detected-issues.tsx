import { AlertCircle, LockKeyhole, Plus, ShieldCheck } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { detectedIssueAccess } from "@/components/DetectedIssue/detectedIssueAccess";
import { DetectedIssueDetail } from "@/components/DetectedIssue/DetectedIssueDetail";
import { DetectedIssueFormDialog } from "@/components/DetectedIssue/DetectedIssueFormDialog";
import {
  DETECTED_ISSUE_PAGE_SIZE,
  DetectedIssueView,
  useDetectedIssueList,
} from "@/components/DetectedIssue/detectedIssueQueries";
import { DetectedIssueRow } from "@/components/DetectedIssue/DetectedIssueRow";
import { DetectedIssueSheet } from "@/components/DetectedIssue/DetectedIssueSheet";
import { useWriteState } from "@/components/DetectedIssue/useWriteState";

import useBreakpoints from "@/hooks/useBreakpoints";
import { useQueryParams } from "@/lib/router/queryParams";
import { detectedIssueListSearch } from "@/lib/router/search/encounter";
import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { isOpenDetectedIssue } from "@/types/emr/detectedIssue/detectedIssue";

const VIEWS = [
  { view: "open", label: "detected_issue_view_open" },
  { view: "closed", label: "detected_issue_view_closed" },
] as const satisfies readonly { view: DetectedIssueView; label: string }[];

/**
 * Every detected issue of the encounter: the open ones, and the history of
 * those that were resolved or withdrawn. Wide screens show the selected issue
 * beside the list; narrow screens open it in a sheet.
 */
export function EncounterDetectedIssuesTab() {
  const { t } = useTranslation();
  const {
    selectedEncounter,
    selectedEncounterId,
    selectedEncounterPermissions,
    patientId,
  } = useEncounter();
  const [params, setParams] = useQueryParams(detectedIssueListSearch);
  const splitView = useBreakpoints({ default: false, xl: true });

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
  const scope = {
    patientId,
    encounterId: selectedEncounterId,
    enabled: canRead,
  };
  // Both lists load at once, although one shows. The History count is the
  // only sign here that the encounter had issues that are now closed, and an
  // action in the detail moves an issue from one list to the other while it
  // stays on screen: both counts must be right at that moment.
  const lists: Record<
    DetectedIssueView,
    ReturnType<typeof useDetectedIssueList>
  > = {
    open: useDetectedIssueList({ ...scope, view: "open" }),
    closed: useDetectedIssueList({ ...scope, view: "closed" }),
  };

  const view: DetectedIssueView = params.issueView ?? "open";
  const list = lists[view];
  // Beside the list there is always room for an issue, so the first one opens
  // by default. It goes into the URL, so that it stays on screen when an
  // action moves it to the other list. A sheet would cover the list, so on a
  // narrow screen an issue waits to be asked for.
  const firstIssueId = list.issues[0]?.id;
  useEffect(() => {
    if (splitView && !params.issue && firstIssueId)
      setParams({ issue: firstIssueId }, { overwrite: false, replace: true });
  }, [splitView, params.issue, firstIssueId, setParams]);

  if (!encounter) return null;

  if (!canRead) {
    return (
      <Empty className="p-6 sm:p-10">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LockKeyhole />
          </EmptyMedia>
          <EmptyTitle>{t("detected_issue_list_access_denied")}</EmptyTitle>
          <EmptyDescription>
            {t("detected_issue_list_access_denied_description")}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const select = (issueId: string | null, replace = false) =>
    setParams({ issue: issueId }, { overwrite: false, replace });
  const selectedId = params.issue;
  const facilityId = encounter.facility.id;

  return (
    <Tabs
      value={view}
      onValueChange={(next) =>
        setParams(
          { issueView: next === "open" ? null : next, issue: null },
          { overwrite: false, replace: true },
        )
      }
      className="gap-3"
      data-cy="detected-issues-tab"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList aria-label={t("detected_issue_views")}>
          {VIEWS.map(({ view: key, label }) => (
            <TabsTrigger key={key} value={key}>
              {t(label)}
              {!lists[key].isLoading && !lists[key].isError && (
                <Badge variant="neutral" size="xs" counter>
                  {lists[key].count}
                </Badge>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        {canWrite && (
          <Button size="sm" onClick={() => setReporting(true)}>
            <Plus aria-hidden="true" />
            {t("detected_issue_report")}
          </Button>
        )}
      </div>

      <TabsContent
        value={view}
        className="grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]"
      >
        <section
          aria-label={t("detected_issue_list")}
          className="min-w-0 overflow-hidden rounded-xl border border-border bg-background"
        >
          {list.isLoading ? (
            <div
              className="space-y-3 p-4"
              role="status"
              aria-label={t("loading")}
            >
              {Array.from({ length: 3 }, (_, index) => (
                <Skeleton key={index} className="h-12 w-full bg-muted" />
              ))}
            </div>
          ) : list.isError ? (
            <Empty className="rounded-none border-0 p-6 sm:p-10" role="alert">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  {list.isDenied ? <LockKeyhole /> : <AlertCircle />}
                </EmptyMedia>
                <EmptyTitle>
                  {t(
                    list.isDenied
                      ? "detected_issue_list_access_denied"
                      : list.isUnavailable
                        ? "detected_issue_list_unavailable"
                        : "detected_issue_list_load_failed",
                  )}
                </EmptyTitle>
                <EmptyDescription>
                  {t(
                    list.isDenied
                      ? "detected_issue_list_access_denied_description"
                      : list.isUnavailable
                        ? "detected_issue_list_unavailable_description"
                        : "detected_issue_load_failed_description",
                  )}
                </EmptyDescription>
              </EmptyHeader>
              {!list.isDenied && !list.isUnavailable && (
                <EmptyContent>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={list.isFetching}
                    onClick={list.refetch}
                  >
                    {t("retry")}
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          ) : list.issues.length === 0 ? (
            <Empty className="rounded-none border-0 p-6 sm:p-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ShieldCheck />
                </EmptyMedia>
                <EmptyTitle>
                  {t(
                    view === "open"
                      ? "detected_issue_none_open"
                      : "detected_issue_none_closed",
                  )}
                </EmptyTitle>
                <EmptyDescription>
                  {t(
                    view === "open"
                      ? "detected_issue_none_open_description"
                      : "detected_issue_none_closed_description",
                  )}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <>
              <ul className="divide-y divide-border">
                {list.issues.map((issue) => (
                  <li key={issue.id}>
                    <DetectedIssueRow
                      issue={issue}
                      selected={issue.id === selectedId}
                      onSelect={() => select(issue.id)}
                    />
                  </li>
                ))}
              </ul>
              {list.count > list.issues.length && (
                <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
                  {t("detected_issue_list_truncated", {
                    limit: DETECTED_ISSUE_PAGE_SIZE,
                  })}
                </p>
              )}
            </>
          )}
        </section>

        {splitView && (
          <section
            aria-label={t("detected_issue")}
            className="min-w-0 rounded-xl border border-border bg-background p-4"
          >
            {selectedId ? (
              <DetectedIssueDetail
                key={selectedId}
                patientId={patientId}
                encounterId={encounter.id}
                issueId={selectedId}
                facilityId={facilityId}
                canWrite={canWrite}
                onOtherEncounter={() => select(null, true)}
              />
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {t("detected_issue_select_to_view")}
              </p>
            )}
          </section>
        )}
      </TabsContent>

      {!splitView && (
        <DetectedIssueSheet
          patientId={patientId}
          encounterId={encounter.id}
          issueId={selectedId}
          facilityId={facilityId}
          canWrite={canWrite}
          onClose={() => select(null, true)}
        />
      )}
      {reporting && (
        <DetectedIssueFormDialog
          patientId={patientId}
          encounterId={encounter.id}
          facilityId={facilityId}
          onClose={() => setReporting(false)}
          onSaved={(issue) =>
            setParams(
              {
                issue: issue.id,
                issueView: isOpenDetectedIssue(issue.status) ? null : "closed",
              },
              { overwrite: false },
            )
          }
        />
      )}
    </Tabs>
  );
}
