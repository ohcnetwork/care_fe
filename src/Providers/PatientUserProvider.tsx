import { useQueryClient } from "@tanstack/react-query";
import { Navigate } from "@tanstack/react-router";
import { createContext, useMemo } from "react";

import { useAuthContext } from "@/hooks/useAuthUser";
import { patientListQueryKey, usePatientList } from "@/hooks/usePatientList";

import { PublicPatientRead } from "@/types/emr/patient/patient";
import { TokenData } from "@/types/otp/otp";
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
  const { patients, selectedPatient, setSelectedId, isError, refetch } =
    usePatientList(tokenData);

  const value = useMemo<PatientUserContextType | null>(
    () =>
      tokenData
        ? {
            patients,
            selectedPatient,
            setSelectedPatient: (patient) => {
              queryClient.setQueryData<PaginatedResponse<PublicPatientRead>>(
                patientListQueryKey(tokenData),
                (previous) =>
                  previous &&
                  !previous.results.some(({ id }) => id === patient.id)
                    ? {
                        ...previous,
                        count: previous.count + 1,
                        results: [...previous.results, patient],
                      }
                    : previous,
              );
              setSelectedId(patient.id);
            },
            tokenData,
            isPatientsError: isError,
            refetchPatients: () => void refetch(),
          }
        : null,
    [
      tokenData,
      patients,
      selectedPatient,
      queryClient,
      setSelectedId,
      isError,
      refetch,
    ],
  );

  if (!value) {
    return <Navigate to="/" />;
  }

  return (
    <PatientUserContext.Provider value={value}>
      {children}
    </PatientUserContext.Provider>
  );
}
