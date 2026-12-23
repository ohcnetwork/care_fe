import { useQuery } from "@tanstack/react-query";

import { useSelectedPatientId } from "@/hooks/useSelectedPatientId";

import {
  isPatientTokenActive,
  silentUnlessSignedOut,
} from "@/Utils/patientToken";
import query from "@/Utils/request/query";
import publicPatientApi from "@/types/emr/patient/publicPatientApi";
import { TokenData } from "@/types/otp/otp";

export const patientListQueryKey = (tokenData: TokenData | null | undefined) =>
  ["patients", tokenData] as const;

/** The people on the signed-in phone number, and the one picked in the switcher. */
export function usePatientList(tokenData: TokenData | null | undefined) {
  const { data, isError, refetch } = useQuery({
    queryKey: patientListQueryKey(tokenData),
    queryFn: query(publicPatientApi.list, {
      headers: { Authorization: `Bearer ${tokenData?.token}` },
      silent: silentUnlessSignedOut,
    }),
    enabled: isPatientTokenActive(tokenData),
  });
  const [selectedId, setSelectedId] = useSelectedPatientId();
  const patients = data?.results;
  const selectedPatient =
    patients?.find((patient) => patient.id === selectedId) ??
    patients?.[0] ??
    null;

  return {
    patients,
    selectedPatient,
    setSelectedId,
    isError: isError && !data,
    refetch,
  };
}
