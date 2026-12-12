import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import type { TFunction } from "i18next";
import { Ban, History, Plus } from "lucide-react";
import { ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";

import { ObservationDetailSheet } from "@/components/Common/Charts/ObservationDetailSheet";
import { ClinicalListError } from "@/components/Patient/Common/ClinicalListError";
import { EncounterAccordionLayout } from "@/components/Patient/EncounterAccordionLayout";

import { plotsConfigQueryOptions } from "@/pages/Encounters/utils/plotsConfigQuery";
import {
  AddVitalsSheet,
  refreshObservations,
  vitalEntries,
} from "@/pages/Encounters/widgets/AddVitalsSheet";
import { usePlotSubject } from "@/pages/Encounters/widgets/usePlotSubject";
import type { Code } from "@/types/base/code/code";
import {
  ObservationAnalyzeGroup,
  ObservationListRead,
  ObservationReferenceRange,
  ObservationStatus,
  QuestionnaireSubmitResultValue,
} from "@/types/emr/observation/observation";
import observationApi from "@/types/emr/observation/observationApi";
import {
  standardVitalRows,
  vitalCodeKey,
  vitalRowsFromCodes,
  type VitalRowSpec,
} from "@/types/workspace/standardVitals";
import { vitalsConfigSchema } from "@/types/workspace/widgetConfigSchemas";
import { vitalRowsFromConfig } from "@/types/workspace/widgetMeasurements";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { formatDateTime, formatName } from "@/Utils/utils";

import { formatRange, formatValue } from "@/components/Plots/plotAxis";
import { PlotFlagChip } from "@/components/Plots/PlotFlagChip";
import { PlotFlagGlyph } from "@/components/Plots/PlotFlagGlyph";
import {
  classifyValue,
  effectiveBounds,
  interpretationSeverity,
  matchQualifiedRange,
  normalBand,
  type ReadingFlag as PlotReadingFlag,
  type RangeSubject,
  resolveReadingReference,
  toBands,
  unitsMatch,
} from "@/components/Plots/referenceRange";

interface EncounterVitalsWidgetProps {
  patientId: string;
  /** Omit on history pages to show the patient's latest readings. */
  encounterId?: string;
  canRead: boolean;
  /** Without write access, the panel offers no add or correct actions. */
  readOnly?: boolean;
  title?: string;
  showEmpty?: boolean;
  config?: Record<string, unknown>;
}

export function EncounterVitalsWidget({
  patientId,
  encounterId,
  canRead: canReadClinicalData,
  readOnly = true,
  title,
  showEmpty = false,
  config = {},
}: EncounterVitalsWidgetProps) {
  const { t } = useTranslation();
  const parsedConfig = vitalsConfigSchema.safeParse(config);
  const configuredRows = parsedConfig.data?.rows;
  const configuredCodes = parsedConfig.data?.codes;
  const configured = !!configuredRows || !!configuredCodes;
  const defaults = useDefaultVitalRows(
    canReadClinicalData && parsedConfig.success && !configured,
  );

  if (!canReadClinicalData) return null;
  const heading = title ?? t("vitals");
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
  if (!configured && (defaults.isLoading || defaults.isError)) {
    return (
      <VitalsPanel title={heading}>
        {defaults.isError ? (
          <ClinicalListError
            isFetching={defaults.isFetching}
            onRetry={defaults.refetch}
          />
        ) : (
          <div role="status" aria-label={t("loading")}>
            <Skeleton className="h-24 w-full" />
          </div>
        )}
      </VitalsPanel>
    );
  }

  return (
    <VitalsMatrix
      patientId={patientId}
      encounterId={encounterId}
      specs={
        configuredRows
          ? vitalRowsFromConfig(configuredRows)
          : configuredCodes
            ? vitalRowsFromCodes(configuredCodes)
            : (defaults.data ?? [])
      }
      title={heading}
      showEmpty={showEmpty}
      readOnly={readOnly || !encounterId}
    />
  );
}

// Fetch per code so frequently recorded vitals don't crowd out others.
// Fetch extra readings because the API sorts by last update time,
// while the table sorts by measurement time.
const READINGS_PER_CODE = 8;
const VISIBLE_READINGS = 4;
const VALID_READING_STATUSES = Object.values(ObservationStatus)
  .filter((status) => status !== ObservationStatus.ENTERED_IN_ERROR)
  .join(",");

type ReadingFlag = "high" | "low" | "abnormal";

interface VitalCell {
  observation: ObservationListRead;
  text: string;
  unit?: string;
  flag?: ReadingFlag;
  interpretation?: string;
  critical?: boolean;
}

interface VitalRow {
  code: Code;
  codes: Code[];
  label: string;
  /** The row's configuration: unit, ranges and precision. */
  spec: VitalRowSpec;
  latest?: ObservationListRead;
  unit?: string;
  range?: string;
  cells: Map<number, VitalCell>;
}

interface VitalColumn {
  key: number;
  time: string;
}

function minuteKey(observation: ObservationListRead) {
  return Math.floor(Date.parse(observation.effective_datetime) / 60_000);
}

function codingText(value: QuestionnaireSubmitResultValue) {
  return value.coding?.display || value.coding?.code || undefined;
}

function readingValue(observation: ObservationListRead) {
  const raw = observation.value.value;
  if (raw !== null && raw !== undefined && raw !== "") {
    return { text: String(raw), unit: observation.value.unit?.code };
  }
  const coded = codingText(observation.value);
  if (coded) return { text: coded, unit: undefined };
  const components =
    observation.component
      ?.map((component) => component.value.value || codingText(component.value))
      .filter((value) => value !== null && value !== undefined && value !== "")
      .map(String) ?? [];
  return {
    text: components.join("/"),
    unit: observation.component?.[0]?.value.unit?.code,
  };
}

// FHIR ObservationInterpretation codes encode direction (H, HH, HU / L, LL,
// LU); anything else that the backend highlighted is abnormal without one.
function readingFlag(observation: ObservationListRead) {
  const interpretation = [
    observation.interpretation,
    ...(observation.component?.map((component) => component.interpretation) ??
      []),
  ].find((item) => item?.highlight);
  if (!interpretation) return undefined;
  const code = interpretation.code?.code?.toUpperCase() ?? "";
  const flag: ReadingFlag = code.startsWith("H")
    ? "high"
    : code.startsWith("L")
      ? "low"
      : "abnormal";
  return {
    flag,
    interpretation: interpretation.display,
    critical: interpretationSeverity(interpretation).severity === "critical",
  };
}

function normalRangeText(ranges?: ObservationReferenceRange[]) {
  const range = ranges?.find(
    (item) =>
      !item.interpretation?.highlight &&
      (item.min !== undefined || item.max !== undefined),
  );
  if (!range) return undefined;
  if (range.min !== undefined && range.max !== undefined)
    return `${range.min}–${range.max}`;
  return range.max !== undefined ? `<${range.max}` : `>${range.min}`;
}

function rangeText(observation: ObservationListRead) {
  if (observation.component?.length) {
    const parts = observation.component.map((component) =>
      normalRangeText(component.reference_range),
    );
    return parts.some(Boolean)
      ? parts.map((part) => part ?? "–").join(" / ")
      : undefined;
  }
  return normalRangeText(observation.reference_range);
}

// A row's own ranges flag readings that were recorded without ranges.
function configuredFlag(
  observation: ObservationListRead,
  spec: VitalRowSpec,
  subject: RangeSubject,
): Pick<VitalCell, "flag" | "interpretation" | "critical"> | undefined {
  const raw = observation.value.value;
  if (
    !spec.qualifiedRanges?.length ||
    raw === null ||
    raw === undefined ||
    raw === ""
  )
    return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) return undefined;
  const reference = resolveReadingReference({
    recordedRanges: observation.reference_range,
    qualifiedRanges: spec.qualifiedRanges,
    readingUnit: observation.value.unit,
    configuredUnit: spec.unit,
    subject,
    time: Date.parse(observation.effective_datetime),
    readingEncounter: observation.encounter,
  });
  // Ranges recorded with a reading come with the server's reading of them,
  // which did not highlight this one.
  if (reference.source === "observation" && observation.interpretation?.display)
    return undefined;
  const flag = classifyValue(value, reference.bands);
  if (!flag || flag.severity === "normal") return undefined;
  return {
    flag: flag.direction ?? "abnormal",
    interpretation: flag.interpretation?.display,
    critical: flag.severity === "critical",
  };
}

