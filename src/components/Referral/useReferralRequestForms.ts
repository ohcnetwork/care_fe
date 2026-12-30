import { useQuery } from "@tanstack/react-query";

import { referralAvailabilityApi } from "@/types/emr/referral/referralApi";
import query from "@/Utils/request/query";

export function useReferralRequestForms(availabilityId?: string) {
  return useQuery({
    queryKey: [
      "referral-availabilities",
      availabilityId,
      "questionnaires",
      "request",
    ],
    queryFn: query(referralAvailabilityApi.questionnaires, {
      pathParams: { availabilityId: availabilityId ?? "" },
      queryParams: { questionnaire_type: "request" },
    }),
    enabled: !!availabilityId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}
