import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPhoneNumberIntl } from "react-phone-number-input";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import {
  PatientIdentifierFilter,
  type PatientIdentifierLookup,
} from "@/components/Patient/PatientIdentifierFilter";
import { isPhoneConfig } from "@/components/Patient/patient-identifier-filter/identifierFields";

import { getPermissions } from "@/common/Permissions";
import { GENDER_TYPES } from "@/common/constants";

import { PLUGIN_Component } from "@/PluginEngine";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import query from "@/Utils/request/query";
import { TableSkeleton } from "@/components/Common/SkeletonLoading";
import { usePermissions } from "@/context/PermissionContext";
import { useShortcutSubContext } from "@/context/ShortcutContext";
import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";
import { useFacilityVisitSearch } from "@/pages/Encounters/encounter-search/EncounterSearch";
import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";
import {
  getPartialId,
  PartialPatientModel,
  PatientRead,
} from "@/types/emr/patient/patient";
import patientApi from "@/types/emr/patient/patientApi";

export default function PatientIndex({ facilityId }: { facilityId: string }) {
  const { phone_number } = useSearch({
    from: "/_app/facility/$facilityId/patients/",
  });
  const { facility } = useCurrentFacility();
  const { hasPermission } = usePermissions();
  const { canCreatePatient } = getPermissions(
    hasPermission,
    facility?.permissions ?? [],
  );
  const phoneConfig =
    facility?.patient_instance_identifier_configs?.find(isPhoneConfig) ??
    facility?.patient_facility_identifier_configs?.find(isPhoneConfig);
  const initialLookup =
    phone_number && phoneConfig
      ? { config: phoneConfig, value: phone_number, display: phone_number }
      : null;

  return (
    <PatientSearchPage
      key={`${facilityId}:${initialLookup?.config.id ?? ""}:${phone_number ?? ""}`}
      facilityId={facilityId}
      initialLookup={initialLookup}
      canCreatePatient={canCreatePatient}
    />
  );
}

