import { useQuery } from "@tanstack/react-query";
import { createContext } from "react";

import { useAuthContext } from "@/hooks/useAuthUser";
import { useSelectedPatientId } from "@/hooks/useSelectedPatientId";

import query from "@/Utils/request/query";
import { navigate } from "@/lib/router/navigate";
import { PublicPatientRead } from "@/types/emr/patient/patient";
import publicPatientApi from "@/types/emr/patient/publicPatientApi";
import { TokenData } from "@/types/otp/otp";

export type PatientUserContextType = {
  patients?: PublicPatientRead[];
  selectedPatient: PublicPatientRead | null;
  setSelectedPatient: (patient: PublicPatientRead) => void;
  tokenData: TokenData;
};

export const PatientUserContext = createContext<PatientUserContextType | null>(
  null,
);

interface Props {
  children: React.ReactNode;
}

export default function PatientUserProvider({ children }: Props) {
  const { patientToken: tokenData } = useAuthContext();

  const { data: userData } = useQuery({
    queryKey: ["patients", tokenData],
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
        setSelectedPatient: (patient) => setSelectedId(patient.id),
        tokenData: tokenData,
      }}
    >
      {children}
    </PatientUserContext.Provider>
  );
}
