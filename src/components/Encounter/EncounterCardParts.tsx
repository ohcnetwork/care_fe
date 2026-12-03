import {
  differenceInMilliseconds,
  isSameYear,
  isToday,
  isTomorrow,
  isYesterday,
} from "date-fns";
import { AnimatePresence, motion } from "motion/react";
import { ComponentProps, ReactNode, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Indicator, type IndicatorTone } from "@/components/ui/indicator";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import { cn } from "@/lib/utils";

import { PatientAge } from "@/components/Patient/PatientAge";
import TagBadge from "@/components/Tags/TagBadge";
import {
  ENCOUNTER_PRIORITY_COLORS,
  ENCOUNTER_STATUS_COLORS,
  EncounterClass,
  EncounterListRead,
  EncounterRead,
  EncounterStatus,
} from "@/types/emr/encounter/encounter";
import { formatDateTime, parseDate } from "@/Utils/date";

type Encounter = EncounterListRead | EncounterRead;

const VISIBLE_TAGS = 2;

/**
 * The first tags as outline TagBadges, then a "+N more" badge whose tooltip
 * lists the rest. Renders nothing when the encounter has no tags.
 */
export function EncounterTagStrip({
  encounter,
  className,
}: {
  encounter: Encounter;
  className?: string;
}) {
  const { t } = useTranslation();
  const tags = encounter.tags ?? [];
  if (!tags.length) return null;
  const hidden = tags.slice(VISIBLE_TAGS);

  return (
    <div className={cn("flex flex-wrap items-center gap-1", className)}>
      {tags.slice(0, VISIBLE_TAGS).map((tag) => (
        <TagBadge
          key={tag.id}
          tag={tag}
          hierarchyDisplay
          variant="outline"
          className="text-xs"
        />
      ))}
      {hidden.length > 0 && (
        // A 44px touch target around the compact badge, also keyboard accessible.
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t("encounter_more_tags", { count: hidden.length })}
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-sm outline-0 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Badge variant="neutral" size="md">
                +{hidden.length} {t("more")}
              </Badge>
            </button>
          </PopoverTrigger>
          <PopoverContent side="bottom" align="start" className="w-auto p-2">
            <ul className="flex flex-col gap-1">
              {hidden.map((tag) => (
                <li key={tag.id}>
                  <TagBadge tag={tag} hierarchyDisplay variant="outline" />
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

// ─── Shared minute ticker ────────────────────────────────────────────────────
// One interval for every mounted card and row, started with the first
// subscriber and stopped with the last. It only re-renders; it never refetches.
const tickListeners = new Set<() => void>();
let tickTimer: ReturnType<typeof setInterval> | null = null;
let tick = 0;

function subscribeToMinuteTick(listener: () => void) {
  tickListeners.add(listener);
  tickTimer ??= setInterval(() => {
    tick += 1;
    tickListeners.forEach((notify) => notify());
  }, 60_000);
  return () => {
    tickListeners.delete(listener);
    if (!tickListeners.size && tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  };
}

const getTick = () => tick;

/** Re-renders at most once a minute, from a single shared timer. */
export function useMinuteTick() {
  return useSyncExternalStore(subscribeToMinuteTick, getTick, getTick);
}

// ─── Time wording ────────────────────────────────────────────────────────────
interface EncounterTimeInfo {
  /** "2h 09m", "Starts 2:00 PM", "Lasted 4h 25m", or the not-started text. */
  value: string;
  /** "since today, 8:35 AM", "tomorrow", "discharged today, 2:00 PM". */
  context?: string;
  /** The value reads as cancelled: struck through and muted. */
  struck: boolean;
  /** The encounter has no recorded start. */
  muted: boolean;
}

/** "2h 09m" under a day, "3d 4h" from a day on, "45m" under an hour. */
export function formatEncounterDuration(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${String(mins).padStart(2, "0")}m`;
  return `${mins}m`;
}

function formatWhen(date: Date, t: (key: string) => string) {
  const time = formatDateTime(date, "h:mm a");
  if (isToday(date)) return `${t("today")}, ${time}`;
  if (isTomorrow(date)) return `${t("tomorrow")}, ${time}`;
  if (isYesterday(date)) return `${t("yesterday")}, ${time}`;
  return formatDateTime(
    date,
    isSameYear(date, new Date()) ? "EEE d MMM, h:mm a" : "d MMM yyyy, h:mm a",
  );
}

const ENDED_STATUSES: EncounterStatus[] = [
  EncounterStatus.COMPLETED,
  EncounterStatus.DISCHARGED,
];
const CANCELLED_STATUSES: EncounterStatus[] = [
  EncounterStatus.CANCELLED,
  EncounterStatus.ENTERED_IN_ERROR,
  EncounterStatus.DISCONTINUED,
];

/**
 * Final time wording shared by the card and table, from `period` alone.
 * Ticks once a minute so a running duration stays current.
 */
function useEncounterTime(encounter: Encounter): EncounterTimeInfo {
  const { t } = useTranslation();
  useMinuteTick();
  const { status, period } = encounter;
  const start = period.start ? parseDate(period.start) : null;
  const end = period.end ? parseDate(period.end) : null;
  const muted = !start;

  if (ENDED_STATUSES.includes(status)) {
    return {
      value: end
        ? start
          ? t("encounter_time_lasted", {
              duration: formatEncounterDuration(
                differenceInMilliseconds(end, start),
              ),
            })
          : t(`encounter_status__${status}`)
        : start
          ? formatWhen(start, t)
          : t("not_started"),
      context: end
        ? t("encounter_time_discharged_at", { time: formatWhen(end, t) })
        : start
          ? t("encounter_time_completed")
          : undefined,
      struck: false,
      muted,
    };
  }
  if (CANCELLED_STATUSES.includes(status)) {
    return {
      value: start ? formatWhen(start, t) : t("not_started"),
      context: t("encounter_time_was_scheduled_for"),
      struck: !!start,
      muted,
    };
  }
  if (status === EncounterStatus.PLANNED) {
    return {
      value: start
        ? t("encounter_time_starts", {
            time: formatDateTime(start, "h:mm a"),
          })
        : t("not_started"),
      context: start ? formatDay(start, t) : undefined,
      struck: false,
      muted,
    };
  }
  if (
    status === EncounterStatus.IN_PROGRESS ||
    status === EncounterStatus.ON_HOLD
  ) {
    return {
      value: start
        ? formatEncounterDuration(differenceInMilliseconds(new Date(), start))
        : t("not_started"),
      context: start
        ? t("encounter_time_since", { time: formatWhen(start, t) })
        : undefined,
      struck: false,
      muted,
    };
  }
  return {
    value: start ? formatWhen(start, t) : t("not_started"),
    context: start ? t("start_date") : undefined,
    struck: false,
    muted,
  };
}

export function EncounterTimeLine({
  encounter,
  action,
}: {
  encounter: Encounter;
  action?: ReactNode;
}) {
  const time = useEncounterTime(encounter);
  const text = [time.value, time.context].filter(Boolean).join(" · ");

  return (
    <div data-slot="encounter-time" className="flex items-center gap-2">
      <p className="min-w-0 flex-1 truncate text-sm" title={text}>
        <span
          className={cn(
            "font-semibold tabular-nums",
            (time.muted || time.struck) && "font-normal text-muted-foreground",
            time.struck && "line-through",
          )}
        >
          {time.value}
        </span>
        {time.context && (
          <>
            <span aria-hidden="true" className="text-muted-foreground">
              {" · "}
            </span>
            <span className="text-muted-foreground">{time.context}</span>
          </>
        )}
      </p>
      {action}
    </div>
  );
}

/** The day of a date: "today", "tomorrow", "yesterday" or "Mon 23 Nov". */
function formatDay(date: Date, t: (key: string) => string) {
  if (isToday(date)) return t("today");
  if (isTomorrow(date)) return t("tomorrow");
  if (isYesterday(date)) return t("yesterday");
  return formatDateTime(
    date,
    isSameYear(date, new Date()) ? "EEE d MMM" : "d MMM yyyy",
  );
}

/**
 * The table's When cell: a semibold value above a muted context.
 * - Running: "8d 17h" / "since Mon 23 Nov, 7:05 PM"
 * - Planned: "Starts 2:30 PM" / "today"
 * - Ended: "Lasted 4d 3h" / "discharged Mon 30 Nov, 11:20 AM"
 * - Cancelled: the struck-through start / "Was scheduled for"
 */
export function EncounterWhenCell({ encounter }: { encounter: Encounter }) {
  const time = useEncounterTime(encounter);

  return (
    // Above the row's link and only as wide as its text, so the title shows.
    <div
      data-slot="encounter-time"
      className="relative z-10 flex w-fit max-w-full min-w-0 flex-col"
      title={[time.value, time.context].filter(Boolean).join(" · ")}
    >
      <span
        className={cn(
          "truncate text-sm font-semibold tabular-nums",
          time.muted && "font-normal text-muted-foreground",
          time.struck && "font-normal text-muted-foreground line-through",
        )}
      >
        {time.value}
      </span>
      {time.context && (
        <span className="truncate text-xs text-muted-foreground">
          {time.context}
        </span>
      )}
    </div>
  );
}

// ─── Status badge ────────────────────────────────────────────────────────────
/** The status badge, cross-fading when the status changes. */
export function EncounterStatusBadge({
  status,
  size = "md",
  variant,
  className,
}: {
  status: EncounterStatus;
  size?: "sm" | "md";
  /** Overrides the status's own color. */
  variant?: ComponentProps<typeof Badge>["variant"];
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={status}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        className="inline-flex max-w-full"
      >
        <Badge
          variant={variant ?? ENCOUNTER_STATUS_COLORS[status]}
          size={size}
          dot
          className={cn("max-w-full", className)}
          title={t(`encounter_status__${status}`)}
        >
          <span className="min-w-0 truncate">
            {t(`encounter_status__${status}`)}
          </span>
        </Badge>
      </motion.span>
    </AnimatePresence>
  );
}

// ─── Patient meta ────────────────────────────────────────────────────────────
const ENCOUNTER_CLASS_TONES = {
  imp: "indigo",
  emer: "destructive",
  amb: "green",
  obsenc: "neutral",
  vr: "neutral",
  hh: "teal",
} as const satisfies Record<EncounterClass, IndicatorTone>;

/**
 * "44y · Male · ● Inpatient", then the priority when it isn't routine:
 * age (with its tooltip), gender, and the class with its colored dot.
 * Year-only birth dates retain the birth year to signal the age's precision.
 */
export function EncounterPatientMeta({
  encounter,
  indicatorSize = "xs",
  className,
}: {
  encounter: Encounter;
  indicatorSize?: "xs" | "sm";
  className?: string;
}) {
  const { t } = useTranslation();
  const { patient, priority } = encounter;
  return (
    <div className={cn("flex min-w-0 items-center gap-1.5", className)}>
      <p className="flex min-w-0 items-center gap-1 truncate text-xs text-muted-foreground">
        <PatientAge patient={patient} abbreviated />
        <span aria-hidden="true">·</span>
        <span className="truncate">{t(`GENDER__${patient.gender}`)}</span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex min-w-0 items-center gap-1">
          <Indicator
            variant="filled"
            size={indicatorSize}
            tone={ENCOUNTER_CLASS_TONES[encounter.encounter_class]}
          />
          <span className="truncate">
            {t(`encounter_class__${encounter.encounter_class}`)}
          </span>
        </span>
      </p>
      {priority !== "routine" && (
        <Badge
          variant={ENCOUNTER_PRIORITY_COLORS[priority]}
          size="sm"
          className="shrink-0"
        >
          {t(`encounter_priority__${priority}`)}
        </Badge>
      )}
    </div>
  );
}

// ─── Links ───────────────────────────────────────────────────────────────────
/** Params of the Patient Home link, as the list has always passed them. */
export function patientHomeSearch(patient: Encounter["patient"]) {
  return {
    phone_number: patient.phone_number,
    year_of_birth: patient.year_of_birth?.toString() || "",
    partial_id: patient.id.slice(0, 5),
  };
}

/** Params of the View Encounter link. */
export function viewEncounterParams(encounter: Encounter, facilityId: string) {
  return {
    facilityId,
    patientId: encounter.patient.id,
    encounterId: encounter.id,
    tab: "updates",
  };
}
