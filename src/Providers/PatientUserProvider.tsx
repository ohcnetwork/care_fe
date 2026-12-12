import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext } from "react";

import { useAuthContext } from "@/hooks/useAuthUser";
import { useSelectedPatientId } from "@/hooks/useSelectedPatientId";

import { navigate } from "@/lib/router/navigate";
import { PublicPatientRead } from "@/types/emr/patient/patient";
import publicPatientApi from "@/types/emr/patient/publicPatientApi";
import { TokenData } from "@/types/otp/otp";
import query from "@/Utils/request/query";
import { PaginatedResponse } from "@/Utils/request/types";

export type PatientUserContextType = {
  patients?: PublicPatientRead[];
  selectedPatient: PublicPatientRead | null;
  setSelectedPatient: (patient: PublicPatientRead) => void;
  tokenData: TokenData;
  isPatientsError: boolean;
  refetchPatients: () => void;
};

export const PatientUserContext = createContext<PatientUserContextType | null>(
  null,
);

interface Props {
  children: React.ReactNode;
}

export default function PatientUserProvider({ children }: Props) {
  const { patientToken: tokenData } = useAuthContext();

  const queryClient = useQueryClient();
  const patientsQueryKey = ["patients", tokenData];
  const {
    data: userData,
    isError: isPatientsError,
    refetch: refetchPatients,
  } = useQuery({
    queryKey: patientsQueryKey,
    queryFn: query(publicPatientApi.list, {
      headers: {
        Authorization: `Bearer ${tokenData?.token}`,
      },
    }),
    enabled: !!tokenData?.token,
  });

  const patients = userData?.results;
  const [selectedId, setSelectedId] = useSelectedPatientId();
  const selectedPatient =
    patients?.find((patient) => patient.id === selectedId) ??
    patients?.[0] ??
    null;

  if (!tokenData) {
    navigate({ to: "/" });
    return null;
  }

  return (
    <PatientUserContext.Provider
      value={{
        patients,
        selectedPatient,
        setSelectedPatient: (patient) => {
          queryClient.setQueryData<PaginatedResponse<PublicPatientRead>>(
            patientsQueryKey,
            (previous) =>
              previous && !previous.results.some(({ id }) => id === patient.id)
                ? {
                    ...previous,
                    count: previous.count + 1,
                    results: [...previous.results, patient],
                  }
                : previous,
          );
          setSelectedId(patient.id);
        },
        tokenData: tokenData,
        isPatientsError: isPatientsError && !userData,
        refetchPatients: () => void refetchPatients(),
      }}
    >
      {children}
    </PatientUserContext.Provider>
  );
}
