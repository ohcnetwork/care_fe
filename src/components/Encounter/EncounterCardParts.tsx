import { AnimatePresence, motion } from "motion/react";
import { ComponentProps, ReactNode, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { Badge, badgeVariants } from "@/components/ui/badge";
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
import dayjs from "@/Utils/dayjs";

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
        // A button, so touch and keyboard users can open the rest too.
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t("encounter_more_tags", { count: hidden.length })}
              className={cn(
                badgeVariants({ variant: "neutral", size: "md" }),
                "cursor-pointer",
              )}
            >
              +{hidden.length} {t("more")}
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
  /** "Running for", "Scheduled for", "Completed · lasted 4h 25m", … */
  label: string;
  /** "2h 09m", "Today, 2:00 PM", or the not-started text. */
  value: string;
  /** "since today, 8:35 AM", "in 3 hours", "ended 2 days ago". */
  context?: string;
  /** The value reads as cancelled: struck through and muted. */
  struck: boolean;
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

function formatWhen(date: dayjs.Dayjs, t: (key: string) => string) {
  const now = dayjs();
  const time = date.format("h:mm A");
  if (date.isSame(now, "day")) return `${t("today")}, ${time}`;
  if (date.isSame(now.add(1, "day"), "day")) return `${t("tomorrow")}, ${time}`;
  if (date.isSame(now.subtract(1, "day"), "day"))
    return `${t("yesterday")}, ${time}`;
  return date.format(
    date.isSame(now, "year") ? "ddd D MMM, h:mm A" : "D MMM YYYY, h:mm A",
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
 * Words the period for the status, from `period` alone. Ticks once a minute
 * so a running duration stays current.
 */
function useEncounterTime(encounter: Encounter): EncounterTimeInfo {
  const { t } = useTranslation();
  useMinuteTick();
  const { status, period } = encounter;
  const start = period.start ? dayjs(period.start) : null;
  const end = period.end ? dayjs(period.end) : null;
  const now = dayjs();

  if (ENDED_STATUSES.includes(status)) {
    const lasted =
      start && end ? formatEncounterDuration(end.diff(start)) : undefined;
    const at = end ?? start;
    return {
      label: lasted
        ? t("encounter_time_completed_lasted", { duration: lasted })
        : t("encounter_time_completed"),
      value: at ? formatWhen(at, t) : t("not_started"),
      context: end
        ? t("encounter_time_ended", { time: end.fromNow() })
        : undefined,
      struck: false,
    };
  }
  if (CANCELLED_STATUSES.includes(status)) {
    return {
      label: t("encounter_time_was_scheduled_for"),
      value: start ? formatWhen(start, t) : t("not_started"),
      struck: !!start,
    };
  }
  if (status === EncounterStatus.PLANNED) {
    return {
      label: t("encounter_time_scheduled_for"),
      value: start ? formatWhen(start, t) : t("not_started"),
      context: start ? start.fromNow() : undefined,
      struck: false,
    };
  }
  if (
    status === EncounterStatus.IN_PROGRESS ||
    status === EncounterStatus.ON_HOLD
  ) {
    return {
      label: t("encounter_time_running_for"),
      value: start
        ? formatEncounterDuration(now.diff(start))
        : t("not_started"),
      context: start
        ? t("encounter_time_since", { time: formatWhen(start, t) })
        : undefined,
      struck: false,
    };
  }
  return {
    label: t("start_date"),
    value: start ? formatWhen(start, t) : t("not_started"),
    struck: false,
  };
}

export function EncounterTimeLine({
  encounter,
  action,
}: {
  encounter: Encounter;
  action?: ReactNode;
}) {
  const { t } = useTranslation();
  const time = useEncounterTime(encounter);
  const { status, period } = encounter;
  const start = period.start ? dayjs(period.start) : null;
  const end = period.end ? dayjs(period.end) : null;

  let content: ReactNode;
  // The same text in full, for the title of the truncated line.
  let text: string;
  if (ENDED_STATUSES.includes(status) && start && end) {
    const lasted = t("encounter_time_lasted", {
      duration: formatEncounterDuration(end.diff(start)),
    });
    const discharged = t("encounter_time_discharged_at", {
      time: formatWhen(end, t),
    });
    text = `${lasted} · ${discharged}`;
    content = (
      <>
        <span className="font-semibold tabular-nums">{lasted}</span>
        <span aria-hidden="true" className="text-muted-foreground">
          {" · "}
        </span>
        <span className="text-muted-foreground">{discharged}</span>
      </>
    );
  } else if (
    start &&
    (status === EncounterStatus.IN_PROGRESS ||
      status === EncounterStatus.ON_HOLD)
  ) {
    text = [time.value, time.context].filter(Boolean).join(" ");
    content = (
      <>
        <span className="font-semibold tabular-nums">{time.value}</span>{" "}
        <span className="text-muted-foreground">{time.context}</span>
      </>
    );
  } else {
    text = [time.label, time.value, time.context].filter(Boolean).join(" ");
    content = (
      <>
        <span className="text-muted-foreground">{time.label}</span>{" "}
        <span
          className={cn(
            "font-semibold tabular-nums",
            time.struck && "text-muted-foreground line-through",
          )}
        >
          {time.value}
        </span>
        {time.context && (
          <span className="text-muted-foreground"> {time.context}</span>
        )}
      </>
    );
  }

  return (
    <div data-slot="encounter-time" className="flex items-center gap-2">
      <p className="min-w-0 flex-1 truncate text-sm" title={text}>
        {content}
      </p>
      {action}
    </div>
  );
}

/** The day of a date: "today", "tomorrow", "yesterday" or "Mon 23 Nov". */
function formatDay(date: dayjs.Dayjs, t: (key: string) => string) {
  const now = dayjs();
  if (date.isSame(now, "day")) return t("today");
  if (date.isSame(now.add(1, "day"), "day")) return t("tomorrow");
  if (date.isSame(now.subtract(1, "day"), "day")) return t("yesterday");
  return date.format(date.isSame(now, "year") ? "ddd D MMM" : "D MMM YYYY");
}

/**
 * The table's When cell: a semibold value above a muted context.
 * - Running: "8d 17h" / "since Mon 23 Nov, 7:05 PM"
 * - Planned: "Starts 2:30 PM" / "today"
 * - Ended: "Lasted 4d 3h" / "discharged Mon 30 Nov, 11:20 AM"
 * - Cancelled: the struck-through start / "Was scheduled for"
 */
export function EncounterWhenCell({ encounter }: { encounter: Encounter }) {
  const { t } = useTranslation();
  const time = useEncounterTime(encounter);
  const { status, period } = encounter;
  const start = period.start ? dayjs(period.start) : null;
  const end = period.end ? dayjs(period.end) : null;

  let value: string = time.value;
  let context: string | undefined = time.context ?? time.label;
  if (ENDED_STATUSES.includes(status) && end) {
    value = start
      ? t("encounter_time_lasted", {
          duration: formatEncounterDuration(end.diff(start)),
        })
      : t(`encounter_status__${status}`);
    context = t("encounter_time_discharged_at", { time: formatWhen(end, t) });
  } else if (status === EncounterStatus.PLANNED && start) {
    value = t("encounter_time_starts", { time: start.format("h:mm A") });
    context = formatDay(start, t);
  } else if (CANCELLED_STATUSES.includes(status)) {
    context = time.label;
  } else if (!start) {
    context = undefined;
  }

  return (
    // Above the row's link and only as wide as its text, so the title shows.
    <div
      data-slot="encounter-time"
      className="relative z-10 flex w-fit max-w-full min-w-0 flex-col"
      title={[value, context].filter(Boolean).join(" · ")}
    >
      <span
        className={cn(
          "truncate text-sm font-semibold tabular-nums",
          !start && "font-normal text-muted-foreground",
          time.struck && "font-normal text-muted-foreground line-through",
        )}
      >
        {value}
      </span>
      {context && (
        <span className="truncate text-xs text-muted-foreground">
          {context}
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
        {patient.date_of_birth || !patient.year_of_birth ? (
          <PatientAge patient={patient} abbreviated />
        ) : (
          // Only the birth year is known; show the age without the year.
          <span>
            {t("age_years_short", {
              count: dayjs(
                ("deceased_datetime" in patient && patient.deceased_datetime) ||
                  undefined,
              ).diff(dayjs(new Date(patient.year_of_birth, 0, 1)), "years"),
            })}
          </span>
        )}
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
