import { useQuery } from "@tanstack/react-query";

import { UserQualification } from "@/types/user/user";
import userApi from "@/types/user/userApi";
import query from "@/Utils/request/query";

export function useUserDegrees({ enabled = true }: { enabled?: boolean } = {}) {
  const degrees = useQuery({
    queryKey: ["userDegrees"],
    queryFn: query(userApi.degrees),
    staleTime: 5 * 60 * 1000,
    enabled,
  });
  const getDegreeName = ({ code, system }: UserQualification["degree"]) =>
    degrees.data?.find(
      (degree) => degree.code === code && degree.system === system,
    )?.display || code;

  return { ...degrees, getDegreeName };
}
