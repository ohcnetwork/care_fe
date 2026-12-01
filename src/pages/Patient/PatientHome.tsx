import {
  CardGridSkeleton,
  CardListSkeleton,
} from "@/components/Common/SkeletonLoading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  BedDouble,
  SquareActivity,
  Stethoscope,
  Ticket,
  Wallet,
} from "lucide-react";
import { useState } from "react";

import { pharmacyDispenseServiceAtom } from "@/atoms/pharmacy";
import { getPermissions } from "@/common/Permissions";
import { ADMISSION_ENCOUNTER_CLASSES } from "@/components/Encounter/AdmissionForm";
import CreateEncounterForm from "@/components/Encounter/CreateEncounterForm";
import { PatientInfoCard } from "@/components/Patient/PatientInfoCard";
import CreateTokenForm from "@/components/Tokens/CreateTokenForm";
import PatientTokensList from "@/components/Tokens/PatientTokensList";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/context/PermissionContext";
import { useShortcutSubContext } from "@/context/ShortcutContext";
import useBreakpoints from "@/hooks/useBreakpoints";
import { navigate } from "@/lib/router/navigate";
import BookAppointmentSheet from "@/pages/Appointments/BookAppointment/BookAppointmentSheet";
import { UpcomingAppointmentCard } from "@/pages/Appointments/components/UpcomingAppointmentCard";
import { QuickAction } from "@/pages/Encounters/tabs/overview/quick-actions";
import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";
import PatientHomeTabs from "@/pages/Patient/home/PatientHomeTabs";
import { PLUGIN_Component } from "@/PluginEngine";
import encounterApi from "@/types/emr/encounter/encounterApi";
import patientApi from "@/types/emr/patient/patientApi";
import query from "@/Utils/request/query";
import { formatDateTime, goBack } from "@/Utils/utils";
import careConfig from "@careConfig";
import { Link, useSearch } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";

