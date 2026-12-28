import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { EncounterActions } from "@/components/Encounter/EncounterActions";
import {
  EncounterPatientMeta,
  EncounterStatusBadge,
  EncounterTagStrip,
  EncounterWhenCell,
  patientHomeSearch,
  viewEncounterParams,
} from "@/components/Encounter/EncounterCardParts";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { cn } from "@/lib/utils";

import { ButtonLink } from "@/components/Common/ButtonLink";
import {
  EncounterListRead,
  EncounterRead,
} from "@/types/emr/encounter/encounter";
import { getLocationPath } from "@/types/location/utils";
import { formatName } from "@/Utils/utils";

type Encounter = EncounterListRead | EncounterRead;

/**
 * The narrowest the table gets, in its compact layout. Narrower than this,
 * the encounters list shows cards instead. Keep in sync with the table's
 * `min-w-150`.
 */
export const ENCOUNTER_TABLE_MIN_WIDTH = 600;

// The layout follows the table's own width, not the viewport's: the sidebar
// changes how much room the table gets. From 56rem (896px, @4xl) the table shows
// six columns; below it, related columns merge into two-line cells.
const WIDE = "hidden @4xl:table-cell";
const COMPACT = "@4xl:hidden";

interface EncounterTableProps {
  encounters: Encounter[];
  facilityId: string;
  /** Shows skeleton rows instead of the encounters. */
  loading?: boolean;
  skeletonRows?: number;
}

/**
 * The list view of the encounters list: one row per encounter, from the
 * list response alone. The whole row opens the encounter through a link
 * stretched over it; the patient name, the tooltips, the gear and the
 * action buttons sit above it. No sorting: the list API isn't asked to
 * order, and the page is only one of many.
 */
export function EncounterTable({
  encounters,
  facilityId,
  loading = false,
  skeletonRows = 6,
}: EncounterTableProps) {
  const { t } = useTranslation();
  const headCell =
    "sticky top-0 z-20 h-9 bg-soft-background text-xs font-semibold text-muted-foreground";

  return (
    <div className="@container">
      {/* Fixed layout: the columns share the width and truncate, so the
          table only scrolls below its minimum width. */}
      <Table className="min-w-150 table-fixed">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn(headCell, "w-1/4")}>
              {t("patient")}
            </TableHead>
            <TableHead className={cn(headCell, WIDE, "w-1/8")}>
              {t("status")}
            </TableHead>
            <TableHead className={cn(headCell, WIDE, "w-1/5")}>
              {t("encounter_table_when")}
            </TableHead>
            <TableHead
              className={cn(headCell, COMPACT, "w-1/4 truncate")}
              title={t("encounter_table_status_time")}
            >
              {t("encounter_table_status_time")}
            </TableHead>
            <TableHead className={cn(headCell, WIDE)}>
              {t("location")}
            </TableHead>
            <TableHead className={cn(headCell, WIDE)}>
              {t("practitioner")}
            </TableHead>
            <TableHead
              className={cn(headCell, COMPACT, "truncate")}
              title={t("encounter_table_location_practitioner")}
            >
              {t("encounter_table_location_practitioner")}
            </TableHead>
            {/* Fits the gear and the icon-only View button. */}
            <TableHead className={cn(headCell, "w-28 text-right")}>
              <span className="sr-only">{t("actions")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading
            ? Array.from({ length: skeletonRows }, (_, index) => (
                <SkeletonRow key={index} />
              ))
            : encounters.map((encounter) => (
                <EncounterTableRow
                  key={encounter.id}
                  encounter={encounter}
                  facilityId={facilityId}
                />
              ))}
        </TableBody>
      </Table>
    </div>
  );
}

function SkeletonRow() {
  return (
    <TableRow aria-hidden="true" className="[&>td]:py-2">
      <TableCell>
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3 w-24" />
        </div>
      </TableCell>
      <TableCell className={WIDE}>
        <Skeleton className="h-5 w-20 rounded-sm" />
      </TableCell>
      <TableCell className={WIDE}>
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-3 w-28" />
        </div>
      </TableCell>
      <TableCell className={COMPACT}>
        <div className="space-y-1.5">
          <Skeleton className="h-5 w-20 rounded-sm" />
          <Skeleton className="h-3.5 w-16" />
        </div>
      </TableCell>
      <TableCell className={WIDE}>
        <Skeleton className="h-3.5 w-24" />
      </TableCell>
      <TableCell className={WIDE}>
        <Skeleton className="h-3.5 w-24" />
      </TableCell>
      <TableCell className={COMPACT}>
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-20" />
        </div>
      </TableCell>
      <TableCell>
        <div className="flex justify-end gap-0.5">
          <Skeleton className="size-10 rounded-md" />
          <Skeleton className="size-10 rounded-md" />
        </div>
      </TableCell>
    </TableRow>
  );
}

