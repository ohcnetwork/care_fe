import {
  PatientDeceasedInfo,
  PatientHeader,
} from "@/components/Patient/PatientHeader";
import { PatientTagsDisplay } from "@/components/Patient/PatientTagsDisplay";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  ArrowLeft,
  Blocks,
  ChartLine,
  Eye,
  File,
  FileCheck,
  FileText,
  Folder,
  GitPullRequestArrow,
  ListChecks,
  MessageCircle,
  Monitor,
  PanelsTopLeft,
  Pill,
  ShieldAlert,
  Syringe,
} from "lucide-react";
import { useEffect, useState } from "react";
import { EncounterReferralsTab } from "./tabs/referrals";

import Loading from "@/components/Common/Loading";
import Page from "@/components/Common/Page";
import { EncounterCommandDialog } from "@/components/Encounter/EncounterCommandDialog";
import { ReferralEncounterContext } from "@/components/Referral/ReferralEncounterContext";
import { appendReferralNativeContext } from "@/components/Referral/referralNativeNavigation";
import { Card } from "@/components/ui/card";
import { useShortcutSubContext } from "@/context/ShortcutContext";
import { useCareAppTabs } from "@/hooks/useCareApps";
import { cn } from "@/lib/utils";
import { ClinicalHistoryLink } from "@/pages/Encounters/ClinicalHistoryLink";
import EncounterDetailsHeader from "@/pages/Encounters/EncounterDetailsHeader";
import { EncounterTab } from "@/pages/Encounters/EncounterNavigation";
import { EncounterProgressAction } from "@/pages/Encounters/EncounterProgressAction";
import { EncounterConsentsTab } from "@/pages/Encounters/tabs/consents";
import { EncounterDetectedIssuesTab } from "@/pages/Encounters/tabs/detected-issues";
import { EncounterDevicesTab } from "@/pages/Encounters/tabs/devices";
import { EncounterFilesTab } from "@/pages/Encounters/tabs/files";
import { EncounterImmunizationsTab } from "@/pages/Encounters/tabs/immunizations";
import { EncounterMedicinesTab } from "@/pages/Encounters/tabs/medicines";
import { EncounterObservationsTab } from "@/pages/Encounters/tabs/observations";
import { EncounterOverviewTab } from "@/pages/Encounters/tabs/overview";
import { EncounterPlotsTab } from "@/pages/Encounters/tabs/plots";
import { EncounterResponsesTab } from "@/pages/Encounters/tabs/responses";
import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { EncounterWorkspaceContent } from "@/pages/Encounters/workspace/EncounterWorkspaceContent";
import { EncounterWorkspaceSwitcher } from "@/pages/Encounters/workspace/EncounterWorkspaceSwitcher";
import { PLUGIN_Component } from "@/PluginEngine";
import {
  EncounterRead,
  inactiveEncounterStatus,
} from "@/types/emr/encounter/encounter";
import { PatientRead } from "@/types/emr/patient/patient";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import { navigateBackFrom } from "@/Utils/navigationTrail";
import { entriesOf, goBack } from "@/Utils/utils";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AppointmentEncounterHeader } from "./AppointmentEncounterHeader";
import { EncounterDiagnosticReportsTab } from "./tabs/diagnostic-reports";
import { EncounterNotesTab } from "./tabs/notes";
import { EncounterServiceRequestTab } from "./tabs/service-requests";

export interface PluginEncounterTabProps {
  encounter: EncounterRead;
  patient: PatientRead;
}

interface Props {
  tab?: string;
}

