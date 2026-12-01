import { format } from "date-fns";
import type { TFunction } from "i18next";

import type { UnprescribedMedicationGroup } from "@/components/Medicine/MedicationAdministration/utils";
import {
  formatDosage,
  formatDoseQuantity,
  formatFrequency,
} from "@/components/Medicine/utils";

import {
  type PrintPatientHeader,
  buildGeneratedFooter,
  buildPatientHeader,
} from "@/print/patientDetails";
import type { EncounterRead } from "@/types/emr/encounter/encounter";
import type { MedicationAdministrationRead } from "@/types/emr/medicationAdministration/medicationAdministration";
import {
  type MedicationRequestRead,
  getMedicationActiveWindow,
} from "@/types/emr/medicationRequest/medicationRequest";
import type { AdministrableProductType } from "@/types/inventory/productKnowledge/productKnowledge";
import { formatPatientAge } from "@/Utils/utils";

export interface GroupedMedication {
  productId: string;
  productName: string;
  requests: MedicationRequestRead[];
  isPRN: boolean;
  hasActiveRequests: boolean;
}

export interface TimeSlot {
  label: string;
  start: number;
  end: number;
}

/**
 * Administrations by request ID (or by what was given when there is no
 * prescription), date (`yyyy-MM-dd`) and time slot label.
 */
export type AdministrationIndex = Record<
  string,
  Record<string, Record<string, MedicationAdministrationRead[]>>
>;

type PrintRow =
  MedicationAdministrationPrintContent["sections"][number]["ranges"][number]["rows"][number];

export interface MedicationAdministrationPrintContent {
  labels: Record<string, string>;
  patient: PrintPatientHeader;
  title: string;
  info: { patient_name: string; age_sex: string; encounter_date: string };
  slot_labels: string[];
  sections: {
    title: string;
    prn: boolean;
    /** One chart per week. */
    ranges: {
      label: string;
      days: { weekday: string; date: string }[];
      rows: {
        name: string;
        summaries: string[];
        orders: string | null;
        /** Administrations per day and slot, day by day. */
        counts: number[];
        /** Administration times (`HH:mm`) per day and slot, day by day. */
        times: string[][];
        /** Amount given at each of those times; empty when not recorded. */
        amounts: string[][];
      }[];
    }[];
  }[];
  footer: { left: string; right: string };
}

