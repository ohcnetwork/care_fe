import { Link } from "@tanstack/react-router";
import { ChevronRight, FileText, Pill } from "lucide-react";
import { useTranslation } from "react-i18next";

import { formatDateTime } from "@/Utils/utils";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import {
  reportCategory,
  reportTitle,
} from "@/pages/Patient/records/reportDisplay";
import { usePatientEncounterRecords } from "@/pages/Patient/records/usePatientRecords";

function VisitRecordRow({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  children: React.ReactElement;
}) {
  return (
    <div className="relative flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5 hover:bg-accent">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:size-4">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{title}</p>
        <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
      </div>
      <ChevronRight
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
      {children}
    </div>
  );
}

export function VisitRecords({ encounterId }: { encounterId?: string }) {
  const { t } = useTranslation();
  const { prescriptions, reports, isLoading, isError, refetch } =
    usePatientEncounterRecords(encounterId);

  if (!encounterId) return null;
  if (isLoading) return <Skeleton className="h-16 w-full rounded-lg" />;
  if (isError) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed bg-card px-3 py-2.5">
        <p className="text-sm text-muted-foreground">
          {t("could_not_load_records")}
        </p>
        <Button variant="outline" size="sm" onClick={refetch}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  if (!prescriptions.length && !reports.length) return null;

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-muted-foreground">
        {t("from_this_visit")}
      </h2>
      {prescriptions.map((prescription) => (
        <VisitRecordRow
          key={prescription.id}
          icon={<Pill />}
          title={prescription.name || t("prescription")}
          subtitle={formatDateTime(prescription.created_date, "dd MMM yyyy")}
        >
          <Link
            to="/patient/records/prescriptions/$prescriptionId"
            params={{ prescriptionId: prescription.id }}
            className="absolute inset-0"
            aria-label={prescription.name || t("prescription")}
          />
        </VisitRecordRow>
      ))}
      {reports.map((report) => {
        const { title } = reportTitle(report, t);
        return (
          <VisitRecordRow
            key={report.id}
            icon={<FileText />}
            title={title}
            subtitle={[
              reportCategory(report, t),
              formatDateTime(report.created_date, "dd MMM yyyy"),
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            <Link
              to="/patient/records/reports/$reportId"
              params={{ reportId: report.id }}
              className="absolute inset-0"
              aria-label={title}
            />
          </VisitRecordRow>
        );
      })}
    </section>
  );
}