// The row's own ranges for the patient now, as the latest reading would take them.
function configuredRangeText(spec: VitalRowSpec, subject: RangeSubject) {
  const set = matchQualifiedRange(
    spec.qualifiedRanges ?? [],
    subject,
    Date.now(),
    subject.encounter?.id,
  );
  const bands = toBands(set?.ranges ?? []);
  const normal = normalBand(bands);
  return normal
    ? formatRange(effectiveBounds(normal, bands), spec.precision)
    : undefined;
}

// Rounds a plain number to the row's decimal places; other values stay as recorded.
function withPrecision(text: string, precision?: number) {
  const value = Number(text);
  return precision === undefined || text === "" || !Number.isFinite(value)
    ? text
    : formatValue(value, precision);
}

function buildMatrix(
  groups: ObservationAnalyzeGroup[],
  specs: VitalRowSpec[],
  subject: RangeSubject,
) {
  const columns = new Map<number, VitalColumn>();
  const rows: VitalRow[] = specs.map((spec) => {
    const { code, codes } = spec;
    const keys = new Set(codes.map(vitalCodeKey));
    const readings = groups
      .filter((group) => keys.has(vitalCodeKey(group.code)))
      .flatMap((group) => group.results)
      .filter(
        (observation) =>
          observation.status !== ObservationStatus.ENTERED_IN_ERROR,
      )
      .sort(
        (a, b) =>
          Date.parse(b.effective_datetime) - Date.parse(a.effective_datetime),
      );
    const cells = new Map<number, VitalCell>();
    for (const observation of readings) {
      const key = minuteKey(observation);
      if (cells.has(key)) continue;
      const value = readingValue(observation);
      cells.set(key, {
        observation,
        ...value,
        text: withPrecision(value.text, spec.precision),
        ...(readingFlag(observation) ??
          configuredFlag(observation, spec, subject)),
      });
      if (!columns.has(key))
        columns.set(key, { key, time: observation.effective_datetime });
    }
    const latest = readings[0];
    const latestUnit = latest?.value.unit ?? latest?.component?.[0]?.value.unit;
    return {
      code,
      codes,
      label: spec.label || code.display || code.code,
      spec,
      latest,
      unit: (latest ? readingValue(latest).unit : undefined) ?? spec.unit?.code,
      // The row's own ranges are in its unit, so they are not shown beside a
      // reading in another unit.
      range:
        (latest ? rangeText(latest) : undefined) ??
        (unitsMatch(latestUnit, spec.unit)
          ? configuredRangeText(spec, subject)
          : undefined),
      cells,
    };
  });
  const sortedColumns = [...columns.values()].sort((a, b) => b.key - a.key);
  return { rows, columns: sortedColumns };
}

