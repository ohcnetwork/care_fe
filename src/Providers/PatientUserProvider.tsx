import { useQueryClient } from "@tanstack/react-query";
import { createContext } from "react";

import { useAuthContext } from "@/hooks/useAuthUser";
import { patientListQueryKey, usePatientList } from "@/hooks/usePatientList";

import { navigate } from "@/lib/router/navigate";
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
            patientListQueryKey(tokenData),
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
        isPatientsError: isError,
        refetchPatients: () => void refetch(),
      }}
    >
      {children}
    </PatientUserContext.Provider>
  );
}
