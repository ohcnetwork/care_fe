import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

import BackButton from "@/components/Common/BackButton";
import { CardListSkeleton } from "@/components/Common/SkeletonLoading";
import {
  ADMISSION_ENCOUNTER_CLASSES,
  AdmissionForm,
} from "@/components/Encounter/AdmissionForm";

import { getPermissions } from "@/common/Permissions";
import { usePermissions } from "@/context/PermissionContext";
import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";
import patientApi from "@/types/emr/patient/patientApi";
import query from "@/Utils/request/query";
import { goBack } from "@/Utils/utils";

export default function PatientAdmission() {
  const { t } = useTranslation();
  const { phone_number, year_of_birth, partial_id } = useSearch({
    from: "/_app/facility/$facilityId/patients/admission",
  });
  const { facility, facilityId } = useCurrentFacility();
  const { hasPermission } = usePermissions();
  const {
    canCreateEncounter,
    canReadAccount,
    canCreateAccount,
    canUpdateAccount,
  } = getPermissions(hasPermission, facility?.permissions ?? []);

  // The same verification as the patient home page, which links here.
  const { data: patient, isPending: isVerifyingPatient } = useQuery({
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

  const patientHome = `/facility/${facilityId}/patients/home?${new URLSearchParams(
    {
      phone_number: phone_number ?? "",
      year_of_birth: year_of_birth ?? "",
      partial_id: partial_id ?? "",
    },
  )}`;

  if (!year_of_birth || !partial_id) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="size-4" />
        <AlertDescription>
          {t("missing_required_params_for_patient_verification")}
        </AlertDescription>
      </Alert>
    );
  }

  if (isVerifyingPatient || !facility) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-4 py-4">
        <CardListSkeleton count={4} />
      </div>
    );
  }

  if (!patient) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="size-4" />
        <AlertDescription>{t("verification_failed")}</AlertDescription>
      </Alert>
    );
  }

  const canAdmit =
    canCreateEncounter &&
    canReadAccount &&
    ADMISSION_ENCOUNTER_CLASSES.length > 0;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 py-4">
      <div className="space-y-3">
        <BackButton
          variant="link"
          size="sm"
          className="px-0 text-gray-700"
          fallback={patientHome}
        >
          <ArrowLeft />
          {t("back")}
        </BackButton>
        <div>
          <h1 className="text-2xl font-semibold text-gray-950">
            {t("admit_patient")}
          </h1>
          <p className="text-sm text-gray-600">
            <Trans
              i18nKey="admit_patient_description"
              values={{ patientName: patient.name }}
              components={{
                strong: <strong className="font-semibold text-gray-950" />,
              }}
            />
          </p>
        </div>
      </div>

      {canAdmit ? (
        <AdmissionForm
          patientId={patient.id}
          facilityId={facilityId}
          patientName={patient.name}
          canCreateAccount={canCreateAccount}
          canUpdateAccount={canUpdateAccount}
          onCancel={() => goBack(patientHome)}
        />
      ) : (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>{t("admission_not_permitted")}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
