import { LogOut, UserRound, UserRoundPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/Common/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { AuthCard } from "@/components/Auth/AuthCard";
import { AuthLayout } from "@/components/Auth/AuthLayout";
import { ButtonLink } from "@/components/Common/ButtonLink";

import { usePatientSignOut } from "@/hooks/usePatientSignOut";
import { usePatientContext } from "@/hooks/usePatientUser";

import { navigate } from "@/lib/router/navigate";

import { PeopleList } from "./components/PeopleList";

export default function SelectProfile() {
  const { t } = useTranslation();
  const context = usePatientContext();
  const signOut = usePatientSignOut();
  const patients = context?.patients;
  const [draftId, setDraftId] = useState<string>();
  const chosen =
    patients?.find((patient) => patient.id === draftId) ??
    context?.selectedPatient;

  const hasSinglePatient = patients?.length === 1;
  const hasNoPatients = patients?.length === 0;
  const redirected = useRef(false);
  useEffect(() => {
    if (!hasSinglePatient || redirected.current) return;
    redirected.current = true;
    navigate({ to: "/patient/home", replace: true });
  }, [hasSinglePatient]);

  if (hasSinglePatient) return null;

  const onContinue = () => {
    if (!chosen) return;
    context?.setSelectedPatient(chosen);
    navigate({ to: "/patient/home", replace: true });
  };

  const description = patients
    ? hasNoPatients
      ? t("no_people_on_number_description")
      : t("choose_a_patient_description", { count: patients.length })
    : undefined;

  return (
    <AuthLayout>
      <AuthCard
        title={hasNoPatients ? t("no_people_on_number") : t("choose_a_patient")}
        description={description}
      >
        {context?.isPatientsError ? (
          <EmptyState
            className="rounded-2xl border border-dashed"
            icon={<UserRound className="size-6 text-muted-foreground" />}
            title={t("could_not_load_patients")}
            action={
              <Button variant="outline" onClick={context.refetchPatients}>
                {t("retry")}
              </Button>
            }
          />
        ) : hasNoPatients ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-2xl bg-primary-50/60 py-4 dark:bg-primary-950/30">
              <img
                src="/images/no_patients.svg"
                alt=""
                className="mx-auto h-36 w-auto"
              />
            </div>
            <div className="flex flex-col gap-2">
              <ButtonLink
                size="lg"
                variant="primary"
                className="w-full"
                to="/patient/profile/add"
              >
                <UserRoundPlus />
                <span>{t("register_patient")}</span>
              </ButtonLink>
              <Button
                size="lg"
                variant="outline"
                className="w-full text-destructive"
                onClick={signOut}
              >
                <LogOut />
                {t("logout")}
              </Button>
            </div>
          </div>
        ) : patients ? (
          <div className="flex flex-col">
            <div className="-mx-1 max-h-[min(26rem,55dvh)] overflow-y-auto px-1 py-1">
              <PeopleList
                patients={patients}
                selectedId={chosen?.id}
                onSelect={(patient) => setDraftId(patient.id)}
              />
            </div>
            <Button
              size="lg"
              className="mt-4 w-full"
              disabled={!chosen}
              onClick={onContinue}
            >
              {chosen
                ? t("continue_as", { name: chosen.name.split(" ")[0] })
                : t("continue")}
            </Button>
          </div>
        ) : (
          <div aria-busy="true" className="flex flex-col gap-2">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-18 w-full rounded-2xl" />
            ))}
          </div>
        )}
      </AuthCard>
    </AuthLayout>
  );
}