function useDefaultVitalRows(enabled: boolean) {
  return useQuery({
    ...plotsConfigQueryOptions,
    select: standardVitalRows,
    enabled,
  });
}

function VitalsPanel({
  title,
  actions,
  overlays,
  children,
}: {
  title: string;
  actions?: ReactNode;
  /** Sheets and dialogs; kept outside the panel so collapsing keeps them. */
  overlays?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="min-w-0">
      <EncounterAccordionLayout
        title={title}
        readOnly
        presentation="panel"
        className="overflow-hidden"
        actionButton={actions}
      >
        {children}
      </EncounterAccordionLayout>
      {overlays}
    </section>
  );
}

function VitalsMatrix({
  patientId,
  encounterId,
  specs,
  title,
  showEmpty,
  readOnly,
}: {
  patientId: string;
  encounterId?: string;
  specs: VitalRowSpec[];
  title: string;
  showEmpty: boolean;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [abnormalOnly, setAbnormalOnly] = useState(false);
  const [adding, setAdding] = useState(false);
  const [errorTarget, setErrorTarget] = useState<{
    row: VitalRow;
    cell: VitalCell;
  }>();
  const codes = useMemo(
    () =>
      specs
        .flatMap((spec) => spec.codes)
        .filter(
          (code, index, all) =>
            all.findIndex(
              (other) => vitalCodeKey(other) === vitalCodeKey(code),
            ) === index,
        ),
    [specs],
  );
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: [
      "observations",
      patientId,
      encounterId,
      "latest",
      codes.map(vitalCodeKey),
    ],
    queryFn: query(observationApi.analyse, {
      pathParams: { patientId },
      queryParams: { encounter: encounterId, status: VALID_READING_STATUSES },
      body: { codes, page_size: READINGS_PER_CODE },
      silent: true,
    }),
    enabled: codes.length > 0,
  });
  const { patient, encounter } = usePlotSubject(patientId, encounterId);
  const subject = useMemo(() => ({ patient, encounter }), [patient, encounter]);
  const { rows, columns } = useMemo(
    () => buildMatrix(data?.results ?? [], specs, subject),
    [specs, data?.results, subject],
  );
  const visibleColumns = columns.slice(0, VISIBLE_READINGS);
  const isAbnormal = (row: VitalRow) =>
    visibleColumns.some((column) => row.cells.get(column.key)?.flag);
  const abnormalRows = rows.filter(isAbnormal).length;
  const shownRows =
    abnormalOnly && abnormalRows ? rows.filter(isAbnormal) : rows;
  const loading = isLoading && codes.length > 0;
  const entries = useMemo(() => vitalEntries(rows), [rows]);
  const writable = !readOnly && !!encounterId;
  const canAdd = writable && !loading && !isError && entries.length > 0;
  const markError = useMutation({
    mutationFn: (id: string) =>
      mutate(observationApi.delete, { pathParams: { patientId, id } })(
        undefined,
      ),
    onSuccess: () => {
      refreshObservations(queryClient, patientId);
      toast.success(t("vitals_marked_entered_in_error"));
      setErrorTarget(undefined);
    },
  });

  if (!loading && !isError && !columns.length && !showEmpty && !canAdd)
    return null;

  const latestCell = visibleColumns[0]
    ? rows
        .map((row) => row.cells.get(visibleColumns[0].key))
        .find((cell) => cell)
    : undefined;
  const latestBy = latestCell
    ? formatName(
        latestCell.observation.data_entered_by ??
          latestCell.observation.created_by,
      )
    : undefined;

  // An empty panel offers the add action in its body instead.
  const hasActions = columns.length > 0;
  const actions = hasActions ? (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
      {abnormalRows > 0 && (
        <label className="flex cursor-pointer items-center gap-2 text-xs text-soft-foreground">
          <Switch
            size="sm"
            checked={abnormalOnly}
            onCheckedChange={setAbnormalOnly}
          />
          {t("workspace_vitals_abnormal_only")}
        </label>
      )}
      {columns.length > 0 && (
        <ObservationDetailSheet
          codes={codes}
          title={title}
          patientId={patientId}
          encounterId={encounterId}
          trigger={
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 px-2 text-xs text-soft-foreground"
            >
              <History className="size-3.5" aria-hidden="true" />
              {t("workspace_vitals_all_readings")}
            </Button>
          }
        />
      )}
      {canAdd && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 px-2 text-xs"
          onClick={() => setAdding(true)}
        >
          <Plus className="size-3.5" aria-hidden="true" />
          {t("vitals_add")}
        </Button>
      )}
    </div>
  ) : undefined;
  const errorReading = errorTarget?.cell;

  const overlays = (
    <>
      {writable && encounterId && (
        <AddVitalsSheet
          open={adding}
          onOpenChange={setAdding}
          patientId={patientId}
          encounterId={encounterId}
          entries={entries}
          subject={subject}
        />
      )}
      <AlertDialog
        open={!!errorTarget}
        onOpenChange={(open) => {
          if (!open && !markError.isPending) setErrorTarget(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("vitals_mark_entered_in_error_title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("vitals_mark_entered_in_error_description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {errorTarget && errorReading && (
            <div className="mx-4 mb-4 rounded-lg border border-border bg-muted-background px-3 py-2.5 text-sm md:mx-6 md:mb-6">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium text-foreground">
                  {errorTarget.row.label}
                </span>
                <span className="text-base font-semibold whitespace-nowrap text-foreground tabular-nums">
                  {errorReading.text}
                  {(errorReading.observation.value.unit?.display ||
                    errorReading.unit) && (
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      {errorReading.observation.value.unit?.display ||
                        errorReading.unit}
                    </span>
                  )}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {[
                  formatDateTime(errorReading.observation.effective_datetime),
                  t("vitals_entered_by", {
                    name: formatName(
                      errorReading.observation.data_entered_by ??
                        errorReading.observation.created_by,
                    ),
                  }),
                ].join(" · ")}
              </p>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={markError.isPending}>
              {t("cancel")}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={markError.isPending}
              onClick={() => {
                if (errorReading) markError.mutate(errorReading.observation.id);
              }}
            >
              {markError.isPending && (
                <Spinner className="size-4 animate-spin" aria-hidden="true" />
              )}
              {t("vitals_mark_entered_in_error")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return (
    <VitalsPanel title={title} actions={actions} overlays={overlays}>
      {loading ? (
        <div role="status" aria-label={t("loading")}>
          <Skeleton className="h-24 w-full" />
        </div>
      ) : isError ? (
        <ClinicalListError isFetching={isFetching} onRetry={refetch} />
      ) : !columns.length ? (
        canAdd ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-1 py-1.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">
                {t("no_vitals_recorded")}
              </p>
              <p className="text-xs text-soft-foreground">
                {t("vitals_empty_description")}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setAdding(true)}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              {t("vitals_add")}
            </Button>
          </div>
        ) : (
          <p className="p-2 text-sm text-soft-foreground">
            {t("no_vitals_recorded")}
          </p>
        )
      ) : (
        <div className="-mx-2 -mb-2 min-w-0">
          <p className="px-3 pb-2 text-xs text-soft-foreground">
            {t("workspace_vitals_matrix_summary", {
              count: visibleColumns.length,
              name: latestBy,
            })}
          </p>
          <div
            tabIndex={0}
            className="min-w-0 max-w-full overflow-x-auto focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table className="w-full border-separate border-spacing-0 text-sm">
              <caption className="sr-only">{title}</caption>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-10 border-y border-border bg-card px-3 py-2 text-left text-xs font-medium text-soft-foreground"
                  >
                    {t("component")}
                  </th>
                  {visibleColumns.map((column, index) => (
                    <th
                      key={column.key}
                      scope="col"
                      aria-label={
                        index === 0
                          ? `${t("workspace_vitals_latest")} ${columnLabel(column.time, visibleColumns[index - 1]?.time, t)}`
                          : undefined
                      }
                      className={cn(
                        "border-y border-border px-3 py-2 text-right text-xs font-medium whitespace-nowrap",
                        index === 0
                          ? "bg-primary/5 text-primary"
                          : "text-soft-foreground",
                      )}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {index === 0 && (
                          <span
                            aria-hidden="true"
                            className="size-1.5 rounded-full bg-primary"
                          />
                        )}
                        <time
                          dateTime={column.time}
                          title={formatDateTime(column.time)}
                        >
                          {columnLabel(
                            column.time,
                            visibleColumns[index - 1]?.time,
                            t,
                          )}
                        </time>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shownRows.map((row) => (
                  <tr key={vitalCodeKey(row.code)}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-b border-soft-border bg-card px-3 py-2 text-left font-normal"
                    >
                      {/* In a narrow column the range goes under the name,
                          so the name column leaves room for the latest
                          reading. */}
                      <div className="flex min-w-28 flex-wrap items-baseline justify-between gap-x-3">
                        <ObservationDetailSheet
                          codes={row.codes}
                          title={row.label}
                          patientId={patientId}
                          encounterId={encounterId}
                          trigger={
                            <button
                              type="button"
                              className="rounded-sm text-left font-medium text-foreground underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              {row.label}
                            </button>
                          }
                        />
                        {(row.range || row.unit) && (
                          <span className="text-xs whitespace-nowrap text-placeholder-foreground">
                            {row.range
                              ? `(${[row.range, row.unit].filter(Boolean).join(" ")})`
                              : row.unit}
                          </span>
                        )}
                      </div>
                    </th>
                    {visibleColumns.map((column, index) => (
                      <VitalMatrixCell
                        key={column.key}
                        cell={row.cells.get(column.key)}
                        label={row.label}
                        rowUnit={row.unit}
                        latest={index === 0}
                        onMarkError={
                          writable
                            ? (cell) => setErrorTarget({ row, cell })
                            : undefined
                        }
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </VitalsPanel>
  );
}

function columnLabel(time: string, previous: string | undefined, t: TFunction) {
  const date = dayjs(time);
  const clock = date.format("hh:mm A");
  if (previous && date.isSame(previous, "day")) return clock;
  const day = date.isSame(dayjs(), "day")
    ? t("workspace_vitals_today")
    : date.isSame(dayjs().subtract(1, "day"), "day")
      ? t("workspace_vitals_yesterday")
      : date.format("DD MMM");
  return `${day} · ${clock}`;
}

function VitalMatrixCell({
  cell,
  label,
  rowUnit,
  latest,
  onMarkError,
}: {
  cell?: VitalCell;
  /** The row's name, for the reading's details. */
  label: string;
  rowUnit?: string;
  latest: boolean;
  /** Offered for readings entered directly, which can be corrected. */
  onMarkError?: (cell: VitalCell) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!cell) {
    return (
      <td
        className={cn(
          "border-b border-soft-border px-3 py-2 text-right text-placeholder-foreground",
          latest && "bg-primary/5",
        )}
        aria-label={t("workspace_vitals_no_reading")}
      >
        -
      </td>
    );
  }
  const flag: PlotReadingFlag | undefined = cell.flag
    ? {
        severity: cell.critical ? "critical" : "abnormal",
        direction: cell.flag === "abnormal" ? undefined : cell.flag,
        interpretation: cell.interpretation
          ? { display: cell.interpretation }
          : undefined,
      }
    : undefined;
  const { observation } = cell;
  const value = [cell.text, cell.unit].filter(Boolean).join(" ");
  // As in the charts' reading details: the reading's own name for its unit.
  const unitText = observation.value.unit?.display || cell.unit;
  const canMarkError = !!onMarkError && !!observation.is_random;
  return (
    <td
      title={cell.interpretation}
      aria-label={[
        cell.text,
        cell.unit,
        cell.flag
          ? (cell.interpretation ?? t(`workspace_vitals_flag_${cell.flag}`))
          : undefined,
      ]
        .filter(Boolean)
        .join(" ")}
      className={cn(
        "border-b border-soft-border px-3 py-2 text-right whitespace-nowrap tabular-nums",
        // As in the charts' table: only critical cells are tinted.
        cell.flag && cell.critical
          ? "bg-plot-critical-surface font-bold text-plot-critical-text"
          : cn(
              latest && "bg-primary/5",
              cell.flag
                ? "font-semibold text-plot-abnormal-text"
                : latest
                  ? "font-medium text-foreground"
                  : "text-muted-foreground",
            ),
      )}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={t("vitals_reading_details", { name: label, value })}
            className="-mx-1.5 -my-0.5 inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-foreground/5"
          >
            {cell.text}
            {cell.unit && cell.unit !== rowUnit && (
              <span className="text-xs font-normal text-placeholder-foreground">
                {cell.unit}
              </span>
            )}
            <PlotFlagGlyph flag={flag} />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 gap-3 text-left">
          <PopoverHeader className="gap-0.5">
            <PopoverTitle className="text-sm font-semibold">
              {label}
            </PopoverTitle>
            <PopoverDescription className="text-xs">
              {formatDateTime(observation.effective_datetime)}
            </PopoverDescription>
          </PopoverHeader>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <p className="text-2xl leading-none font-semibold text-foreground tabular-nums">
              {cell.text}
              {unitText && (
                <span className="ml-1 text-sm font-normal text-muted-foreground">
                  {unitText}
                </span>
              )}
            </p>
            <PlotFlagChip flag={flag} />
          </div>
          {observation.note && (
            <p className="rounded-md bg-muted px-2 py-1.5 text-xs whitespace-pre-line text-foreground">
              {observation.note}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {[
              t("vitals_entered_by", {
                name: formatName(
                  observation.data_entered_by ?? observation.created_by,
                ),
              }),
              observation.is_random && t("vitals_entered_directly"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {canMarkError && (
            <Button
              variant="destructive"
              size="xs"
              className="self-start"
              onClick={() => {
                setOpen(false);
                onMarkError(cell);
              }}
            >
              <Ban aria-hidden="true" />
              {t("vitals_mark_entered_in_error")}
            </Button>
          )}
        </PopoverContent>
      </Popover>
    </td>
  );
}