function PatientSearchPage({
  facilityId,
  initialLookup,
  canCreatePatient,
}: {
  facilityId: string;
  initialLookup: PatientIdentifierLookup | null;
  canCreatePatient: boolean;
}) {
  useShortcutSubContext("patient:search:-global", { ignoreInputFields: true });
  const [yearOfBirth, setYearOfBirth] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<
    PartialPatientModel | PatientRead | null
  >(null);
  const [actionOnVerify, setActionOnVerify] = useState<
    "schedule" | "create_encounter" | undefined
  >(undefined);
  const [verificationOpen, setVerificationOpen] = useState(false);
  const { t } = useTranslation();
  const visitSearch = useFacilityVisitSearch(facilityId);

  const [lookup, setLookup] = useState(initialLookup);
  const phoneNumber =
    lookup && isPhoneConfig(lookup.config) ? lookup.value : undefined;

  const {
    data: patientList,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["patient-search", facilityId, lookup?.config.id, lookup?.value],
    queryFn: query.debounced(patientApi.search, {
      body: {
        config: lookup?.config.id,
        value: lookup?.value,
        page_size: 20,
      },
    }),
    enabled: !!lookup,
  });
  const noMatches =
    !!lookup && !isFetching && !isError && patientList?.results.length === 0;

  const navigateToVerify = (
    patient: PartialPatientModel | PatientRead,
    yearOfBirth?: string,
    action?: "schedule" | "create_encounter",
  ) => {
    navigate({
      to: "/facility/$facilityId/patients/home",
      params: { facilityId },
      search: {
        config: lookup?.config.id,
        value: lookup?.value,
        phone_number: patient.phone_number,
        year_of_birth:
          yearOfBirth ||
          (patient as PatientRead).year_of_birth?.toString() ||
          "",
        partial_id: getPartialId(patient),
        ...(action ? { action } : {}),
      },
    });
  };

  const handlePatientSelect = (index: number) => {
    const patient = patientList?.results[index];
    if (!patient) {
      return;
    }
    if (patientList?.partial) {
      setSelectedPatient(patient);
      setVerificationOpen(true);
      setYearOfBirth("");
      setActionOnVerify(undefined);
    } else {
      navigateToVerify(patient);
    }
  };

  const handleScheduleAppointment = (index: number) => {
    const patient = patientList?.results[index];
    if (!patient) {
      return;
    }
    if (patientList?.partial) {
      setSelectedPatient(patient);
      setVerificationOpen(true);
      setYearOfBirth("");
      setActionOnVerify("schedule");
    } else {
      navigateToVerify(patient, undefined, "schedule");
    }
  };

  const handleCreateEncounter = (index: number) => {
    const patient = patientList?.results[index];
    if (!patient) {
      return;
    }
    if (patientList?.partial) {
      setSelectedPatient(patient);
      setVerificationOpen(true);
      setYearOfBirth("");
      setActionOnVerify("create_encounter");
    } else {
      navigateToVerify(patient, undefined, "create_encounter");
    }
  };

  const handleVerify = () => {
    if (!selectedPatient || yearOfBirth.length !== 4) {
      toast.error(t("valid_year_of_birth"));
      return;
    }
    navigateToVerify(selectedPatient, yearOfBirth, actionOnVerify);
  };

  return (
    <div>
      <div className="container max-w-5xl mx-auto py-6">
        {canCreatePatient && (
          <div className="flex max-md:flex-col justify-center md:justify-end gap-4">
            <PLUGIN_Component
              __name="PatientSearchActions"
              facilityId={facilityId}
              className={cn(
                buttonVariants({ variant: "primary_gradient" }),
                "w-full",
              )}
            />
          </div>
        )}
        <div className="space-y-6 mt-6">
          <div className="text-center space-y-2">
            <h1 className="text-3xl font-bold tracking-tight">
              {t("search_patients")}
            </h1>
            <p className="text-gray-500">
              {canCreatePatient
                ? t("search_patient_page_text")
                : t("search_only_patient_page_text")}
            </p>
          </div>

          <div>
            <div className="space-y-6">
              <div className="space-y-1">
                <PatientIdentifierFilter
                  autoFocus
                  lookupControl={{
                    value: lookup,
                    onChange: setLookup,
                    renderRegistrationLink: (typedPhone) =>
                      canCreatePatient &&
                      !noMatches && (
                        <AddPatientLink
                          facilityId={facilityId}
                          phoneNumber={typedPhone}
                        />
                      ),
                  }}
                  textSearch={visitSearch}
                  onSelect={(patientId) => {
                    if (patientId) {
                      navigate({
                        to: "/facility/$facilityId/patient/$patientId/{-$tab}",
                        params: { facilityId, patientId },
                      });
                    }
                  }}
                />
              </div>

              <div className="min-h-[200px]" id="patient-search-results">
                {lookup &&
                  (isError && !isFetching ? (
                    <div className="flex items-center justify-center gap-2 py-10">
                      <p role="status">{t("patient_search_lookup_failed")}</p>
                      <Button variant="outline" onClick={() => refetch()}>
                        {t("retry")}
                      </Button>
                    </div>
                  ) : isFetching || !patientList ? (
                    <TableSkeleton count={5} />
                  ) : noMatches ? (
                    <div className="flex flex-col items-center justify-center py-10 text-center">
                      <h3 className="text-lg font-semibold">
                        {t("no_patient_record_found")}
                      </h3>
                      <p className="text-sm text-gray-500 mb-6">
                        {t("no_patient_record_text", {
                          text: lookup.config.config.display,
                        })}
                      </p>
                      {canCreatePatient && (
                        <AddPatientLink
                          facilityId={facilityId}
                          primary
                          phoneNumber={phoneNumber}
                        />
                      )}
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-[300px]">
                            {t("patient_name")}
                          </TableHead>
                          <TableHead>{t("phone_number")}</TableHead>
                          <TableHead>{t("gender")}</TableHead>
                          <TableHead className="w-[220px]">
                            {t("actions")}
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {patientList.results.map((patient, index) => (
                          <TableRow
                            key={patient.id}
                            className="cursor-pointer"
                            onClick={() => handlePatientSelect(index)}
                          >
                            <TableCell className="font-medium">
                              <button
                                type="button"
                                className="text-start hover:underline"
                              >
                                {patient.name}
                              </button>
                              {!patientList?.partial && (
                                <p className="text-xs text-gray-500 text-wrap line-clamp-2">
                                  {"address" in patient && patient.address}
                                </p>
                              )}
                            </TableCell>
                            <TableCell>
                              {formatPhoneNumberIntl(patient.phone_number)}
                            </TableCell>
                            <TableCell>
                              {
                                GENDER_TYPES.find(
                                  (g) => g.id === patient.gender,
                                )?.text
                              }
                            </TableCell>
                            <TableCell>
                              <ButtonGroup
                                aria-label={t("schedule_appointment")}
                                className="w-full rounded-md shadow-md"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Button
                                  variant="outline"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleScheduleAppointment(index);
                                  }}
                                  className="flex-1 shadow-none"
                                >
                                  {t("schedule_appointment")}
                                </Button>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      variant="outline"
                                      size="icon"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                      }}
                                      aria-label={t("more_actions")}
                                      className="shadow-none"
                                    >
                                      <ChevronDown className="size-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem
                                      onSelect={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        handleScheduleAppointment(index);
                                      }}
                                    >
                                      {t("schedule_appointment")}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onSelect={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        handleCreateEncounter(index);
                                      }}
                                    >
                                      {t("create_encounter")}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onSelect={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        handlePatientSelect(index);
                                      }}
                                    >
                                      {t("patient_home")}
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </ButtonGroup>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <Dialog open={verificationOpen} onOpenChange={setVerificationOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("verify_patient_identity")}</DialogTitle>
            <DialogDescription>
              {t("patient_birth_year_for_identity")}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Input
              type="text"
              inputMode="numeric"
              placeholder={`${t("year_of_birth")} (YYYY)`}
              value={yearOfBirth}
              onChange={(e) => {
                const value = e.target.value;
                if (/^\d{0,4}$/.test(value)) {
                  setYearOfBirth(value);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleVerify();
                }
              }}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setVerificationOpen(false)}
            >
              {t("cancel")}
            </Button>
            <Button onClick={handleVerify}>{t("verify")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AddPatientLink({
  facilityId,
  primary,
  phoneNumber,
}: {
  facilityId: string;
  primary?: boolean;
  phoneNumber?: string;
}) {
  const { t } = useTranslation();

  return (
    <Link
      to="/facility/$facilityId/patient/create"
      params={{ facilityId }}
      search={phoneNumber ? { phone_number: phoneNumber } : {}}
      className={cn(
        primary
          ? buttonVariants({ variant: "primary" })
          : "inline-flex min-h-9 items-center rounded-sm px-1 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
        "gap-2",
      )}
      data-shortcut-id="submit-action"
    >
      <span className={primary ? undefined : "underline underline-offset-4"}>
        {t("add_new_patient")}
      </span>
      <ShortcutBadge actionId="submit-action" />
    </Link>
  );
}