export function buildMedicationAdministrationPrintContent({
  encounter,
  groupedMedications,
  unprescribedGroups,
  dateRanges,
  adminIndex,
  timeSlots,
  isMedication,
  productType,
  t,
}: {
  encounter: EncounterRead;
  groupedMedications: {
    regular: GroupedMedication[];
    prn: GroupedMedication[];
  };
  unprescribedGroups: UnprescribedMedicationGroup[];
  dateRanges: Date[][];
  adminIndex: AdministrationIndex;
  timeSlots: TimeSlot[];
  isMedication: boolean;
  productType: AdministrableProductType;
  t: TFunction;
}): MedicationAdministrationPrintContent {
  const startOf = (group: GroupedMedication) =>
    Math.min(
      ...group.requests.map((request) =>
        getMedicationActiveWindow(request).start.getTime(),
      ),
    );

  // Administrations per day and slot, day by day, for the given index keys.
  const collectAdministrations = (dates: Date[], keys: string[]) =>
    dates.flatMap((date) => {
      const dateKey = format(date, "yyyy-MM-dd");
      return timeSlots.map((slot) =>
        keys.flatMap((key) => adminIndex[key]?.[dateKey]?.[slot.label] ?? []),
      );
    });

  const buildRow = (
    row: Pick<PrintRow, "name" | "summaries" | "orders">,
    administrations: MedicationAdministrationRead[][],
  ): PrintRow => {
    const sorted = administrations.map((admins) =>
      [...admins].sort(
        (a, b) =>
          new Date(a.occurrence_period_start).getTime() -
          new Date(b.occurrence_period_start).getTime(),
      ),
    );
    return {
      ...row,
      counts: sorted.map((admins) => admins.length),
      times: sorted.map((admins) =>
        admins.map((admin) =>
          format(new Date(admin.occurrence_period_start), "HH:mm"),
        ),
      ),
      amounts: sorted.map((admins) =>
        admins.map((admin) => formatDoseQuantity(admin.dosage?.dose)),
      ),
    };
  };

  // One chart per week; weeks without rows are left out.
  const buildRanges = (
    buildRows: (dates: Date[], weekEnd: number) => PrintRow[],
  ) =>
    dateRanges
      .map((dates) => {
        const weekEnd = new Date(dates[dates.length - 1]);
        weekEnd.setHours(23, 59, 59, 999);
        return {
          label: `${format(dates[0], "dd MMM yyyy")} – ${format(dates[dates.length - 1], "dd MMM yyyy")}`,
          days: dates.map((date) => ({
            weekday: format(date, "EEE"),
            date: format(date, "dd/MM"),
          })),
          rows: buildRows(dates, weekEnd.getTime()),
        };
      })
      .filter((range) => range.rows.length > 0);

  const buildSection = (
    title: string,
    groups: GroupedMedication[],
    prn: boolean,
  ) => ({
    title,
    prn,
    ranges: buildRanges((dates, weekEnd) =>
      groups.flatMap((group) => {
        const administrations = collectAdministrations(
          dates,
          group.requests.map((request) => request.id),
        );
        // Hide the row for weeks that end before the medication started.
        if (
          startOf(group) > weekEnd &&
          administrations.every((admins) => admins.length === 0)
        ) {
          return [];
        }
        const instructions = group.requests[0].dosage_instruction;
        return [
          buildRow(
            {
              name: group.productName,
              summaries: instructions
                .map((di) =>
                  [
                    formatDosage(di),
                    di.route?.display,
                    prn ? t("as_needed") : formatFrequency(di),
                  ]
                    .filter(Boolean)
                    .join(" · "),
                )
                .filter(Boolean),
              orders:
                group.requests.length > 1
                  ? `(${group.requests.length} ${t("orders")})`
                  : null,
            },
            administrations,
          ),
        ];
      }),
    ),
  });

  const buildUnprescribedSection = () => ({
    title: isMedication
      ? t("not_prescribed_medications")
      : t("not_prescribed_nutritional_products"),
    prn: false,
    ranges: buildRanges((dates, weekEnd) =>
      unprescribedGroups.flatMap((group) => {
        const firstGiven = Math.min(
          ...group.administrations.map((admin) =>
            new Date(admin.occurrence_period_start).getTime(),
          ),
        );
        if (firstGiven > weekEnd) return [];
        const latest = group.latestAdministration;
        const summary = [
          formatDoseQuantity(latest.dosage?.dose),
          latest.dosage?.route?.display,
        ]
          .filter(Boolean)
          .join(" · ");
        return [
          buildRow(
            {
              name: group.productName,
              summaries: summary ? [summary] : [],
              orders: null,
            },
            collectAdministrations(dates, [group.productId]),
          ),
        ];
      }),
    ),
  });

  const sections = [
    groupedMedications.regular.length > 0 &&
      buildSection(
        isMedication
          ? t("regular_medications")
          : t("regular_nutritional_products"),
        groupedMedications.regular,
        false,
      ),
    groupedMedications.prn.length > 0 &&
      buildSection(
        `${isMedication ? t("prn_medications") : t("prn_nutritional_products")} (${t("as_needed")})`,
        groupedMedications.prn,
        true,
      ),
    unprescribedGroups.length > 0 && buildUnprescribedSection(),
  ].filter((section) => section !== false);

  return {
    labels: {
      patient: t("patient"),
      patient_name: t("patient_name"),
      age_sex: `${t("age")} / ${t("sex")}`,
      encounter_date: t("encounter_date"),
      product: t(productType),
    },
    patient: buildPatientHeader(encounter.patient),
    title: isMedication
      ? t("medication_administration_record")
      : t("nutritional_product_administration_record"),
    info: {
      patient_name: encounter.patient.name,
      age_sex: `${formatPatientAge(encounter.patient, true)}, ${t(`GENDER__${encounter.patient.gender}`)}`,
      encounter_date: encounter.period?.start
        ? format(new Date(encounter.period.start), "dd MMM yyyy")
        : "",
    },
    slot_labels: timeSlots.map((slot) => slot.label.slice(0, 2)),
    sections,
    footer: {
      ...buildGeneratedFooter(t),
      left: isMedication
        ? t("computer_generated_medication_administration")
        : t("computer_generated_nutritional_product_administration"),
    },
  };
}
