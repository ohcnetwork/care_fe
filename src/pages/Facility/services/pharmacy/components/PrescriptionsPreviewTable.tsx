import { ButtonLink } from "@/components/Common/ButtonLink";
import { MedicationDosageSummary } from "@/components/Medicine/MedicationDosageSummary";
import { formatTotalUnits } from "@/components/Medicine/utils";
import TagBadge from "@/components/Tags/TagBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Markdown } from "@/components/ui/markdown";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import useCurrentLocation from "@/pages/Facility/locations/utils/useCurrentLocation";
import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";
import {
  displayMedicationName,
  MEDICATION_REQUEST_STATUS_COLORS,
  MedicationRequestDispenseStatus,
} from "@/types/emr/medicationRequest/medicationRequest";
import {
  PRESCRIPTION_STATUS_STYLES,
  PrescriptionRead,
  PrescriptionStatus,
} from "@/types/emr/prescription/prescription";
import prescriptionApi from "@/types/emr/prescription/prescriptionApi";
import { getLocationPath } from "@/types/location/utils";
import mutate from "@/Utils/request/mutate";
import { formatName } from "@/Utils/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { format } from "date-fns";
import {
  CheckCircleIcon,
  EllipsisVertical as DotsVerticalIcon,
  FileTextIcon,
  MinusCircleIcon,
  Pill,
  PrinterIcon,
  RotateCcwIcon,
  XCircleIcon,
} from "lucide-react";
import React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

interface Filters {
  medicationDispenseStatus?: MedicationRequestDispenseStatus | null;
  medicationSearch?: string;
}

interface Props {
  prescriptions: (PrescriptionRead | undefined)[];
  filters?: Filters;
  onPrescriptionStatusUpdate?: (
    prescription: PrescriptionRead,
    newStatus: PrescriptionStatus,
  ) => void;
  /** Replaces the pharmacy actions (print, bill, status changes) of each prescription. */
  renderActions?: RenderPrescriptionActions;
  /** Hides the encounter location, for pages that show a single encounter. */
  hideLocation?: boolean;
  /** Hides the total to dispense and the dispense status of each medication. */
  hideDispense?: boolean;
  /**
   * Leaves out the medications entered in error. `renderActions` gets the
   * means to show them again.
   */
  hideEnteredInError?: boolean;
  /** More about a medication, shown below its name: for example its alerts. */
  renderMedicationNote?: RenderMedicationNote;
}

export interface EnteredInErrorToggle {
  /** The number of medications of the prescription that were entered in error. */
  count: number;
  shown: boolean;
  setShown: (shown: boolean) => void;
}

type RenderPrescriptionActions = (
  prescription: PrescriptionRead,
  enteredInError: EnteredInErrorToggle,
) => React.ReactNode;

type RenderMedicationNote = (
  medication: PrescriptionRead["medications"][number],
) => React.ReactNode;

export default function PrescriptionsPreviewTable({
  prescriptions,
  filters,
  renderActions,
  hideLocation,
  hideDispense,
  hideEnteredInError,
  renderMedicationNote,
}: Props) {
  return (
    <div
      className={cn(
        "grid divide-x divide-y divide-gray-200 rounded-md border border-gray-200 overflow-auto",
        hideDispense ? "grid-cols-[1fr_1fr]" : "grid-cols-[1fr_1fr_auto_auto]",
      )}
    >
      {prescriptions.map((prescription, index) => (
        // Keyed by the prescription, so a card keeps its own state when a
        // search or a page change moves it.
        <React.Fragment key={prescription?.id ?? `loading-${index}`}>
          {index !== 0 && <div className="col-span-full h-8 bg-gray-50" />}
          <PrescriptionCard
            prescription={prescription}
            filters={filters}
            renderActions={renderActions}
            hideLocation={hideLocation}
            hideDispense={hideDispense}
            hideEnteredInError={hideEnteredInError}
            renderMedicationNote={renderMedicationNote}
          />
        </React.Fragment>
      ))}
    </div>
  );
}

