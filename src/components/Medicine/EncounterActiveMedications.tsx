import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Pill, PrinterIcon, ShieldAlert } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { EmptyState } from "@/components/Common/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import MultiFilter from "@/components/ui/multi-filter/MultiFilter";
import { medicationRequestStatusFilter } from "@/components/ui/multi-filter/filterConfigs";
import useMultiFilterState from "@/components/ui/multi-filter/utils/useMultiFilterState";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { TableSkeleton } from "@/components/Common/SkeletonLoading";
import { LinkedIssueAlerts } from "@/components/DetectedIssue/LinkedIssueAlerts";
import { LinkedIssueDialogs } from "@/components/DetectedIssue/LinkedIssueDialogs";
import { useLinkedIssues } from "@/components/DetectedIssue/useLinkedIssues";
import { MedicationDosageSummary } from "@/components/Medicine/MedicationDosageSummary";
import { MedicationStatusMenu } from "@/components/Medicine/MedicationStatusMenu";

import query from "@/Utils/request/query";
import { formatName } from "@/Utils/utils";
import { ButtonHrefLink } from "@/components/Common/ButtonHrefLink";
import {
  displayMedicationName,
  MEDICATION_REQUEST_STATUS_COLORS,
} from "@/types/emr/medicationRequest/medicationRequest";
import medicationRequestApi from "@/types/emr/medicationRequest/medicationRequestApi";

/** The medications in effect: active, or on hold for now. */
const DEFAULT_STATUSES = { status: ["active", "on_hold"] };

interface EncounterActiveMedicationsProps {
  patientId: string;
  encounterId: string;
  facilityId?: string;
  canWrite?: boolean;
}

/**
 * The medications of an encounter, from all of its prescriptions. Shows the
 * active and on-hold ones unless a different status is selected.
 */
export default function EncounterActiveMedications({
  patientId,
  encounterId,
  facilityId,
  canWrite = false,
}: EncounterActiveMedicationsProps) {
  const { t } = useTranslation();
  // Built here, not at module load: the labels need the loaded translations.
  const statusFilters = React.useMemo(
    () => [medicationRequestStatusFilter("status", "multi")],
    [],
  );
  const [search, setSearch] = React.useState("");
  // No status selected shows the medications of every status.
  const [statuses, setStatuses] = React.useState<string[]>(
    DEFAULT_STATUSES.status,
  );
  const {
    selectedFilters,
    handleFilterChange,
    handleOperationChange,
    handleClearAll,
    handleClearFilter,
  } = useMultiFilterState(
    statusFilters,
    (filters) => setStatuses((filters.status as string[] | undefined) ?? []),
    DEFAULT_STATUSES,
  );

  // An encounter has few medications: load them all, then filter here.
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["medication_requests", patientId, encounterId, "all"],
    queryFn: query.paginated(medicationRequestApi.list, {
      pathParams: { patientId },
      queryParams: {
        encounter: encounterId,
        facility: facilityId,
        medications_only: true,
      },
    }),
  });

  // The detected issues that link these orders show as alerts on them.
  const linkedIssues = useLinkedIssues({
    resourceType: "medication_request",
    resourceIds: (data?.results ?? []).map(({ id }) => id),
  });
  const hasActions = canWrite || !!linkedIssues.reportIssue;

  const searchQuery = search.trim().toLowerCase();
  const medications = (data?.results ?? []).filter(
    (medication) =>
      (statuses.length === 0 || statuses.includes(medication.status)) &&
      displayMedicationName(medication).toLowerCase().includes(searchQuery),
  );

  return (
    <div className="flex flex-col gap-3 p-2">
      {/* One wrapping row: on a narrow screen the search takes a full line and
          the filter and Print share the next one. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-64">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("search_medications")}
          />
        </div>
        <MultiFilter
          compact
          selectedFilters={selectedFilters}
          onFilterChange={handleFilterChange}
          onOperationChange={handleOperationChange}
          onClearAll={handleClearAll}
          onClearFilter={handleClearFilter}
          facilityId={facilityId}
        />
        {!!facilityId && (
          <ButtonHrefLink
            variant="outline"
            className="ml-auto"
            href={`../${encounterId}/prescriptions/print`}
          >
            <PrinterIcon className="size-4" />
            {t("print")}
          </ButtonHrefLink>
        )}
      </div>

      {isLoading ? (
        <TableSkeleton count={5} />
      ) : isError ? (
        // A failed load must not read as "no medications".
        <EmptyState
          icon={<Pill className="text-primary size-6" />}
          title={t("could_not_load_medications")}
          action={
            <Button variant="outline" onClick={() => refetch()}>
              {t("try_again")}
            </Button>
          }
        />
      ) : medications.length === 0 ? (
        <EmptyState
          icon={<Pill className="text-primary size-6" />}
          title={searchQuery ? t("no_matches_found") : t("no_medications")}
          description={
            searchQuery
              ? t("no_medications_match_query", { searchQuery: search })
              : undefined
          }
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="bg-gray-100 hover:bg-gray-100">
              <TableHead className="w-2/5 text-gray-700">
                {t("medicine")}
              </TableHead>
              <TableHead className="w-2/5 text-gray-700">
                {t("dose")} · {t("schedule")} · {t("duration")} /{" "}
                {t("instructions")}
              </TableHead>
              <TableHead className="text-gray-700">{t("prescribed")}</TableHead>
              {hasActions && (
                <TableHead className="w-0">
                  <span className="sr-only">{t("actions")}</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {medications.map((medication) => {
              const enteredInError = medication.status === "entered_in_error";
              return (
                <TableRow key={medication.id} className="bg-white align-top">
                  <TableCell className="min-w-48 whitespace-normal">
                    <div className="flex flex-col items-start gap-1">
                      <span
                        className={cn(
                          "text-base font-semibold text-gray-950 wrap-break-word",
                          enteredInError && "text-gray-500 line-through",
                        )}
                      >
                        {displayMedicationName(medication)}
                      </span>
                      {medication.status !== "active" && (
                        <Badge
                          variant={
                            MEDICATION_REQUEST_STATUS_COLORS[medication.status]
                          }
                        >
                          {t(medication.status)}
                        </Badge>
                      )}
                      <LinkedIssueAlerts
                        issues={linkedIssues.issuesByRecord[medication.id]}
                        onOpen={linkedIssues.openIssue}
                      />
                    </div>
                  </TableCell>
                  <TableCell
                    className={cn(
                      "whitespace-normal",
                      enteredInError && "opacity-60",
                    )}
                  >
                    <MedicationDosageSummary medication={medication} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="text-sm font-medium text-gray-950">
                      {format(medication.authored_on, "dd/MM/yyyy")}
                    </div>
                    <div className="text-sm text-gray-700">
                      {formatName(
                        medication.requester ?? medication.created_by,
                      )}
                    </div>
                  </TableCell>
                  {hasActions && (
                    <TableCell>
                      {/* Without clinical write access the menu only reports. */}
                      <MedicationStatusMenu
                        patientId={patientId}
                        medications={canWrite ? [medication] : []}
                      >
                        {linkedIssues.reportIssue && !enteredInError && (
                          <DropdownMenuItem
                            onSelect={() =>
                              linkedIssues.reportIssue?.({
                                resource_type: "medication_request",
                                resource_id: medication.id,
                                title: displayMedicationName(medication),
                              })
                            }
                          >
                            <ShieldAlert />
                            {t("detected_issue_report")}
                          </DropdownMenuItem>
                        )}
                      </MedicationStatusMenu>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {linkedIssues.dialogs && <LinkedIssueDialogs {...linkedIssues.dialogs} />}
    </div>
  );
}
