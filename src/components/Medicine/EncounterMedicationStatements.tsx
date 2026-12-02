import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ClipboardList, PlusIcon } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import MultiFilter from "@/components/ui/multi-filter/MultiFilter";
import { medicationStatementStatusFilter } from "@/components/ui/multi-filter/filterConfigs";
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

import query from "@/Utils/request/query";
import { formatName } from "@/Utils/utils";
import { HrefLink } from "@/lib/router/HrefLink";
import {
  MEDICATION_STATEMENT_STATUS_STYLES,
  MedicationStatementRead,
} from "@/types/emr/medicationStatement";
import medicationStatementApi from "@/types/emr/medicationStatement/medicationStatementApi";

const medicationName = (statement: MedicationStatementRead) =>
  statement.medication.display ?? statement.medication.code;

const formatDate = (date?: string) =>
  date ? format(date, "dd/MM/yyyy") : undefined;

interface EncounterMedicationStatementsProps {
  patientId: string;
  canWrite?: boolean;
}

/**
 * The medication statements of a patient: the medicines the patient reports
 * taking, from all encounters.
 */
export default function EncounterMedicationStatements({
  patientId,
  canWrite = false,
}: EncounterMedicationStatementsProps) {
  const { t } = useTranslation();
  // Built here, not at module load: the labels need the loaded translations.
  const statusFilters = React.useMemo(
    () => [medicationStatementStatusFilter("status", "multi")],
    [],
  );
  const [search, setSearch] = React.useState("");

  // No status selected shows every statement that was not entered in error.
  const [statuses, setStatuses] = React.useState<string[]>([]);
  const {
    selectedFilters,
    handleFilterChange,
    handleOperationChange,
    handleClearAll,
    handleClearFilter,
  } = useMultiFilterState(statusFilters, (filters) =>
    setStatuses((filters.status as string[] | undefined) ?? []),
  );

  // A patient has few statements: load them all, then filter here.
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["medication_statements", patientId, "all"],
    queryFn: query.paginated(medicationStatementApi.list, {
      pathParams: { patientId },
    }),
  });

  const searchQuery = search.trim().toLowerCase();
  const statements = (data?.results ?? []).filter(
    (statement) =>
      (statuses.length === 0
        ? statement.status !== "entered_in_error"
        : statuses.includes(statement.status)) &&
      medicationName(statement).toLowerCase().includes(searchQuery),
  );

  const createButton = canWrite && (
    <Button asChild>
      <HrefLink href="questionnaire/medication_statement">
        <PlusIcon className="size-4" />
        {t("record_medication_statement")}
      </HrefLink>
    </Button>
  );

  if (isLoading) {
    return (
      <div className="p-2">
        <TableSkeleton count={5} />
      </div>
    );
  }

  if (isError) {
    // A failed load must not read as "no statements".
    return (
      <div className="p-2">
        <EmptyState
          icon={<ClipboardList className="text-primary size-6" />}
          title={t("could_not_load_medication_statements")}
          action={
            <Button variant="outline" onClick={() => refetch()}>
              {t("try_again")}
            </Button>
          }
        />
      </div>
    );
  }

  if (!data?.results.length) {
    return (
      <div className="p-2">
        <EmptyState
          icon={<ClipboardList className="text-primary size-6" />}
          title={t("no_medication_statements")}
          description={t("no_medication_statements_description")}
          action={createButton}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 p-2">
      {/* One wrapping row: on a narrow screen the search takes a full line and
          the filter and the create button share the next one. */}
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
        />
        <div className="ml-auto">{createButton}</div>
      </div>

      {statements.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="text-primary size-6" />}
          title={t("no_matches_found")}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="bg-gray-100 hover:bg-gray-100">
              <TableHead className="text-gray-700">{t("medicine")}</TableHead>
              <TableHead className="text-gray-700">{t("dosage")}</TableHead>
              <TableHead className="text-gray-700">
                {t("medication_taken_between")}
              </TableHead>
              <TableHead className="text-gray-700">{t("reason")}</TableHead>
              <TableHead className="text-gray-700">{t("logged_by")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {statements.map((statement) => {
              const enteredInError = statement.status === "entered_in_error";
              const start = formatDate(statement.effective_period?.start);
              const end = formatDate(statement.effective_period?.end);
              return (
                <TableRow key={statement.id} className="bg-white align-top">
                  <TableCell className="min-w-48 whitespace-normal">
                    <div className="flex flex-col items-start gap-1">
                      <span
                        className={cn(
                          "text-base font-semibold text-gray-950 wrap-break-word",
                          enteredInError && "text-gray-500 line-through",
                        )}
                      >
                        {medicationName(statement)}
                      </span>
                      {statement.status !== "active" && (
                        <Badge
                          variant={
                            MEDICATION_STATEMENT_STATUS_STYLES[statement.status]
                          }
                        >
                          {t(`medication_status__${statement.status}`)}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell
                    className={cn(
                      "min-w-40 whitespace-normal",
                      enteredInError && "opacity-60",
                    )}
                  >
                    <div className="text-sm font-medium text-gray-950">
                      {statement.dosage_text || "-"}
                    </div>
                    {statement.note && (
                      <div className="text-sm whitespace-pre-wrap text-gray-700">
                        {statement.note}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap text-gray-950">
                    {start || end
                      ? `${start ?? "-"} – ${end ?? t("ongoing")}`
                      : "-"}
                  </TableCell>
                  <TableCell className="text-sm whitespace-normal text-gray-950">
                    {statement.reason || "-"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="text-sm font-medium text-gray-950">
                      {formatName(statement.created_by)}
                    </div>
                    <div className="text-sm text-gray-700">
                      {format(statement.created_date, "dd/MM/yyyy")}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