const PrescriptionCard = ({
  prescription,
  filters,
  renderActions,
  hideLocation,
  hideDispense,
  hideEnteredInError,
  renderMedicationNote,
}: {
  filters?: Filters;
  prescription: PrescriptionRead | undefined;
  renderActions?: RenderPrescriptionActions;
  hideLocation?: boolean;
  hideDispense?: boolean;
  hideEnteredInError?: boolean;
  renderMedicationNote?: RenderMedicationNote;
}) => {
  const { t } = useTranslation();
  const [showEnteredInError, setShowEnteredInError] = React.useState(false);

  if (!prescription) {
    return (
      <div className="col-span-full flex flex-col gap-2 bg-white p-4">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  const encounter = prescription.encounter;
  const isActive = prescription.status === PrescriptionStatus.active;

  const enteredInErrorCount = prescription.medications.filter(
    ({ status }) => status === "entered_in_error",
  ).length;

  const listedMedications =
    hideEnteredInError && !showEnteredInError
      ? prescription.medications.filter(
          ({ status }) => status !== "entered_in_error",
        )
      : prescription.medications;

  const medications = listedMedications.filter((medication) => {
    const matchesSearch =
      !filters?.medicationSearch ||
      displayMedicationName(medication)
        .toLowerCase()
        .includes(filters.medicationSearch.toLowerCase());

    const matchesStatus =
      !filters?.medicationDispenseStatus ||
      (medication.dispense_status ||
        MedicationRequestDispenseStatus.incomplete) ===
        filters.medicationDispenseStatus;

    return matchesSearch && matchesStatus;
  });

  return (
    <>
      {/* Header */}
      <div className="relative flex justify-between col-start-1 col-span-full bg-white pt-4 pr-2 pb-2 pl-4">
        <div className="absolute top-5 left-0 h-4 w-1 bg-indigo-500 rounded-r-md" />
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-0.5">
            <div className="text-base text-gray-950">
              <span className="font-medium">{t("prescribed_by")} </span>
              <span className="font-semibold">
                {formatName(prescription.prescribed_by)}
              </span>
            </div>
            <div className="flex gap-2.5">
              <span className="text-sm font-medium text-gray-700">
                {format(prescription.created_date, "dd/MM/yyyy · hh:mm a")} (
                {t("items_count", { count: listedMedications.length })})
              </span>
              {!hideLocation && (
                <>
                  <hr className="h-5 w-px bg-gray-300" />
                  <div className="flex gap-2">
                    <span className="text-sm font-medium text-gray-950">
                      {t("location")}:{" "}
                    </span>
                    <span className="text-sm text-gray-700">
                      {encounter.current_location
                        ? getLocationPath(encounter.current_location)
                        : "-"}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
          {!!prescription.tags?.length && (
            <div className="flex flex-wrap gap-1">
              {prescription.tags.map((tag) => (
                <TagBadge
                  key={tag.id}
                  tag={tag}
                  hierarchyDisplay
                  variant="teal"
                  className="text-xs pb-1 rounded-sm"
                />
              ))}
            </div>
          )}
          {prescription.note && (
            <div className="text-sm text-gray-700">
              <span className="font-medium">{t("note")}</span>
              <Markdown
                content={prescription.note}
                richText
                prose={false}
                className="text-sm"
              />
            </div>
          )}
        </div>
        <div className="flex gap-2 items-center">
          {/* Completed or cancelled badge */}
          {!isActive && (
            <Badge variant={PRESCRIPTION_STATUS_STYLES[prescription.status]}>
              {prescription.status === PrescriptionStatus.completed && (
                <CheckCircleIcon className="size-3" />
              )}
              {prescription.status === PrescriptionStatus.cancelled && (
                <MinusCircleIcon className="size-3" />
              )}
              {t(prescription.status)}
            </Badge>
          )}

          {renderActions ? (
            renderActions(prescription, {
              count: enteredInErrorCount,
              shown: showEnteredInError,
              setShown: setShowEnteredInError,
            })
          ) : (
            <PharmacyPrescriptionActions prescription={prescription} />
          )}
        </div>
      </div>

      {/* Header Row */}
      <div className="bg-gray-100 py-1 px-3 flex items-center">
        <span className="text-sm font-medium text-gray-700">
          {t("medicine")}
        </span>
      </div>
      <div className="bg-gray-100 py-1 px-3 flex items-center">
        <span className="text-sm font-medium text-gray-700">
          {t("dose")} · {t("schedule")} · {t("duration")} / {t("instructions")}
        </span>
      </div>
      {!hideDispense && (
        <>
          <div className="bg-gray-100 py-1 px-3 flex items-center">
            <span className="text-sm font-medium text-gray-700">
              {t("total_to_dispense")}
            </span>
          </div>
          <div className="bg-gray-100 py-1 px-3 flex items-center justify-end">
            <span className="text-sm font-medium text-gray-700">
              {t("dispense_status")}
            </span>
          </div>
        </>
      )}

      {/* Medications */}
      {medications.map((medication) => (
        <React.Fragment key={medication.id}>
          <div className="col-start-1 bg-white py-2 px-3 flex flex-col items-start justify-center gap-1">
            <span
              className={cn(
                "text-base font-semibold text-gray-950 wrap-anywhere",
                medication.status === "entered_in_error" &&
                  "text-gray-500 line-through",
              )}
            >
              {displayMedicationName(medication)}
            </span>
            {medication.status !== "active" && (
              <Badge
                variant={MEDICATION_REQUEST_STATUS_COLORS[medication.status]}
              >
                {t(medication.status)}
              </Badge>
            )}
            {renderMedicationNote?.(medication)}
          </div>

          <div
            className={cn(
              "bg-white py-2 px-3 flex flex-col items-start justify-center",
              medication.status === "entered_in_error" && "opacity-60",
            )}
          >
            <MedicationDosageSummary medication={medication} />
          </div>

          {!hideDispense && (
            <>
              <div className="bg-white py-2 px-3 flex items-center">
                <span className="text-sm font-medium text-gray-700">
                  {formatTotalUnits(medication.dosage_instruction, t("units"))}
                </span>
              </div>

              <div className="bg-white py-2 px-3 flex items-center">
                <Badge>
                  {t(
                    medication.dispense_status ||
                      MedicationRequestDispenseStatus.incomplete,
                  )}
                </Badge>
              </div>
            </>
          )}
        </React.Fragment>
      ))}

      {medications.length === 0 && (
        <EmptyState
          className="col-span-full rounded-none border-b border-gray-200"
          icon={<Pill className="text-primary size-6" />}
          title={t("no_medications")}
        />
      )}
    </>
  );
};

const PharmacyPrescriptionActions = ({
  prescription,
}: {
  prescription: PrescriptionRead;
}) => {
  const { facilityId } = useCurrentFacility();
  const { locationId } = useCurrentLocation();

  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const { mutate: updatePrescriptionStatus, isPending } = useMutation({
    mutationFn: ({
      prescription,
      newStatus,
    }: {
      prescription: PrescriptionRead;
      newStatus: PrescriptionStatus;
    }) => {
      const patientId = prescription.encounter.patient.id;
      const id = prescription.id;
      return mutate(prescriptionApi.update, {
        pathParams: { patientId, id },
        queryParams: { facility: prescription.encounter.facility.id },
      })({ ...prescription, status: newStatus });
    },
    onSuccess: (_, { prescription, newStatus }) => {
      queryClient.invalidateQueries({
        queryKey: [
          "prescription",
          prescription.encounter.patient.id,
          prescription.id,
        ],
      });

      if (newStatus === PrescriptionStatus.completed) {
        toast.success(t("prescription_marked_as_completed"));
      } else if (newStatus === PrescriptionStatus.cancelled) {
        toast.success(t("prescription_marked_as_cancelled"));
      } else if (newStatus === PrescriptionStatus.active) {
        toast.success(t("prescription_reactivated"));
      }
    },
  });

  const encounter = prescription.encounter;
  const isActive = prescription.status === PrescriptionStatus.active;

  return (
    <>
      {/* Print button */}
      <ButtonLink
        variant="outline"
        size="icon"
        aria-label={t("print")}
        to="/facility/$facilityId/patient/$patientId/prescription/$prescriptionId/print"
        params={{
          facilityId: encounter.facility.id,
          patientId: encounter.patient.id,
          prescriptionId: prescription.id,
        }}
      >
        <PrinterIcon />
      </ButtonLink>

      {/* Actions dropdown */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon">
            <DotsVerticalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {isActive && (
            <DropdownMenuItem
              disabled={isPending}
              render={
                isPending ? undefined : (
                  <Link
                    to="/facility/$facilityId/locations/$locationId/medication_requests/patient/$patientId/bill/prescriptions/$prescriptionIds"
                    params={{
                      facilityId,
                      locationId,
                      patientId: encounter.patient.id,
                      prescriptionIds: prescription.id,
                    }}
                  />
                )
              }
            >
              <FileTextIcon />
              {t("bill_prescription")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            disabled={isPending}
            render={
              isPending ? undefined : (
                <Link
                  to="/facility/$facilityId/patient/$patientId/prescription/$prescriptionId/print"
                  params={{
                    facilityId: encounter.facility.id,
                    patientId: encounter.patient.id,
                    prescriptionId: prescription.id,
                  }}
                />
              )
            }
          >
            <PrinterIcon />
            {t("print_prescription")}
          </DropdownMenuItem>
          {isActive && (
            <DropdownMenuItem
              disabled={isPending}
              onSelect={() => {
                updatePrescriptionStatus({
                  prescription,
                  newStatus: PrescriptionStatus.completed,
                });
              }}
            >
              <CheckCircleIcon />
              {t("mark_as_completed")}
            </DropdownMenuItem>
          )}
          {isActive && (
            <DropdownMenuItem
              disabled={isPending}
              onSelect={() => {
                updatePrescriptionStatus({
                  prescription,
                  newStatus: PrescriptionStatus.cancelled,
                });
              }}
              variant="destructive"
            >
              <XCircleIcon />
              {t("cancel_prescription")}
            </DropdownMenuItem>
          )}
          {!isActive && (
            <DropdownMenuItem
              disabled={isPending}
              onSelect={() => {
                updatePrescriptionStatus({
                  prescription,
                  newStatus: PrescriptionStatus.active,
                });
              }}
            >
              <RotateCcwIcon />
              {t("reactivate_prescription")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};
