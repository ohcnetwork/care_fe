import {
  Ambulance,
  BedDouble,
  DoorOpen,
  LucideIcon,
  MapPin,
  Stethoscope,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { EncounterActions } from "@/components/Encounter/EncounterActions";
import {
  EncounterPatientMeta,
  EncounterStatusBadge,
  EncounterTagStrip,
  EncounterTimeLine,
  patientHomeSearch,
  viewEncounterParams,
} from "@/components/Encounter/EncounterCardParts";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { cn } from "@/lib/utils";

import { ButtonLink } from "@/components/Common/ButtonLink";
import {
  EncounterClass,
  EncounterListRead,
  EncounterRead,
  EncounterStatus,
} from "@/types/emr/encounter/encounter";
import { getLocationPath } from "@/types/location/utils";
import { formatName } from "@/Utils/utils";

export interface EncounterInfoCardProps {
  encounter: EncounterListRead | EncounterRead;
  facilityId: string;
  /** Drops the border and shadow so the card sits flush, as in a sheet. */
  hideBorder?: boolean;
}

/** Where an encounter of each class is placed: a bed, a room, or elsewhere. */
// Classes without a specific kind of place (a bed, a room) use the generic pin.
const ENCOUNTER_CLASS_LOCATION: Record<
  EncounterClass,
  { icon: LucideIcon; empty: string }
> = {
  imp: { icon: BedDouble, empty: "encounter_card_no_bed" },
  amb: { icon: DoorOpen, empty: "encounter_card_no_room" },
  emer: { icon: Ambulance, empty: "encounter_card_no_location" },
  obsenc: { icon: MapPin, empty: "encounter_card_no_location" },
  vr: { icon: MapPin, empty: "encounter_card_no_location" },
  hh: { icon: MapPin, empty: "encounter_card_no_location" },
};

const ENDED_STATUSES: EncounterStatus[] = [
  EncounterStatus.COMPLETED,
  EncounterStatus.DISCHARGED,
];

/**
 * One encounter in the encounters list: who, status, when, what kind, where
 * and with whom, from the list response alone. The gear, the age and the
 * tags reuse their existing components.
 */
export default function EncounterInfoCard({
  encounter,
  facilityId,
  hideBorder = false,
}: EncounterInfoCardProps) {
  const { t } = useTranslation();
  const { patient } = encounter;
  const practitioner = encounter.care_team?.[0]?.member;
  const location = encounter.current_location;
  const { icon: LocationIcon, empty: noLocationKey } =
    ENCOUNTER_CLASS_LOCATION[encounter.encounter_class] ??
    ENCOUNTER_CLASS_LOCATION.obsenc;

  return (
    <article
      data-cy="encounter-card"
      data-status={encounter.status}
      className={cn(
        "flex h-full flex-col rounded-xl bg-background text-sm text-foreground",
        !hideBorder &&
          "border border-border shadow-xs transition-[border-color,box-shadow] duration-150 hover:border-strong-border hover:shadow-md hover:shadow-black/5 dark:hover:shadow-white/5",
      )}
    >
      <div className="flex flex-1 flex-col gap-2 p-4">
        {/* Header: name, meta with the class, and a non-routine priority;
            status. */}
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold wrap-break-word">
              {patient.name}
            </h3>
            <EncounterPatientMeta encounter={encounter} />
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {patient.deceased_datetime && (
              <Badge variant="destructive" size="md">
                {t("deceased")}
              </Badge>
            )}
            <EncounterStatusBadge
              status={encounter.status}
              variant={
                ENDED_STATUSES.includes(encounter.status)
                  ? "success"
                  : undefined
              }
            />
          </div>
        </div>

        {/* The gear (Complete for an active encounter, Restart for a
            completed one) sits beside the encounter's time. */}
        <EncounterTimeLine
          encounter={encounter}
          action={<EncounterActions encounter={encounter} />}
        />

        {/* Where and with whom, then the tags. Both slots always show, so
            an encounter without a location or a practitioner reads as
            unassigned. */}
        <div className="flex flex-col gap-3">
          <dl className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
            {location ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <div
                    // Focusable so keyboard users can reach the parent path.
                    tabIndex={location.parent?.id ? 0 : undefined}
                    className="flex min-w-0 items-center gap-1.5 rounded-sm outline-0 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <dt className="sr-only">{t("location")}</dt>
                    <LocationIcon
                      aria-hidden="true"
                      className="size-3.5 shrink-0"
                    />
                    <dd className="truncate text-foreground">
                      {location.name}
                    </dd>
                  </div>
                </TooltipTrigger>
                {location.parent?.id && (
                  <TooltipContent side="bottom">
                    {getLocationPath(location)}
                  </TooltipContent>
                )}
              </Tooltip>
            ) : (
              <div className="flex min-w-0 items-center gap-1.5 text-soft-foreground">
                <dt className="sr-only">{t("location")}</dt>
                <LocationIcon
                  aria-hidden="true"
                  className="size-3.5 shrink-0"
                />
                <dd className="truncate">{t(noLocationKey)}</dd>
              </div>
            )}
            <div
              className={cn(
                "flex min-w-0 items-center gap-1.5",
                !practitioner && "text-soft-foreground",
              )}
              title={practitioner ? formatName(practitioner) : undefined}
            >
              <dt className="sr-only">{t("practitioner")}</dt>
              <Stethoscope aria-hidden="true" className="size-3.5 shrink-0" />
              {practitioner ? (
                <dd className="truncate text-foreground">
                  {formatName(practitioner)}
                </dd>
              ) : (
                <dd className="truncate">
                  {t("encounter_card_no_practitioner")}
                </dd>
              )}
            </div>
          </dl>

          <EncounterTagStrip encounter={encounter} />
        </div>
      </div>

      <footer className="flex items-center justify-between gap-2 rounded-b-xl border-t bg-soft-background px-4 py-2">
        <ButtonLink
          variant="tertiary"
          to="/facility/$facilityId/patients/home"
          params={{ facilityId }}
          className="underline"
          search={patientHomeSearch(patient)}
        >
          {t("patient_home")}
        </ButtonLink>
        <ButtonLink
          variant="outline"
          to="/facility/$facilityId/patient/$patientId/encounter/$encounterId/$tab"
          params={viewEncounterParams(encounter, facilityId)}
        >
          {t("view_encounter")}
        </ButtonLink>
      </footer>
    </article>
  );
}
