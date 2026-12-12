import { LogOut, UserRound, UserRoundPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import careConfig from "@careConfig";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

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

  return (
    <div className="flex min-h-dvh flex-col bg-muted/20">
      <div className="container mx-auto flex max-w-md flex-1 flex-col px-4 pt-6">
        <img
          src={careConfig.mainLogo?.dark}
          alt={t("care")}
          className="h-10 w-auto self-start"
        />
        <h1 className="mt-8 text-3xl font-semibold tracking-tight">
          {hasNoPatients ? t("no_people_on_number") : t("choose_a_patient")}
        </h1>
        {patients && (
          <p className="mt-1 text-sm text-muted-foreground">
            {hasNoPatients
              ? t("no_people_on_number_description")
              : t("choose_a_patient_description", { count: patients.length })}
          </p>
        )}
        <div className="mt-6 flex-1">
          {context?.isPatientsError ? (
            <EmptyState
              className="rounded-2xl border border-dashed bg-card"
              icon={<UserRound className="size-6 text-muted-foreground" />}
              title={t("could_not_load_patients")}
              action={
                <Button variant="outline" onClick={context.refetchPatients}>
                  {t("retry")}
                </Button>
              }
            />
          ) : hasNoPatients ? null : patients ? (
            <PeopleList
              patients={patients}
              selectedId={chosen?.id}
              onSelect={(patient) => setDraftId(patient.id)}
            />
          ) : (
            <div aria-busy="true" className="flex flex-col gap-2">
              {[0, 1, 2].map((index) => (
                <Skeleton
                  key={index}
                  className="h-18 w-full rounded-2xl bg-gray-200"
                />
              ))}
            </div>
          )}
        </div>
        {hasNoPatients ? (
          <div className="flex flex-col gap-2 pt-5 pb-6">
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
        ) : (
          <div className="sticky bottom-0 bg-linear-to-t from-muted/20 via-muted/20 pt-5 pb-6">
            <Button
              size="lg"
              className="w-full"
              disabled={!chosen}
              onClick={onContinue}
            >
              {chosen
                ? t("continue_as", { name: chosen.name.split(" ")[0] })
                : t("continue")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
