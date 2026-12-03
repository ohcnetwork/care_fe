import { useQuery } from "@tanstack/react-query";
import { Pill } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { cn } from "@/lib/utils";
import type { MedicationAdministrationRead } from "@/types/emr/medicationAdministration/medicationAdministration";
import medicationAdministrationApi from "@/types/emr/medicationAdministration/medicationAdministrationApi";
import dayjs from "@/Utils/dayjs";
import query from "@/Utils/request/query";
import { formatName } from "@/Utils/utils";

import { dayBoundaries, type Domain } from "./plotAxis";
import { formatTimeTick } from "./PlotChart";
import { usePlotHover, usePlotHoverStore } from "./plotHover";

/** Rows shown before "Show all". */
const COLLAPSED_ROWS = 6;
const HOVER_ID = "medications";

interface MedicationRow {
  name: string;
  administrations: MedicationAdministrationRead[];
  latest: number;
}

const nameOf = (administration: MedicationAdministrationRead) =>
  administration.medication?.display ||
  administration.administered_product?.name ||
  "";

function doseOf(administration: MedicationAdministrationRead) {
  const { dosage } = administration;
  const dose = dosage?.dose
    ? `${dosage.dose.value} ${dosage.dose.unit?.display ?? ""}`.trim()
    : dosage?.text;
  return [dose, dosage?.route?.display].filter(Boolean).join(" · ");
}

interface PlotMedicationLaneProps {
  patientId: string;
  /** Limits doses to this encounter. Omit to show the patient's doses. */
  encounterId?: string;
  windowStart?: number;
  timeDomain: Domain;
  timeTicks: number[];
}

/**
 * The medicines given in the window, one row per medicine, on the plot's time
 * axis: a mark per dose, a bar per infusion. It shares the cursor with the
 * charts, so a dose can be read against the readings around it.
 */
export function PlotMedicationLane({
  patientId,
  encounterId,
  windowStart,
  timeDomain,
  timeTicks,
}: PlotMedicationLaneProps) {
  const { t } = useTranslation();
  const hover = usePlotHover();
  const hoverStore = usePlotHoverStore();
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState<MedicationAdministrationRead>();

  const { data } = useQuery({
    queryKey: ["plot-administrations", patientId, encounterId, windowStart],
    queryFn: query.paginated(medicationAdministrationApi.list, {
      pathParams: { patientId },
      queryParams: {
        status: "completed,in_progress",
        ...(encounterId ? { encounter: encounterId } : {}),
        ...(windowStart !== undefined
          ? {
              occurrence_period_start_after: new Date(
                windowStart,
              ).toISOString(),
            }
          : {}),
      },
      maxPages: 10,
    }),
  });

  const rows = [
    ...(data?.results ?? [])
      .reduce((byName, administration) => {
        const name = nameOf(administration) || t("plot_medicine_unnamed");
        const row = byName.get(name) ?? {
          name,
          administrations: [],
          latest: 0,
        };
        row.administrations.push(administration);
        row.latest = Math.max(
          row.latest,
          Date.parse(administration.occurrence_period_start),
        );
        byName.set(name, row);
        return byName;
      }, new Map<string, MedicationRow>())
      .values(),
  ].sort((a, b) => b.latest - a.latest);

  if (!rows.length) return null;

  const [lo, hi] = timeDomain;
  const position = (time: number) =>
    `${Math.min(100, Math.max(0, ((time - lo) / (hi - lo)) * 100))}%`;
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
  const days =
    hi - lo <= 14 * 24 * 60 * 60 * 1000 ? dayBoundaries(timeDomain) : [];
  const cursor =
    hover && hover.time >= lo && hover.time <= hi ? hover.time : undefined;

  const showDose = (administration?: MedicationAdministrationRead) => {
    setActive(administration);
    hoverStore.set(
      administration
        ? {
            time: Date.parse(administration.occurrence_period_start),
            groupId: HOVER_ID,
          }
        : undefined,
    );
  };

  const activeText = active
    ? [
        nameOf(active),
        doseOf(active),
        dayjs(active.occurrence_period_start).format("D MMM, HH:mm"),
        formatName(active.created_by),
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;

  return (
    <Card className="p-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Pill className="size-4 text-muted-foreground" aria-hidden="true" />
          {t("plot_medicines_given")}
        </h3>
        <p
          className="min-h-4 truncate text-xs text-muted-foreground"
          aria-live="polite"
        >
          {activeText}
        </p>
      </div>

      <ul className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-center">
        {shown.map((row) => (
          <li
            key={row.name}
            tabIndex={0}
            aria-label={t("plot_medicine_row", {
              name: row.name,
              count: row.administrations.length,
              time: dayjs(row.latest).format("D MMM, HH:mm"),
            })}
            className="col-span-2 grid grid-cols-subgrid items-center rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              className="truncate py-1.5 pr-3 text-xs text-foreground"
              title={row.name}
            >
              {row.name}
            </span>
            <span className="relative h-7 border-b border-soft-border">
              {days.map((day) => (
                <span
                  key={day}
                  className="absolute inset-y-0 border-l border-dashed border-border"
                  style={{ left: position(day) }}
                />
              ))}
              {cursor !== undefined && (
                <span
                  className="absolute inset-y-0 border-l border-dashed border-muted-foreground/60"
                  style={{ left: position(cursor) }}
                />
              )}
              {row.administrations.map((administration) => {
                const start = Date.parse(
                  administration.occurrence_period_start,
                );
                const end = administration.occurrence_period_end
                  ? Date.parse(administration.occurrence_period_end)
                  : administration.status === "in_progress"
                    ? hi
                    : undefined;
                const isActive = active?.id === administration.id;
                return (
                  <span
                    key={administration.id}
                    onPointerEnter={() => showDose(administration)}
                    onPointerLeave={() => showDose(undefined)}
                    className={cn(
                      "absolute top-1/2 -translate-y-1/2 cursor-default rounded-full bg-violet-600 dark:bg-violet-400",
                      end !== undefined && end > start
                        ? "h-2 opacity-60"
                        : "h-4 w-1.5 -translate-x-1/2",
                      isActive && "ring-2 ring-violet-300 dark:ring-violet-700",
                    )}
                    style={{
                      left: position(start),
                      ...(end !== undefined && end > start
                        ? {
                            width: `calc(${position(end)} - ${position(start)})`,
                          }
                        : {}),
                    }}
                  />
                );
              })}
            </span>
          </li>
        ))}
        <li className="col-span-2 grid grid-cols-subgrid" aria-hidden="true">
          <span />
          <span className="relative h-5">
            {timeTicks.map((tick) => (
              <span
                key={tick}
                className="absolute top-1 -translate-x-1/2 text-[11px] whitespace-nowrap text-placeholder-foreground"
                style={{ left: position(tick) }}
              >
                {formatTimeTick(tick, hi - lo)}
              </span>
            ))}
          </span>
        </li>
      </ul>

      {rows.length > COLLAPSED_ROWS && (
        <Button
          variant="link"
          size="sm"
          className="mt-1 h-auto px-0 text-xs"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? t("plot_medicines_show_fewer")
            : t("plot_medicines_show_all", { count: rows.length })}
        </Button>
      )}
    </Card>
  );
}