export const EncounterShow = (props: Props) => {
  const {
    facilityId,
    primaryEncounter,
    selectedEncounter,
    isSelectedEncounterLoading,
    primaryEncounterId,
    selectedEncounterId,
    setSelectedEncounter,
    isPrimaryEncounterLoading,
    patientId,
    patient,
    isPatientLoading,
    canWritePrimaryEncounter,
    canWriteSelectedEncounter,
    canWriteClinicalData,
    canReadClinicalData,
    canReadSelectedEncounter,
    selectedEncounterPermissions,
    actions: {
      markAsCompleted,
      dispense,
      viewLocationHistory,
      manageCareTeam,
      manageDepartments,
    },
  } = useEncounter();

  const [actionsOpen, setActionsOpen] = useState(false);
  useShortcutSubContext("encounter");

  const { t } = useTranslation();
  const pluginTabs = useCareAppTabs<PluginEncounterTabProps>("encounterTabs");

  const canAccess = canReadClinicalData || canReadSelectedEncounter;
  useEffect(() => {
    if (!isPrimaryEncounterLoading && !isPatientLoading && !canAccess) {
      toast.error(t("permission_denied_encounter"));
      goBack("/");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPrimaryEncounterLoading, isPatientLoading]);

  // Rendered while loading too: with no app sidebar or header on this route,
  // it is the only way out if the encounter fails to load.
  const backButton = (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-shortcut-id="go-back"
      className="min-h-11 w-fit text-gray-700 md:min-h-8"
      onClick={() =>
        // Sections, forms and historical encounters (with their detail
        // pages) are all this patient's chart; leave to the page it was
        // opened from, else the patient.
        navigateBackFrom(
          (pathname) => !pathname.includes(`/patient/${patientId}/encounter/`),
          facilityId
            ? `/facility/${facilityId}/patient/${patientId}`
            : `/patient/${patientId}`,
        )
      }
    >
      <ArrowLeft aria-hidden="true" />
      {t("back")}
    </Button>
  );

  if (isPrimaryEncounterLoading || !primaryEncounter || !patient) {
    return (
      <div className="flex flex-col gap-2 md:px-1">
        {backButton}
        {/* Not only a loader: the boot screen must not cover the Back button,
            which stays the way out if the encounter never loads. */}
        <Loading holdLoadingScreen={false} />
      </div>
    );
  }

  const tabs: Record<string, EncounterTab> = {
    updates: {
      icon: PanelsTopLeft,
      label: t(`ENCOUNTER_TAB__updates`),
      component: <EncounterOverviewTab />,
      hideTitle: true,
      shortcutId: "encounter-overview",
    },
    detected_issues: {
      icon: ShieldAlert,
      label: t("detected_issues"),
      visible: selectedEncounterPermissions.canReadDetectedIssue,
      // Keyed by the encounter: a report that is being written belongs to
      // one encounter, and must not carry over to the next one selected.
      component: <EncounterDetectedIssuesTab key={selectedEncounterId} />,
    },
    responses: {
      icon: MessageCircle,
      label: t(`ENCOUNTER_TAB__qnr_responses`),
      visible: canReadClinicalData,
      component: (
        <EncounterResponsesTab
          patientId={patientId}
          encounterId={selectedEncounterId}
          canAccess={canAccess}
          readOnly={!canWriteClinicalData}
          heading={
            <h1 className="min-w-0 truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl">
              {t(`ENCOUNTER_TAB__qnr_responses`)}
            </h1>
          }
        />
      ),
      // The tab draws its own heading, on the same row as its filters.
      hideTitle: true,
      shortcutId: "responses",
    },
    observations: {
      icon: Eye,
      label: t(`ENCOUNTER_TAB__observations`),
      visible: canReadClinicalData,
      component: <EncounterObservationsTab />,
      shortcutId: "observations",
    },
    medicines: {
      icon: Pill,
      label: t("medications"),
      visible: canReadClinicalData,
      component: <EncounterMedicinesTab />,
      shortcutId: "medicines",
    },
    immunizations: {
      icon: Syringe,
      label: t(`ENCOUNTER_TAB__immunizations`),
      visible: canReadClinicalData,
      component: <EncounterImmunizationsTab />,
      shortcutId: "immunizations",
    },
    referrals: {
      icon: GitPullRequestArrow,
      label: t("referrals"),
      visible:
        selectedEncounterPermissions.canReadReferral ||
        selectedEncounterPermissions.canCreateReferral,
      component: <EncounterReferralsTab />,
      shortcutId: "referrals",
    },
    service_requests: {
      icon: ListChecks,
      label: t(`ENCOUNTER_TAB__service_requests`),
      visible: canReadClinicalData,
      component: <EncounterServiceRequestTab />,
      shortcutId: "service-requests",
    },
    diagnostic_reports: {
      icon: FileText,
      label: t(`ENCOUNTER_TAB__diagnostic_reports`),
      visible: canReadClinicalData,
      component: <EncounterDiagnosticReportsTab />,
      shortcutId: "diagnostic-reports",
    },
    plots: {
      icon: ChartLine,
      label: t(`ENCOUNTER_TAB__plots`),
      visible: canReadClinicalData,
      component: <EncounterPlotsTab />,
      shortcutId: "plots",
    },
    files: {
      icon: Folder,
      label: t(`ENCOUNTER_TAB__files`),
      visible: canReadClinicalData,
      component: <EncounterFilesTab />,
      shortcutId: "files",
    },
    notes: {
      icon: File,
      label: t(`ENCOUNTER_TAB__notes`),
      visible: canReadClinicalData,
      component: <EncounterNotesTab />,
      shortcutId: "notes",
    },
    devices: {
      icon: Monitor,
      label: t(`ENCOUNTER_TAB__devices`),
      component: <EncounterDevicesTab />,
      shortcutId: "devices",
    },
    consents: {
      icon: FileCheck,
      label: t(`ENCOUNTER_TAB__consents`),
      component: <EncounterConsentsTab />,
      shortcutId: "consents",
    },

    ...Object.fromEntries(
      entriesOf(pluginTabs).map(([key, Component]) => [
        key,
        {
          label: t(`ENCOUNTER_TAB__${key}`),
          icon: Blocks,
          component: (
            <Component encounter={selectedEncounter!} patient={patient!} />
          ),
        },
      ]),
    ),
  };

  return (
    <Page title={t("encounter")} className="block md:px-1" hideTitleOnPage>
      {canWriteSelectedEncounter && (
        <>
          <Button
            className="sr-only"
            tabIndex={-1}
            onClick={() => markAsCompleted(true)}
          >
            {t("mark_as_completed")}
            <ShortcutBadge actionId="mark-as-completed" />
          </Button>
          <Button className="sr-only" tabIndex={-1} onClick={dispense}>
            {t("dispense")}
            <ShortcutBadge actionId="dispense" />
          </Button>
          <Button className="sr-only" tabIndex={-1} onClick={manageCareTeam}>
            {t("manage_care_team")}
            <ShortcutBadge actionId="manage-care-team" />
          </Button>
          <Button className="sr-only" tabIndex={-1} onClick={manageDepartments}>
            {t("update_department")}
            <ShortcutBadge actionId="manage-departments" />
          </Button>
        </>
      )}
      <Button className="sr-only" tabIndex={-1} onClick={viewLocationHistory}>
        {t("location_history")}
        <ShortcutBadge actionId="view-location-history" />
      </Button>
      <div className="@container/encounter-header flex flex-col gap-2">
        <div className="flex min-w-0 items-center justify-between gap-2">
          {backButton}
          {selectedEncounter && (
            <EncounterWorkspaceSwitcher systemTabs={tabs} />
          )}
        </div>
        <div>
          <Card className="grid gap-2 rounded-xl px-3 py-2 shadow-none @min-[28rem]/encounter-header:grid-cols-[minmax(0,1fr)_auto] @min-[28rem]/encounter-header:items-center">
            <PatientHeader
              patient={patient}
              variant="encounter"
              facilityId={facilityId}
              className="p-0 bg-transparent shadow-none"
            />
            {selectedEncounter && (
              <div className="order-3 flex min-w-0 flex-wrap items-center justify-end gap-2 @min-[28rem]/encounter-header:order-2">
                <div className="w-full min-w-0 max-w-full empty:hidden @min-[28rem]/encounter-header:w-auto">
                  <PLUGIN_Component
                    __name="PatientInfoCardQuickActions"
                    encounter={selectedEncounter}
                    className={cn(
                      buttonVariants({ variant: "primary_gradient" }),
                      "w-full rounded-md text-base font-semibold @min-[28rem]/encounter-header:w-auto",
                    )}
                  />
                </div>

                <EncounterCommandDialog
                  encounter={selectedEncounter}
                  open={actionsOpen}
                  onOpenChange={setActionsOpen}
                  trigger={
                    <Button
                      variant="primary_gradient"
                      onClick={() => setActionsOpen(true)}
                      className="h-auto min-h-11 min-w-0 flex-1 rounded-lg px-3 text-sm font-medium whitespace-normal shadow-none @min-[28rem]/encounter-header:min-h-9 @min-[28rem]/encounter-header:flex-none"
                    >
                      {t("encounter_actions")}
                      <ShortcutBadge
                        actionId="open-command-dialog"
                        className="shrink-0"
                        alwaysShow={false}
                      />
                    </Button>
                  }
                />
              </div>
            )}
            <PatientTagsDisplay
              patient={patient}
              className="order-2 min-w-0 flex-row flex-wrap items-baseline gap-x-2 gap-y-1 @min-[28rem]/encounter-header:order-3 @min-[28rem]/encounter-header:col-span-2 [&>span]:shrink-0 [&>span]:text-xs [&>span]:font-normal [&>span]:text-gray-500 [&>div]:min-w-0 [&>div]:flex-1 [&>div]:gap-1.5 [&_[data-slot=badge]]:max-w-full [&_[data-slot=badge]]:whitespace-normal [&_[data-slot=badge]]:wrap-anywhere"
            />
          </Card>
          {/* The API returns an empty object when there is no appointment. */}
          {primaryEncounter.appointment?.id && (
            <AppointmentEncounterHeader
              canWritePrimaryEncounter={canWritePrimaryEncounter}
              appointment={primaryEncounter.appointment}
              encounter={primaryEncounter}
            />
          )}
        </div>
        <PatientDeceasedInfo patient={patient} />
      </div>
      {selectedEncounterId === primaryEncounterId && (
        <ReferralEncounterContext encounter={primaryEncounter} />
      )}
      <div className="mt-2 flex min-w-0 flex-col gap-2">
        <EncounterDetailsHeader
          encounter={selectedEncounter}
          currentFacilityId={facilityId}
          isLoading={isSelectedEncounterLoading}
          isHistorical={selectedEncounterId !== primaryEncounterId}
          onReturnToCurrent={() => setSelectedEncounter(null)}
          leadingActions={canReadClinicalData && <ClinicalHistoryLink />}
          actions={
            selectedEncounterId === primaryEncounterId &&
            !primaryEncounter.appointment?.id &&
            canWritePrimaryEncounter &&
            !inactiveEncounterStatus.includes(primaryEncounter.status) && (
              <EncounterProgressAction encounter={primaryEncounter} />
            )
          }
          editUrl={
            canWriteSelectedEncounter && facilityId
              ? appendReferralNativeContext(
                  `/facility/${facilityId}/patient/${patientId}/encounter/${selectedEncounterId}/questionnaire/encounter`,
                  window.location.search,
                )
              : undefined
          }
        />

        <EncounterWorkspaceContent
          systemTabs={tabs}
          currentTab={props.tab ?? "updates"}
        />
      </div>
    </Page>
  );
};