function EncounterTableRow({
  encounter,
  facilityId,
}: {
  encounter: Encounter;
  facilityId: string;
}) {
  const { t } = useTranslation();
  const { patient } = encounter;
  const practitioner = encounter.care_team?.[0]?.member;
  const location = encounter.current_location;
  const when = <EncounterWhenCell encounter={encounter} />;
  const locationLabel = location ? (
    <LocationLabel location={location} />
  ) : (
    <NotAssigned />
  );
  const practitionerLabel = practitioner ? (
    <span
      // Above the row's link, so the full name shows on hover.
      className="relative z-10 block w-fit max-w-full truncate text-sm"
      title={formatName(practitioner)}
    >
      {formatName(practitioner)}
    </span>
  ) : (
    <NotAssigned />
  );

  return (
    <TableRow
      data-cy="encounter-row"
      data-status={encounter.status}
      className="relative transition-colors hover:bg-muted/50 [&>td]:py-2"
    >
      <TableCell>
        <div className="min-w-0">
          {/* The name opens Patient Home; it sits above the row's
              encounter link, and only as wide as the name. */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Link
                to="/facility/$facilityId/patients/home"
                params={{ facilityId }}
                search={patientHomeSearch(patient)}
                className="relative z-10 inline-block max-w-full truncate align-top font-semibold underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground"
              >
                {patient.name}
              </Link>
            </TooltipTrigger>
            <TooltipContent>{t("patient_home")}</TooltipContent>
          </Tooltip>
          <EncounterPatientMeta encounter={encounter} indicatorSize="sm" />
          {/* Above the row's link, so the "+N more" tooltip opens on hover. */}
          <EncounterTagStrip
            encounter={encounter}
            className="relative z-10 mt-1"
          />
        </div>
      </TableCell>

      {/* Wide: status and time in their own columns. */}
      <TableCell className={cn(WIDE, "overflow-hidden whitespace-normal")}>
        <StatusBadges encounter={encounter} />
      </TableCell>
      <TableCell className={WIDE}>{when}</TableCell>
      {/* Compact: the status above the time. */}
      <TableCell className={cn(COMPACT, "whitespace-normal")}>
        <div className="flex min-w-0 flex-col gap-1">
          <StatusBadges encounter={encounter} />
          {when}
        </div>
      </TableCell>

      {/* Wide: location and practitioner in their own columns. */}
      <TableCell className={WIDE}>{locationLabel}</TableCell>
      <TableCell className={WIDE}>{practitionerLabel}</TableCell>
      {/* Compact: location above practitioner. */}
      <TableCell className={COMPACT}>
        <div className="flex min-w-0 flex-col gap-1">
          {locationLabel}
          {practitionerLabel}
        </div>
      </TableCell>

      <TableCell>
        {/* Covers the row so a click anywhere opens the encounter. View is
            the same link for keyboards and readers. */}
        <Link
          to="/facility/$facilityId/patient/$patientId/encounter/$encounterId/$tab"
          params={viewEncounterParams(encounter, facilityId)}
          aria-hidden="true"
          tabIndex={-1}
          className="absolute inset-0"
        />
        <div className="relative z-10 ml-auto flex w-fit items-center gap-0.5">
          <EncounterActions encounter={encounter} />
          <Tooltip>
            <TooltipTrigger asChild>
              <ButtonLink
                variant="ghost"
                size="icon"
                aria-label={t("view_encounter")}
                to="/facility/$facilityId/patient/$patientId/encounter/$encounterId/$tab"
                params={viewEncounterParams(encounter, facilityId)}
              >
                <ChevronRight aria-hidden="true" />
              </ButtonLink>
            </TooltipTrigger>
            <TooltipContent>{t("view_encounter")}</TooltipContent>
          </Tooltip>
        </div>
      </TableCell>
    </TableRow>
  );
}

/** The deceased badge, when it applies, and the status badge. */
function StatusBadges({ encounter }: { encounter: Encounter }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      {encounter.patient.deceased_datetime && (
        <Badge variant="destructive" size="sm">
          {t("deceased")}
        </Badge>
      )}
      <EncounterStatusBadge status={encounter.status} size="sm" />
    </div>
  );
}

/** A dash for an empty location or practitioner, read as "Not assigned". */
function NotAssigned() {
  const { t } = useTranslation();
  return (
    <span className="text-sm text-soft-foreground">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("encounter_table_not_assigned")}</span>
    </span>
  );
}

/** "Ward 4A · Bed 12": the parent and the location; the full path on hover. */
function LocationLabel({
  location,
}: {
  location: NonNullable<Encounter["current_location"]>;
}) {
  const label = location.parent?.id
    ? `${location.parent.name} · ${location.name}`
    : location.name;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* Above the row's link; parent paths are also reachable by keyboard. */}
        <span
          tabIndex={location.parent?.id ? 0 : undefined}
          className="relative z-10 block w-fit max-w-full truncate rounded-sm text-sm outline-0 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {label}
        </span>
      </TooltipTrigger>
      {location.parent?.id && (
        <TooltipContent side="bottom">
          {getLocationPath(location)}
        </TooltipContent>
      )}
    </Tooltip>
  );
}
