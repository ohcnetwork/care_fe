import {
  Check,
  Droplet,
  Hash,
  Home,
  Info,
  MapPin,
  Phone,
  UserPlus,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Skeleton } from "@/components/ui/skeleton";

import { ButtonLink } from "@/components/Common/ButtonLink";
import { PatientAge } from "@/components/Patient/PatientAge";

import { usePatientContext } from "@/hooks/usePatientUser";

import { PublicPatientRead } from "@/types/emr/patient/patient";

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function Avatar({ name, large }: { name: string; large?: boolean }) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg border border-primary-200 bg-primary-50 font-semibold text-primary-700",
        large ? "size-14 text-lg" : "size-9 text-sm",
      )}
    >
      {initials(name)}
    </div>
  );
}

function Detail({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-w-0 gap-3">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:size-4">
        {icon}
      </div>
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd
          className={cn(
            "text-sm font-medium break-words",
            !value && "font-normal text-muted-foreground italic",
          )}
        >
          {value || t("not_specified")}
        </dd>
      </div>
    </div>
  );
}

function PersonOption({
  patient,
  selected,
  onSelect,
}: {
  patient: PublicPatientRead;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors",
        selected
          ? "border-primary-300 bg-primary-50/60"
          : "border-transparent hover:bg-muted",
      )}
    >
      <Avatar name={patient.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{patient.name}</p>
        <p className="truncate text-xs text-muted-foreground">
          <PatientAge patient={patient} /> · {t(`GENDER__${patient.gender}`)}
        </p>
      </div>
      {selected && <Check className="size-4 shrink-0 text-primary-700" />}
    </button>
  );
}

function PersonDetails({ patient }: { patient: PublicPatientRead }) {
  const { t } = useTranslation();
  return (
    <section className="rounded-xl border bg-card shadow-sm">
      <div className="flex items-center gap-4 border-b p-5">
        <Avatar name={patient.name} large />
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">{patient.name}</h2>
          <p className="text-sm text-muted-foreground">
            <PatientAge patient={patient} abbreviated={false} /> ·{" "}
            {t(`GENDER__${patient.gender}`)}
          </p>
        </div>
      </div>
      <dl className="grid gap-5 p-5 sm:grid-cols-2">
        <Detail
          icon={<Phone />}
          label={t("phone_number")}
          value={patient.phone_number}
        />
        <Detail
          icon={<Droplet />}
          label={t("blood_group")}
          value={
            patient.blood_group
              ? t(`BLOOD_GROUP_LONG__${patient.blood_group}`)
              : undefined
          }
        />
        <Detail
          icon={<MapPin />}
          label={t("location")}
          value={patient.geo_organization?.name}
        />
        <Detail
          icon={<Hash />}
          label={t("pincode")}
          value={patient.pincode || undefined}
        />
        <div className="sm:col-span-2">
          <Detail
            icon={<Home />}
            label={t("address")}
            value={patient.address}
          />
        </div>
      </dl>
      <p className="flex items-start gap-2 border-t bg-muted/40 px-5 py-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        {t("profile_changes_at_facility")}
      </p>
    </section>
  );
}

// The OTP API has no update, so changes go through a facility.
export default function PatientPortalProfile() {
  const { t } = useTranslation();
  const context = usePatientContext();
  const patients = context?.patients;
  const selected = context?.selectedPatient;

  return (
    <div className="container mx-auto max-w-5xl space-y-6 py-6 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
            {t("profile")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("people_on_phone_number", {
              phone: context?.tokenData.phoneNumber,
            })}
          </p>
        </div>
      </div>

      {!patients ? (
        <div className="grid gap-6 md:grid-cols-[280px_1fr]">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : patients.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card p-8 text-center">
          <p className="font-medium">{t("no_people_on_number")}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("no_people_on_number_description")}
          </p>
          <ButtonLink
            variant="primary"
            className="mt-4"
            to="/patient/profile/add"
          >
            <UserPlus />
            <span>{t("add_a_person")}</span>
          </ButtonLink>
        </div>
      ) : (
        <div className="grid items-start gap-6 md:grid-cols-[280px_1fr]">
          <aside className="space-y-2 rounded-xl border bg-card p-2 shadow-sm">
            <p className="px-2 pt-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t("people_count", { count: patients.length })}
            </p>
            <div role="radiogroup" aria-label={t("switch_patient")}>
              {patients.map((patient) => (
                <PersonOption
                  key={patient.id}
                  patient={patient}
                  selected={patient.id === selected?.id}
                  onSelect={() => context?.setSelectedPatient(patient)}
                />
              ))}
            </div>
            <ButtonLink
              variant="ghost"
              className="w-full justify-start text-primary-700"
              to="/patient/profile/add"
            >
              <UserPlus />
              <span>{t("add_a_person")}</span>
            </ButtonLink>
          </aside>
          {selected && <PersonDetails patient={selected} />}
        </div>
      )}
    </div>
  );
}
