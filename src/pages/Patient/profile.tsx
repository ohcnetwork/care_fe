import {
  ChevronDown,
  Droplet,
  Hash,
  Home,
  Info,
  MapPin,
  Phone,
  UserPlus,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

import { SidebarUserAvatar } from "@/components/ui/sidebar/sidebar-user-avatar";

import { Avatar } from "@/components/Common/Avatar";
import { ButtonLink } from "@/components/Common/ButtonLink";
import { PatientAge } from "@/components/Patient/PatientAge";

import useBreakpoints from "@/hooks/useBreakpoints";
import { usePatientContext } from "@/hooks/usePatientUser";

import { PublicPatientRead } from "@/types/emr/patient/patient";

import { PeopleList } from "./components/PeopleList";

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

function PersonDetails({ patient }: { patient: PublicPatientRead }) {
  const { t } = useTranslation();
  return (
    <section className="rounded-xl border bg-card shadow-sm">
      <div className="flex items-center gap-4 border-b p-5">
        <div className="size-14 shrink-0">
          <Avatar name={patient.name} className="rounded-lg" />
        </div>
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

function PeopleDrawer({
  patients,
  selected,
  onSelect,
}: {
  patients: PublicPatientRead[];
  selected?: PublicPatientRead | null;
  onSelect: (patient: PublicPatientRead) => void;
}) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Drawer open={isOpen} onOpenChange={setIsOpen}>
      <DrawerTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-auto w-full justify-between gap-3 rounded-xl bg-card p-3 text-left shadow-sm"
        >
          <span className="flex min-w-0 items-center gap-3">
            {selected && <SidebarUserAvatar name={selected.name} />}
            <span className="min-w-0">
              <span className="block wrap-break-word font-semibold">
                {selected?.name}
              </span>
              <span className="block text-xs font-normal text-muted-foreground">
                {t("people_count", { count: patients.length })}
              </span>
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform",
              isOpen && "rotate-180",
            )}
          />
        </Button>
      </DrawerTrigger>
      <DrawerContent aria-describedby={undefined}>
        <DrawerHeader showCloseButton className="border-b py-2 shadow-2xs">
          <DrawerTitle className="pl-2 text-lg font-semibold">
            {t("switch_patient")}
          </DrawerTitle>
        </DrawerHeader>
        <div className="min-h-0 space-y-2 overflow-y-auto px-2 pt-2 pb-4">
          <PeopleList
            patients={patients}
            selectedId={selected?.id}
            onSelect={onSelect}
            onPick={() => setIsOpen(false)}
          />
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export default function PatientPortalProfile() {
  const { t } = useTranslation();
  const context = usePatientContext();
  const patients = context?.patients;
  const selected = context?.selectedPatient;
  const isDesktop = useBreakpoints({ default: false, md: true });
  const selectPatient = (patient: PublicPatientRead) =>
    context?.setSelectedPatient(patient);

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

      {context?.isPatientsError ? (
        <EmptyState
          className="rounded-xl border border-dashed bg-card"
          icon={<UserRound className="size-6 text-muted-foreground" />}
          title={t("could_not_load_patients")}
          action={
            <Button variant="outline" onClick={() => context.refetchPatients()}>
              {t("retry")}
            </Button>
          }
        />
      ) : !patients ? (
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
          {isDesktop ? (
            <aside className="space-y-2 rounded-xl border bg-card p-2 shadow-sm">
              <p className="px-2 pt-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {t("people_count", { count: patients.length })}
              </p>
              <PeopleList
                patients={patients}
                selectedId={selected?.id}
                onSelect={selectPatient}
              />
            </aside>
          ) : (
            <PeopleDrawer
              patients={patients}
              selected={selected}
              onSelect={selectPatient}
            />
          )}
          {selected && <PersonDetails patient={selected} />}
        </div>
      )}
    </div>
  );
}
