import { format } from "date-fns";
import type { TFunction } from "i18next";

import {
  formatDosage,
  formatFrequency,
  joinInstructionTexts,
} from "@/components/Medicine/utils";

import type { DetailsTablePrintContent } from "@/print/detailsTable";
import {
  buildDateRow,
  buildGeneratedFooter,
  buildMobileRow,
  buildPatientDetailRows,
  buildPatientHeader,
} from "@/print/patientDetails";
import type { StatusWatermark } from "@/print/types";
import {
  type DispenseOrderRead,
  DispenseOrderStatus,
} from "@/types/emr/dispenseOrder/dispenseOrder";
import {
  MEDICATION_DISPENSE_CANCELLED_STATUSES,
  type MedicationDispenseRead,
} from "@/types/emr/medicationDispense/medicationDispense";
import type { PatientRead } from "@/types/emr/patient/patient";
import { round } from "@/Utils/decimal";

/** Between the instructions of one dispense; box-drawing dashes aren't in the print font. */
const INSTRUCTION_SEPARATOR = "\n–\n";

const isCancelled = (dispense: MedicationDispenseRead) =>
  MEDICATION_DISPENSE_CANCELLED_STATUSES.includes(dispense.status);

/** Active dispenses, or all dispenses when none are active. */
export function getPrintableDispenses(
  dispenses: MedicationDispenseRead[],
): MedicationDispenseRead[] {
  const active = dispenses.filter((dispense) => !isCancelled(dispense));
  return active.length ? active : dispenses;
}

export function getDispenseOrderWatermark(
  dispenseOrder: DispenseOrderRead,
  t: TFunction,
): StatusWatermark | undefined {
  switch (dispenseOrder.status) {
    case DispenseOrderStatus.abandoned:
    case DispenseOrderStatus.entered_in_error:
      return {
        text: t(`dispense_order_status__${dispenseOrder.status}`),
        color: "red",
      };
    case DispenseOrderStatus.draft:
      return { text: t("dispense_order_status__draft"), color: "gray" };
    default:
      return undefined;
  }
}

export function buildDispenseOrderPrintContent({
  dispenseOrder,
  dispenses,
  patient,
  t,
}: {
  dispenseOrder: DispenseOrderRead;
  dispenses: MedicationDispenseRead[];
  patient: PatientRead;
  t: TFunction;
}): DetailsTablePrintContent {
  return {
    heading: t("dispense_order"),
    patient: buildPatientHeader(patient),
    patient_label: t("patient"),
    details: {
      left: buildPatientDetailRows(patient, t),
      right: [
        buildDateRow(t),
        buildMobileRow(patient, t),
        { label: t("location"), value: dispenseOrder.location.name },
      ],
    },
    title: dispenseOrder.name ?? null,
    note: dispenseOrder.note || null,
    table_title: t("medication_dispenses"),
    table: {
      header: [
        t("medicine"),
        t("dosage"),
        t("frequency"),
        t("quantity"),
        t("lot_batch_number"),
        t("expiry_date"),
        t("prepared_date"),
      ],
      widths: [3, null, 2, null, 1.5, null, null],
      rows: dispenses.map((dispense) => {
        const instructions = dispense.dosage_instruction ?? [];
        return [
          isCancelled(dispense)
            ? `${dispense.item.product.product_knowledge.name} (${t(dispense.status)})`
            : dispense.item.product.product_knowledge.name,
          joinInstructionTexts(
            instructions,
            (di) => formatDosage(di, { print: true }),
            INSTRUCTION_SEPARATOR,
          ),
          joinInstructionTexts(
            instructions,
            formatFrequency,
            INSTRUCTION_SEPARATOR,
          ),
          String(round(dispense.quantity) || "-"),
          dispense.item.product.batch?.lot_number || "-",
          dispense.item.product?.expiration_date
            ? format(
                new Date(dispense.item.product.expiration_date),
                "dd/MM/yyyy",
              )
            : "-",
          new Date(dispense.when_prepared).toLocaleDateString(),
        ];
      }),
    },
    footer: buildGeneratedFooter(t),
  };
}
