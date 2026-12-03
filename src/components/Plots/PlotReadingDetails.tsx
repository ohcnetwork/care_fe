import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";

import { ObservationStatus } from "@/types/emr/observation/observation";
import type { PlotGroup } from "@/types/emr/observation/plotConfig";
import dayjs from "@/Utils/dayjs";
import { formatName } from "@/Utils/utils";

import { formatRange, formatValue } from "./plotAxis";
import type { PlotPoint, PlotSeriesData } from "./plotData";
import { PlotFlagChip } from "./PlotFlagChip";
import { normalBand } from "./referenceRange";

interface PlotReadingDetailsProps {
  group: PlotGroup;
  data: PlotSeriesData[];
  time: number;
}

/** Everything recorded with the readings of a chart at one time. */
export function PlotReadingDetails({
  group,
  data,
  time,
}: PlotReadingDetailsProps) {
  const { t } = useTranslation();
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
    const normal = normalBand(point.reference.bands);
    if (!normal) return undefined;
    return t(
      point.reference.source === "observation"
        ? "plot_range_recorded"
        : "plot_range_default",
      { range: formatRange(normal, group.precision) },
    );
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
                {readings.length > 1 ? label : t("plot_reading")}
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
