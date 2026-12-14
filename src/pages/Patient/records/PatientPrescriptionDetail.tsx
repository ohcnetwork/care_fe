import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import { formatDateTime } from "@/Utils/utils";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { PRESCRIPTION_STATUS_STYLES } from "@/types/emr/prescription/prescription";

import { MedicationView, prescribedMedicines } from "./prescriptionDisplay";
import { RecordFallback, RecordPage } from "./RecordPage";
import {
  usePatientPrescription,
  useRecordsListOnPatientSwitch,
} from "./usePatientRecords";

function MedicineName({ medication }: { medication: MedicationView }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span
        className={cn(
          "font-semibold",
          medication.inactiveStatus && "text-muted-foreground",
        )}
      >
        {medication.name}
      </span>
      {medication.inactiveStatus && (
        <Badge variant="secondary" size="sm">
          {medication.inactiveStatus}
        </Badge>
      )}
    </span>
  );
}

function Lines({ values }: { values: string[] }) {
  return (
    <>
      {values.map((value, index) => (
        <span key={index} className="block">
          {value || "—"}
        </span>
      ))}
    </>
  );
}

function MedicationsTable({ medications }: { medications: MedicationView[] }) {
  const { t } = useTranslation();
  return (
    <div className="hidden overflow-hidden rounded-xl border bg-card shadow-xs sm:block [&>div]:rounded-none [&>div]:border-0">
      <Table className="table-fixed">
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="w-[40%] px-4">{t("medicine")}</TableHead>
            <TableHead className="w-[16%] px-4">{t("dose")}</TableHead>
            <TableHead className="w-[26%] px-4">{t("when_to_take")}</TableHead>
            <TableHead className="w-[18%] px-4">{t("duration")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {medications.map((medication) => (
            <TableRow key={medication.id} className="hover:bg-transparent">
              <TableCell className="px-4 py-3 align-top whitespace-normal">
                <MedicineName medication={medication} />
                {medication.dosages.map(
                  (dosage, index) =>
                    dosage.notes && (
                      <span
                        key={index}
                        className="mt-0.5 block text-sm text-muted-foreground"
                      >
                        {dosage.notes}
                      </span>
                    ),
                )}
              </TableCell>
              <TableCell className="px-4 py-3 align-top whitespace-normal">
                <Lines values={medication.dosages.map((d) => d.dose)} />
              </TableCell>
              <TableCell className="px-4 py-3 align-top whitespace-normal">
                <Lines values={medication.dosages.map((d) => d.when)} />
              </TableCell>
              <TableCell className="px-4 py-3 align-top whitespace-normal">
                <Lines values={medication.dosages.map((d) => d.duration)} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function MedicationsList({ medications }: { medications: MedicationView[] }) {
  return (
    <ul className="divide-y rounded-xl border bg-card shadow-xs sm:hidden">
      {medications.map((medication) => (
        <li key={medication.id} className="space-y-1 px-3.5 py-3">
          <MedicineName medication={medication} />
          {medication.dosages.map((dosage, index) => (
            <Fragment key={index}>
              <p className="text-sm">
                {[dosage.dose, dosage.when, dosage.duration]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {dosage.notes && (
                <p className="text-sm text-muted-foreground">{dosage.notes}</p>
              )}
            </Fragment>
          ))}
        </li>
      ))}
    </ul>
  );
}

export default function PatientPrescriptionDetail({
  prescriptionId,
}: {
  prescriptionId: string;
}) {
  const { t } = useTranslation();
  useRecordsListOnPatientSwitch();
  const {
    data: prescription,
    isLoading,
    error,
    refetch,
  } = usePatientPrescription(prescriptionId);

  if (!prescription) {
    return (
      <RecordPage title={t("prescription")}>
        <RecordFallback isLoading={isLoading} error={error} onRetry={refetch} />
      </RecordPage>
    );
  }

  const medications = prescribedMedicines(prescription, t).sort(
    (a, b) => Number(!!a.inactiveStatus) - Number(!!b.inactiveStatus),
  );

  return (
    <RecordPage
      header={
        <div className="space-y-1">
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xl font-bold tracking-tight md:text-3xl">
            {prescription.name || t("prescription")}
            {prescription.status && (
              <Badge variant={PRESCRIPTION_STATUS_STYLES[prescription.status]}>
                {t(prescription.status)}
              </Badge>
            )}
          </h1>
          <p className="text-sm text-muted-foreground">
            {[
              formatDateTime(
                prescription.created_date,
                "dd MMM yyyy, h:mm aaa",
              ),
              t("medicine_count", {
                count: medications.length,
              }),
            ].join(" · ")}
          </p>
        </div>
      }
    >
      <MedicationsTable medications={medications} />
      <MedicationsList medications={medications} />
    </RecordPage>
  );
}