export default function PatientHome() {
  useShortcutSubContext("facility:patient:home");
  const { t } = useTranslation();
  const { phone_number, year_of_birth, partial_id, flow, action } = useSearch({
    from: "/_app/facility/$facilityId/patients/home",
  });
  const queryClient = useQueryClient();

  const { facility, facilityId } = useCurrentFacility();

  const pharmacyDispenseService = useAtomValue(
    pharmacyDispenseServiceAtom(facilityId),
  );

  const isQueueFlow = flow === "queue";
  const isDispenseFlow = flow === "dispense" && pharmacyDispenseService != null;

  const [activeTab, setActiveTab] = useState("encounters");

  const { hasPermission } = usePermissions();
  const isTab = useBreakpoints({ default: true, lg: false });

  const {
    canViewAppointments,
    canWriteAppointment,
    canCreateEncounter,
    canListEncounters,
    canWriteToken,
    canListTokens,
    canReadAccount,
  } = getPermissions(hasPermission, facility?.permissions ?? []);

  const {
    data: patientData,
    isPending: isVerifyingPatient,
    isError,
  } = useQuery({
    queryKey: ["patient-verify", phone_number, year_of_birth, partial_id],
    queryFn: query(patientApi.searchRetrieve, {
      body: {
        phone_number: phone_number ?? "",
        year_of_birth: year_of_birth ?? "",
        partial_id: partial_id ?? "",
        facility: facilityId,
      },
    }),
    enabled: !!(partial_id && (year_of_birth || phone_number)),
  });

  // The same first page of active encounters as the list below
  // (PatientHomeEncounters), so this reads its cache.
  const { data: activeEncounters, isLoading: isCheckingEncounters } = useQuery({
    queryKey: ["encounters", patientData?.id, "active", 1, 15],
    queryFn: query(encounterApi.list, {
      queryParams: {
        patient: patientData?.id,
        limit: 15,
        offset: 0,
        status: "planned,in_progress,on_hold",
      },
      silent: true,
    }),
    enabled: !!patientData?.id && canListEncounters,
  });
  // An inpatient encounter still open here, which an admission would repeat.
  const activeInpatient = activeEncounters?.results.find(
    ({ encounter_class, facility: encounterFacility }) =>
      encounter_class === "imp" && encounterFacility.id === facilityId,
  );
  const [isAdmissionWarningOpen, setIsAdmissionWarningOpen] = useState(false);
  const openAdmission = () =>
    navigate({
      to: "/facility/$facilityId/patients/admission",
      params: { facilityId },
      search: { phone_number, year_of_birth, partial_id },
    });

  if (isVerifyingPatient || !facility) {
    return (
      <div className="space-y-4 md:max-w-5xl w-full mx-auto">
        <CardListSkeleton count={1} />
        <CardGridSkeleton count={4} />
      </div>
    );
  }
  return (
    <div>
      {!year_of_birth || !partial_id ? (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>
            {t("missing_required_params_for_patient_verification")}
          </AlertDescription>
        </Alert>
      ) : patientData ? (
        <div className="space-y-6 md:max-w-5xl mx-auto py-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-6 lg:col-span-2">
              <div className="">
                <PatientInfoCard
                  tags={[
                    ...patientData.instance_tags,
                    ...patientData.facility_tags,
                  ]}
                  tagEntityType="patient"
                  tagEntityId={patientData.id}
                  patient={patientData}
                  facilityId={facilityId}
                  onTagsUpdate={() => {
                    queryClient.invalidateQueries({
                      queryKey: [
                        "patient-verify",
                        phone_number,
                        year_of_birth,
                        partial_id,
                      ],
                    });
                  }}
                >
                  <PLUGIN_Component
                    __name="PatientInfoCardActions"
                    patient={patientData}
                    facilityId={facilityId}
                    className="flex justify-end"
                  />
                </PatientInfoCard>
              </div>

              {canViewAppointments && (
                <UpcomingAppointmentCard
                  patientId={patientData.id}
                  facilityId={facilityId}
                  onViewAllAppointments={() => setActiveTab("appointments")}
                />
              )}

              <div className="grid gap-4 grid-cols-2  lg:grid-cols-3">
                {canCreateEncounter && (
                  <CreateEncounterForm
                    patientId={patientData.id}
                    facilityId={facilityId}
                    patientName={patientData.name}
                    defaultOpen={isQueueFlow || action === "create_encounter"}
                    trigger={
                      <QuickAction
                        icon={<SquareActivity className="text-orange-500" />}
                        title={t("create_encounter")}
                        actionId="create-encounter"
                      />
                    }
                    disableRedirectOnSuccess={isDispenseFlow}
                    onSuccess={(encounter) => {
                      if (isDispenseFlow && pharmacyDispenseService) {
                        navigate({
                          to: "/facility/$facilityId/locations/$locationId/medication_requests/patient/$patientId/bill/dispense/$encounterId",
                          params: {
                            facilityId,
                            locationId: pharmacyDispenseService.locationId,
                            patientId: patientData.id,
                            encounterId: encounter.id,
                          },
                        });
                      }
                    }}
                  />
                )}

                {canCreateEncounter &&
                  canReadAccount &&
                  ADMISSION_ENCOUNTER_CLASSES.length > 0 && (
                    <>
                      <QuickAction
                        icon={<BedDouble className="text-blue-500" />}
                        title={t("admission")}
                        actionId="admit-patient"
                        // Until the check loads, an admitted patient would
                        // skip the warning.
                        disabled={isCheckingEncounters}
                        onClick={() =>
                          activeInpatient
                            ? setIsAdmissionWarningOpen(true)
                            : openAdmission()
                        }
                      />
                      {activeInpatient && (
                        <AlertDialog
                          open={isAdmissionWarningOpen}
                          onOpenChange={setIsAdmissionWarningOpen}
                        >
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                {t("admission_already_admitted")}
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                {activeInpatient.period.start
                                  ? t("admission_already_admitted_since", {
                                      // Same date format as the encounter cards below.
                                      date: formatDateTime(
                                        activeInpatient.period.start,
                                        "MMM dd, yyyy, hh:mm a",
                                      ),
                                    })
                                  : t("admission_already_admitted_description")}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>
                                {t("cancel")}
                              </AlertDialogCancel>
                              <AlertDialogAction
                                variant="destructive"
                                onClick={openAdmission}
                              >
                                {t("admission_admit_again")}
                              </AlertDialogAction>
                              {/* Usually what was wanted: the stay is open. */}
                              <AlertDialogAction
                                variant="primary"
                                onClick={() =>
                                  navigate({
                                    to: "/facility/$facilityId/patient/$patientId/encounter/$encounterId/$tab",
                                    params: {
                                      facilityId,
                                      patientId: patientData.id,
                                      encounterId: activeInpatient.id,
                                      tab: "updates",
                                    },
                                  })
                                }
                              >
                                {t("view_encounter")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      )}
                    </>
                  )}

                {canWriteAppointment && (
                  <BookAppointmentSheet
                    patientId={patientData.id}
                    facilityId={facilityId}
                    defaultOpen={action === "schedule"}
                    trigger={
                      <QuickAction
                        icon={<Stethoscope className="text-purple-500" />}
                        title={t("schedule_appointment")}
                        actionId="schedule-appointment"
                      />
                    }
                    onSuccess={() => {
                      queryClient.invalidateQueries({
                        queryKey: [
                          "upcoming-appointment",
                          patientData.id,
                          facilityId,
                        ],
                      });
                    }}
                  />
                )}

                {canWriteToken &&
                  careConfig.enableTokenGenerationInPatientHome && (
                    <CreateTokenForm
                      patient={patientData}
                      facilityId={facilityId}
                      trigger={
                        <QuickAction
                          icon={<Ticket className="text-gray-500" />}
                          title={t("generate_token")}
                          actionId="generate-token"
                        />
                      }
                    />
                  )}

                <QuickAction
                  icon={<Wallet />}
                  title={t("view_accounts")}
                  actionId="view-the-accounts"
                  href={`/facility/${facilityId}/billing/account?status=active&patient_filter=${patientData.id}&patient_name=${patientData.name}`}
                />
                <PLUGIN_Component
                  __name="PatientHomeQuickActions"
                  patient={patientData}
                  facilityId={facilityId}
                />
              </div>

              <PatientHomeTabs
                patientId={patientData.id}
                facility={facility}
                facilityPermissions={facility?.permissions ?? []}
                canListEncounters={canListEncounters}
                canWriteAppointment={canWriteAppointment}
                canListTokens={canListTokens}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                actions={(encounter) => (
                  <div className="flex gap-2 items-center">
                    {flow === "dispense" && pharmacyDispenseService && (
                      <Button variant="outline">
                        <Link
                          to="/facility/$facilityId/locations/$locationId/medication_requests/patient/$patientId/bill/dispense/$encounterId"
                          params={{
                            facilityId,
                            locationId: pharmacyDispenseService.locationId,
                            patientId: patientData.id,
                            encounterId: encounter.id,
                          }}
                          className="flex items-center gap-2"
                        >
                          <span>{t("dispense_medicine")}</span>
                          <ArrowRight />
                        </Link>
                      </Button>
                    )}
                  </div>
                )}
              />
            </div>

            <div className="space-y-4">
              {canListTokens && !isTab && (
                <PatientTokensList
                  patientId={patientData.id}
                  facility={facility}
                />
              )}
            </div>
          </div>
        </div>
      ) : (
        isError && (
          <div className="h-screen w-full flex items-center justify-center">
            <div className="flex flex-col items-center justify-center text-center">
              <h3 className="text-xl font-semibold mb-1">
                {t("verification_failed")}
              </h3>
              <p className="text-sm text-gray-500 mb-6">
                {t("please_enter_correct_birth_year")}
              </p>
              <Button
                variant={"primary_gradient"}
                className="gap-3 group"
                onClick={() => goBack(`/facility/${facilityId}/patients`)}
              >
                {t("go_back")}
              </Button>
            </div>
          </div>
        )
      )}
    </div>
  );
}
