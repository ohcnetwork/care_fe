import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { dateQueryString, formatDateTime } from "@/Utils/utils";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { PublicObservation } from "@/types/otp/records";

import {
  ResultStatus,
  formatRange,
  normalRange,
  plainReportName,
  resultStatus,
  resultUnit,
  resultValue,
} from "./reportDisplay";

interface ResultRow {
  key: string;
  name: string;
  value: string;
  unit: string;
  range?: string;
  status?: ResultStatus;
}

interface ResultGroup {
  key: string;
  title: string;
  time: string | null;
  rows: ResultRow[];
}

// Single results are grouped by sample time, so a repeat test does not read
// as a duplicate.
function panelTitle(
  observation: PublicObservation,
  reportTitle: string,
  t: (key: string) => string,
) {
  const title = plainReportName(observation.main_code?.display ?? "");
  return !title || title === reportTitle ? t("results") : title;
}

function groupResults(
  observations: PublicObservation[],
  reportTitle: string,
  t: (key: string) => string,
): ResultGroup[] {
  const groups: ResultGroup[] = [];
  const singles = new Map<string, ResultGroup>();
  const hasPanel = observations.some(
    (observation) => observation.component?.length,
  );

  for (const observation of observations) {
    const time = observation.effective_datetime;
    if (observation.component?.length) {
      groups.push({
        key: observation.id,
        title: panelTitle(observation, reportTitle, t),
        time,
        rows: observation.component.map((component, index) => {
          const range = normalRange(component.reference_range);
          return {
            key: `${observation.id}-${index}`,
            name: plainReportName(component.code?.display || t("observation")),
            value: resultValue(component.value),
            unit: resultUnit(component.value),
            range: range && formatRange(range),
            status: resultStatus(
              component.interpretation,
              component.value,
              range,
            ),
          };
        }),
      });
      continue;
    }

    const timeKey = time ? formatDateTime(time, "yyyy-MM-dd HH:mm") : "none";
    let group = singles.get(timeKey);
    if (!group) {
      group = {
        key: `results-${timeKey}`,
        title: hasPanel ? t("other_results") : t("results"),
        time,
        rows: [],
      };
      singles.set(timeKey, group);
      groups.push(group);
    }
    const range = normalRange(observation.reference_range);
    group.rows.push({
      key: observation.id,
      name: plainReportName(observation.main_code?.display || t("observation")),
      value: resultValue(observation.value),
      unit: resultUnit(observation.value),
      range: range && formatRange(range),
      status: resultStatus(
        observation.interpretation,
        observation.value,
        range,
      ),
    });
  }
  return groups;
}

function StatusBadge({ status }: { status?: ResultStatus }) {
  if (!status) return null;
  const arrow =
    status.direction === "low" ? "↓ " : status.direction === "high" ? "↑ " : "";
  return (
    <Badge
      variant={
        status.tone === "abnormal"
          ? "warning"
          : status.tone === "normal"
            ? "green"
            : "secondary"
      }
      className="shrink-0"
    >
      {arrow}
      {status.label}
    </Badge>
  );
}

function ResultValue({ row }: { row: ResultRow }) {
  const abnormal = row.status?.tone === "abnormal";
  return (
    <span
      className={cn(
        "tabular-nums",
        abnormal && "font-bold text-orange-800 dark:text-orange-300",
      )}
    >
      {row.value || "—"}
      {row.unit && (
        <span className="ml-1 text-sm font-normal text-muted-foreground">
          {row.unit}
        </span>
      )}
    </span>
  );
}

function NoRange() {
  const { t } = useTranslation();
  return (
    <span className="text-xs whitespace-nowrap text-muted-foreground italic">
      {t("no_range")}
    </span>
  );
}

function ResultsTable({ rows }: { rows: ResultRow[] }) {
  const { t } = useTranslation();
  return (
    <div className="hidden overflow-hidden rounded-xl border bg-card shadow-xs sm:block [&>div]:rounded-none [&>div]:border-0">
      <Table className="table-fixed">
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="w-[34%] px-4">{t("test")}</TableHead>
            <TableHead className="w-[22%] px-4 text-right">
              {t("result")}
            </TableHead>
            <TableHead className="w-[26%] px-4 text-right">
              {t("normal_range")}
            </TableHead>
            <TableHead className="w-[18%] px-4 text-right">
              {t("status")}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key} className="hover:bg-transparent">
              <TableCell className="px-4 py-3 font-medium whitespace-normal">
                {row.name}
              </TableCell>
              <TableCell className="px-4 py-3 text-right whitespace-normal">
                <ResultValue row={row} />
              </TableCell>
              <TableCell className="px-4 py-3 text-right whitespace-normal text-muted-foreground tabular-nums">
                {row.range ?? <NoRange />}
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                <StatusBadge status={row.status} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ResultsList({ rows }: { rows: ResultRow[] }) {
  const { t } = useTranslation();
  return (
    <ul className="divide-y rounded-xl border bg-card shadow-xs sm:hidden">
      {rows.map((row) => (
        <li key={row.key} className="space-y-1 px-3.5 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 font-medium wrap-break-word">
              {row.name}
            </span>
            <ResultValue row={row} />
          </div>
          <div className="flex items-center justify-between gap-3">
            {row.range ? (
              <span className="text-sm text-muted-foreground tabular-nums">
                {t("normal_range")} {row.range}
              </span>
            ) : (
              <NoRange />
            )}
            <StatusBadge status={row.status} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PatientReportResults({
  observations,
  reportTitle,
}: {
  observations: PublicObservation[];
  reportTitle: string;
}) {
  const { t } = useTranslation();
  const groups = groupResults(observations, reportTitle, t);
  const outsideRange = groups
    .flatMap((group) => group.rows)
    .filter((row) => row.status?.tone === "abnormal").length;
  const showTimes = new Set(groups.map((group) => group.time ?? "")).size > 1;
  const sampleDays = new Set(
    groups.map((group) => dateQueryString(group.time)),
  );
  const timeFormat = sampleDays.size > 1 ? "dd MMM, hh:mm aaa" : "hh:mm aaa";

  return (
    <div className="space-y-6">
      {outsideRange > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-orange-200 bg-orange-50 p-4 text-orange-900 dark:border-orange-400/30 dark:bg-orange-400/10 dark:text-orange-200">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              {t("outside_range", { count: outsideRange })}
            </p>
            <p className="text-sm">{t("outside_range_description")}</p>
          </div>
        </div>
      )}
      {groups.map((group) => (
        <section key={group.key} className="space-y-2.5">
          <h2 className="text-sm font-semibold text-muted-foreground">
            {group.title}
            {showTimes &&
              group.time &&
              ` · ${t("sample_taken", {
                time: formatDateTime(group.time, timeFormat),
              })}`}
          </h2>
          <ResultsTable rows={group.rows} />
          <ResultsList rows={group.rows} />
        </section>
      ))}
    </div>
  );
}
