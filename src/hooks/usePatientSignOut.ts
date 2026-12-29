import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { useAuthContext } from "@/hooks/useAuthUser";
import { clearSelectedPatientId } from "@/hooks/useSelectedPatientId";

export const usePatientSignOut = () => {
  const { endSessionKeepingDrafts } = useAuthContext();
  const queryClient = useQueryClient();

  const signOut = useCallback(async () => {
    clearSelectedPatientId();
    const patientQueries = [
      ["patients"],
      ["appointment"],
      ["patient_reports"],
      ["patient_prescriptions"],
      ["patient_report"],
      ["patient_prescription"],
      ["patient_visit_reports"],
      ["patient_visit_prescriptions"],
    ];
    await Promise.all(
      patientQueries.map((queryKey) => queryClient.cancelQueries({ queryKey })),
    );
    await endSessionKeepingDrafts();
    patientQueries.forEach((queryKey) =>
      queryClient.removeQueries({ queryKey }),
    );
  }, [endSessionKeepingDrafts, queryClient]);

  return signOut;
};
