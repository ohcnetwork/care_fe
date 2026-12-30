import { format } from "date-fns";
import type { TFunction } from "i18next";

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
import { getMedicationActiveWindow } from "@/types/emr/medicationRequest/medicationRequest";
import type { AdministrableProductType } from "@/types/inventory/productKnowledge/productKnowledge";
import { formatPatientAge } from "@/Utils/utils";

import type { GroupedMedication } from "./utils";

export interface TimeSlot {
  label: string;
  start: number;
  end: number;
}

/** Administrations by request ID, date (`yyyy-MM-dd`) and time slot label. */
export type AdministrationIndex = Record<
  string,
  Record<string, Record<string, MedicationAdministrationRead[]>>
>;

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
  dateRanges,
  adminIndex,
  timeSlots,
  isMedication,
  productType,
  t,
}: {
  encounter: EncounterRead;
  groupedMedications: GroupedMedication[];
  dateRanges: Date[][];
  adminIndex: AdministrationIndex;
  timeSlots: TimeSlot[];
  isMedication: boolean;
  productType: AdministrableProductType;
  t: TFunction;
}): MedicationAdministrationPrintContent {
  // Administrations identify an order, not an individual instruction. Keep
  // mixed orders together and label each instruction by its own frequency.
  const orders = groupedMedications.flatMap(({ productName, requests }) =>
    requests.map((request) => ({
      productName:
        request.requested_product?.name ||
        request.medication?.display ||
        productName,
      request,
      start: getMedicationActiveWindow(request).start,
      prn:
        request.dosage_instruction.length > 0 &&
        request.dosage_instruction.every((di) => di.as_needed_boolean),
    })),
  );
  const regularOrders = orders.filter((order) => !order.prn);
  const prnOrders = orders.filter((order) => order.prn);

  const buildSection = (
    title: string,
    sectionOrders: typeof orders,
    prn: boolean,
  ) => ({
    title,
    prn,
    ranges: dateRanges
      .map((dates) => ({
        label: `${format(dates[0], "dd MMM yyyy")} – ${format(dates[dates.length - 1], "dd MMM yyyy")}`,
        days: dates.map((date) => ({
          weekday: format(date, "EEE"),
          date: format(date, "dd/MM"),
        })),
        rows: sectionOrders.flatMap(({ productName, request, start }) => {
          const administrations = dates.flatMap((date) => {
            const dateKey = format(date, "yyyy-MM-dd");
            return timeSlots.map((slot) =>
              (adminIndex[request.id]?.[dateKey]?.[slot.label] ?? [])
                .slice()
                .sort(
                  (a, b) =>
                    new Date(a.occurrence_period_start).getTime() -
                    new Date(b.occurrence_period_start).getTime(),
                ),
            );
          });
          // Hide the row for weeks that end before the medication started.
          const weekEnd = new Date(dates[dates.length - 1]);
          weekEnd.setHours(23, 59, 59, 999);
          if (
            start > weekEnd &&
            administrations.every((admins) => admins.length === 0)
          ) {
            return [];
          }
          return [
            {
              name: productName,
              summaries: request.dosage_instruction
                .map((di) =>
                  [
                    formatDosage(di),
                    di.route?.display,
                    di.as_needed_boolean ? t("as_needed") : formatFrequency(di),
                  ]
                    .filter(Boolean)
                    .join(" · "),
                )
                .filter(Boolean),
              orders: request.status === "active" ? null : t(request.status),
              counts: administrations.map((admins) => admins.length),
              times: administrations.map((admins) =>
                admins.map((admin) =>
                  format(new Date(admin.occurrence_period_start), "HH:mm"),
                ),
              ),
              amounts: administrations.map((admins) =>
                admins.map((admin) => formatDoseQuantity(admin.dosage?.dose)),
              ),
            },
          ];
        }),
      }))
      .filter((range) => range.rows.length > 0),
  });

  const sections = [
    regularOrders.length > 0 &&
      buildSection(
        isMedication
          ? t("regular_medications")
          : t("regular_nutritional_products"),
        regularOrders,
        false,
      ),
    prnOrders.length > 0 &&
      buildSection(
        `${isMedication ? t("prn_medications") : t("prn_nutritional_products")} (${t("as_needed")})`,
        prnOrders,
        true,
      ),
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
