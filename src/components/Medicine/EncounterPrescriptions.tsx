import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import {
  EllipsisVertical,
  EyeIcon,
  EyeOffIcon,
  PencilIcon,
  Pill,
  PlusIcon,
  PrinterIcon,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";

import Pagination from "@/components/Common/Pagination";
import { CardListSkeleton } from "@/components/Common/SkeletonLoading";
import { LinkedIssueAlerts } from "@/components/DetectedIssue/LinkedIssueAlerts";
import { LinkedIssueDialogs } from "@/components/DetectedIssue/LinkedIssueDialogs";
import { useLinkedIssues } from "@/components/DetectedIssue/useLinkedIssues";

import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import query from "@/Utils/request/query";
import { HrefLink } from "@/lib/router/HrefLink";
import { navigate } from "@/lib/router/navigate";
import PrescriptionsPreviewTable from "@/pages/Facility/services/pharmacy/components/PrescriptionsPreviewTable";
import { displayMedicationName } from "@/types/emr/medicationRequest/medicationRequest";
import medicationRequestApi from "@/types/emr/medicationRequest/medicationRequestApi";
import prescriptionApi from "@/types/emr/prescription/prescriptionApi";

/**
 * Each prescription loads its medications with its own request, so a page is small.
 */
const PRESCRIPTIONS_PER_PAGE = 5;

interface EncounterPrescriptionsProps {
  patientId: string;
  encounterId: string;
  facilityId?: string;
  canWrite?: boolean;
}

/**
 * The prescriptions of an encounter, newest first, each with its medications.
 */
export default function EncounterPrescriptions({
  patientId,
  encounterId,
  facilityId,
  canWrite = false,
}: EncounterPrescriptionsProps) {
  const { t } = useTranslation();
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ["prescriptions", patientId, encounterId, facilityId, page],
    queryFn: query(prescriptionApi.list, {
      pathParams: { patientId },
      queryParams: {
        encounter: encounterId,
        facility: facilityId,
        limit: PRESCRIPTIONS_PER_PAGE,
        offset: (page - 1) * PRESCRIPTIONS_PER_PAGE,
      },
    }),
    placeholderData: keepPreviousData,
  });

  const searchQuery = search.trim().toLowerCase();

  // A search looks through the whole encounter, not only the page on screen:
  // it reads all the medications of the encounter and keeps the prescriptions
  // with a match. Medications entered in error are hidden, so they do not
  // count.
  const {
    data: encounterMedications,
    isLoading: isSearching,
    isError: searchFailed,
    refetch: retrySearch,
  } = useQuery({
    queryKey: ["medication_requests", patientId, encounterId, "all"],
    queryFn: query.paginated(medicationRequestApi.list, {
      pathParams: { patientId },
      queryParams: {
        encounter: encounterId,
        facility: facilityId,
        medications_only: true,
      },
    }),
    enabled: !!searchQuery,
  });

  const matchingIds = [
    ...new Set(
      (encounterMedications?.results ?? [])
        .filter(
          (medication) =>
            medication.status !== "entered_in_error" &&
            displayMedicationName(medication)
              .toLowerCase()
              .includes(searchQuery),
        )
        .sort((a, b) => b.authored_on.localeCompare(a.authored_on))
        .flatMap((medication) =>
          medication.prescription ? [medication.prescription.id] : [],
        ),
    ),
  ];

  const totalCount = searchQuery ? matchingIds.length : (data?.count ?? 0);
  const prescriptionIds = searchQuery
    ? matchingIds.slice(
        (page - 1) * PRESCRIPTIONS_PER_PAGE,
        page * PRESCRIPTIONS_PER_PAGE,
      )
    : (data?.results ?? []).map(({ id }) => id);

  // The list does not include the medications, so each prescription loads its own.
  const visiblePrescriptions = useQueries({
    queries: prescriptionIds.map((id) => ({
      queryKey: ["prescription", patientId, id],
      queryFn: query(prescriptionApi.get, {
        pathParams: { patientId, id },
        queryParams: { facility: facilityId },
      }),
    })),
    combine: (results) => results.map((result) => result.data),
  });

  // The detected issues that link the orders on screen show as alerts on them.
  const linkedIssues = useLinkedIssues({
    resourceType: "medication_request",
    resourceIds: visiblePrescriptions.flatMap((prescription) =>
      (prescription?.medications ?? []).map(({ id }) => id),
    ),
  });

  const hasPrescriptions = (data?.count ?? 0) > 0;

  return (
    <div className="flex flex-col gap-3 p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="w-full sm:w-64">
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={t("search_medications")}
            disabled={!hasPrescriptions}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!!facilityId && (
            <Button
              asChild
              variant="outline"
              disabled={!hasPrescriptions}
              className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
            >
              <HrefLink href={`../${encounterId}/prescriptions/print`}>
                <PrinterIcon className="size-4" />
                {t("print_all_prescriptions")}
                <ShortcutBadge actionId="print-button" />
              </HrefLink>
            </Button>
          )}
          {canWrite && (
            <Button asChild>
              <HrefLink href="questionnaire/medication_request">
                <PlusIcon className="size-4" />
                {t("create")}
              </HrefLink>
            </Button>
          )}
        </div>
      </div>

      {isLoading || (!!searchQuery && isSearching) ? (
        <CardListSkeleton count={3} />
      ) : !hasPrescriptions ? (
        <EmptyState
          icon={<Pill className="text-primary size-6" />}
          title={t("no_prescriptions")}
          description={t("no_medications_prescribed")}
        />
      ) : searchQuery && searchFailed ? (
        // A failed search must not read as "no matches".
        <EmptyState
          icon={<Pill className="text-primary size-6" />}
          title={t("could_not_load_medications")}
          action={
            <Button variant="outline" onClick={() => retrySearch()}>
              {t("try_again")}
            </Button>
          }
        />
      ) : visiblePrescriptions.length === 0 ? (
        <EmptyState
          icon={<Pill className="text-primary size-6" />}
          title={t("no_matches_found")}
          description={t("no_medications_match_query", { searchQuery: search })}
        />
      ) : (
        <PrescriptionsPreviewTable
          prescriptions={visiblePrescriptions}
          filters={{ medicationSearch: searchQuery }}
          hideLocation
          hideDispense
          hideEnteredInError
          renderMedicationNote={(medication) => (
            <LinkedIssueAlerts
              issues={linkedIssues.issuesByRecord[medication.id]}
              onOpen={linkedIssues.openIssue}
            />
          )}
          renderActions={(prescription, enteredInError) => (
            <>
              {canWrite && (
                <Button variant="outline" size="sm" asChild>
                  <HrefLink
                    href={`questionnaire/medication_request?prescription=${prescription.id}`}
                  >
                    <PencilIcon className="size-4" />
                    {t("edit")}
                  </HrefLink>
                </Button>
              )}
              {(!!facilityId || enteredInError.count > 0) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label={t("more_actions")}
                    >
                      <EllipsisVertical />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {!!facilityId && (
                      <DropdownMenuItem
                        onSelect={() =>
                          navigate({
                            to: "/facility/$facilityId/patient/$patientId/prescription/$prescriptionId/print",
                            params: {
                              facilityId,
                              patientId,
                              prescriptionId: prescription.id,
                            },
                          })
                        }
                      >
                        <PrinterIcon />
                        {t("print_prescription")}
                      </DropdownMenuItem>
                    )}
                    {enteredInError.count > 0 && (
                      <DropdownMenuItem
                        onSelect={() =>
                          enteredInError.setShown(!enteredInError.shown)
                        }
                      >
                        {enteredInError.shown ? <EyeOffIcon /> : <EyeIcon />}
                        {enteredInError.shown
                          ? t("hide_entered_in_error")
                          : t("show_entered_in_error", {
                              count: enteredInError.count,
                            })}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          )}
        />
      )}

      {totalCount > PRESCRIPTIONS_PER_PAGE && (
        <Pagination
          data={{ totalCount }}
          cPage={page}
          defaultPerPage={PRESCRIPTIONS_PER_PAGE}
          onChange={setPage}
        />
      )}
      {linkedIssues.dialogs && <LinkedIssueDialogs {...linkedIssues.dialogs} />}
    </div>
  );
}
