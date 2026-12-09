import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";

import { ObservationStatus } from "@/types/emr/observation/observation";
import type { PlotGroup } from "@/types/emr/observation/plotConfig";
import dayjs from "@/Utils/dayjs";
import { formatName } from "@/Utils/utils";

import { formatValue, normalRangeText } from "./plotAxis";
import type { BalanceBucket } from "./plotBalance";
import type { PlotPoint, PlotSeriesData } from "./plotData";
import { PlotFlagChip } from "./PlotFlagChip";

interface PlotReadingDetailsProps {
  group: PlotGroup;
  data: PlotSeriesData[];
  time: number;
  /** On a balance chart, the period picked. */
  bucket?: BalanceBucket;
  bucketLabel?: (bucket: BalanceBucket) => string;
}

/** Everything recorded with the readings of a chart at one time. */
export function PlotReadingDetails({
  group,
  data,
  time,
  bucket,
  bucketLabel,
}: PlotReadingDetailsProps) {
  const { t } = useTranslation();
  if (bucket) {
    return (
      <PlotBalanceDetails
        group={group}
        bucket={bucket}
        label={bucketLabel?.(bucket) ?? ""}
      />
    );
  }
  const readings = data.flatMap(({ series, points }) =>
    points
      .filter((point) => point.time === time)
      .map((point) => ({ label: series.label, point })),
  );
  const names = [
    ...new Set(
      readings.map(({ point }) =>
        point.observation.data_entered_by
          ? formatName(point.observation.data_entered_by)
          : "",
      ),
    ),
  ].filter(Boolean);

  const unitOf = (point: PlotPoint) =>
    point.unit?.display || point.unit?.code || group.unit?.display || "";

  const rangeOf = (point: PlotPoint) => {
    if (point.reference.unitMismatch) {
      return t("plot_range_hidden_unit", { unit: unitOf(point) });
    }
    if (point.reference.notForPatient) {
      return t("plot_range_not_for_patient");
    }
    const normal = normalRangeText(point.reference.bands, group.precision);
    if (!normal) return undefined;
    return [
      t("plot_range_labelled", {
        label: normal.label || t("plot_legend_normal"),
        range: normal.range,
      }),
      point.reference.source === "observation"
        ? t("plot_range_source_recorded")
        : point.reference.title
          ? t("plot_range_source_default_titled", {
              title: point.reference.title,
            })
          : t("plot_range_source_default"),
    ].join(" · ");
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="font-semibold">{group.title}</p>
        <p className="text-xs text-muted-foreground">
          {dayjs(time).format("ddd, D MMM YYYY · HH:mm")}
        </p>
      </div>
      <ul className="space-y-2.5">
        {readings.map(({ label, point }) => (
          <li key={`${point.observation.id}-${label}`} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-muted-foreground">
                {data.length > 1 ? label : t("plot_reading")}
              </span>
              <span className="font-semibold tabular-nums">
                {formatValue(point.value, group.precision)}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  {unitOf(point)}
                </span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <PlotFlagChip flag={point.flag} />
              {point.observation.status === ObservationStatus.AMENDED && (
                <Badge variant="secondary">{t("plot_amended")}</Badge>
              )}
              {rangeOf(point) && <span>{rangeOf(point)}</span>}
            </div>
            {point.observation.note && (
              <p className="rounded bg-muted px-2 py-1 text-xs whitespace-pre-line text-foreground">
                {point.observation.note}
              </p>
            )}
          </li>
        ))}
      </ul>
      {names.length > 0 && (
        <p className="border-t border-border pt-2 text-xs text-muted-foreground">
          {t("plot_entered_by", { name: names.join(", ") })}
        </p>
      )}
    </div>
  );
}

/** The sources and totals of one period of a fluid balance. */
function PlotBalanceDetails({
  group,
  bucket,
  label,
}: {
  group: PlotGroup;
  bucket: BalanceBucket;
  label: string;
}) {
  const { t } = useTranslation();
  const unit = group.unit?.display ?? "";
  const format = (value: number) => formatValue(value, group.precision);
  const signed = (value: number) =>
    `${value > 0 ? "+" : value < 0 ? "−" : ""}${format(Math.abs(value))}`;
  const row = (name: string, value: string, strong = false) => (
    <div key={name} className="flex items-baseline justify-between gap-2">
      <dt className={strong ? "font-medium" : "text-muted-foreground"}>
        {name}
      </dt>
      <dd
        className={
          strong ? "font-semibold tabular-nums" : "tabular-nums text-foreground"
        }
      >
        {value} <span className="text-xs text-muted-foreground">{unit}</span>
      </dd>
    </div>
  );
  return (
    <div className="space-y-3">
      <div>
        <p className="font-semibold">{group.title}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </div>
      <dl className="space-y-1">
        {bucket.intake.map((part) =>
          row(part.series.label, format(part.value)),
        )}
        {row(t("plot_balance_total_in"), format(bucket.totalIn), true)}
      </dl>
      <dl className="space-y-1">
        {bucket.output.map((part) =>
          row(part.series.label, format(part.value)),
        )}
        {row(t("plot_balance_total_out"), format(bucket.totalOut), true)}
      </dl>
      <dl className="space-y-1 border-t border-border pt-2">
        {row(t("plot_balance_net"), signed(bucket.net), true)}
        {row(t("plot_balance_running_total"), signed(bucket.cumulative))}
      </dl>
    </div>
  );
}
