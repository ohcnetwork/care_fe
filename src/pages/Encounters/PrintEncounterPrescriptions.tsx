import { useQuery } from "@tanstack/react-query";

import PrintLoading from "@/CAREUI/misc/PrintLoading";

import query from "@/Utils/request/query";
import { PrintPrescriptions } from "@/components/Prescription/PrintPrescriptions";
import { VOIDED_PRESCRIPTION_STATUSES } from "@/types/emr/prescription/prescription";
import prescriptionApi from "@/types/emr/prescription/prescriptionApi";
import { useTranslation } from "react-i18next";

interface Props {
  facilityId: string;
  patientId: string;
  encounterId: string;
}

export const PrintEncounterPrescriptions = ({
  facilityId,
  patientId,
  encounterId,
}: Props) => {
  const { t } = useTranslation();

  const { data, isLoading } = useQuery({
    queryKey: ["prescriptions-list", patientId, encounterId, facilityId],
    queryFn: query.paginated(prescriptionApi.list, {
      pathParams: { patientId },
      queryParams: { encounter: encounterId, facility: facilityId },
    }),
  });

  if (isLoading) {
    return <PrintLoading />;
  }

  const prescriptionIds = (data?.results ?? [])
    .filter((p) => !VOIDED_PRESCRIPTION_STATUSES.includes(p.status))
    .map((p) => p.id);

  if (prescriptionIds.length === 0) {
    return <div>{t("no_prescriptions_found")}</div>;
  }

  return (
    <PrintPrescriptions
      prescriptionIds={prescriptionIds}
      patientId={patientId}
      facilityId={facilityId}
    />
  );
};
