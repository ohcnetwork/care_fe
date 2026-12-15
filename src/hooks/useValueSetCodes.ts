import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { Code } from "@/types/base/code/code";
import { ExpandSlugResponse } from "@/types/valueSet/valueSet";
import valueSetApi from "@/types/valueSet/valueSetApi";
import query from "@/Utils/request/query";

/** The most codes the expand API returns at once (its limit is below 100). */
const MAX_CODES = 99;

/**
 * Loads all codes of a short valueset, such as a list of units, for a picker
 * that shows every option. The slug resolves per facility (override or user
 * preference) like the search pickers do.
 *
 * The terminology server sorts an expansion by code, so the codes are put back
 * in the order the valueset lists its concepts: the first code is the
 * valueset's default. Codes it includes by a filter or a whole system follow.
 */
export function useValueSetCodes(slug: string) {
  const { facilityId } = useCurrentFacilitySilently();
  const { data, isLoading } = useQuery({
    queryKey: ["valueset", slug, facilityId, "codes"],
    queryFn: query(valueSetApi.expandSlug, {
      body: { slug, facility: facilityId, search: "", count: MAX_CODES },
    }),
    staleTime: 5 * 60 * 1000,
  });
  const codes = useMemo(() => (data ? orderedCodes(data) : []), [data]);
  return { codes, isLoading };
}

function orderedCodes({ valueset, results }: ExpandSlugResponse): Code[] {
  const rank = new Map<string, number>();
  // Ordering is best effort: an expansion without a compose keeps its order.
  for (const { system, concept } of valueset?.compose?.include ?? []) {
    for (const { code } of concept ?? []) {
      const key = `${system}|${code}`;
      if (!rank.has(key)) rank.set(key, rank.size);
    }
  }
  const rankOf = ({ system, code }: Code) =>
    rank.get(`${system}|${code}`) ?? rank.size;
  return results
    .map(({ system, code, display }) => ({ system, code, display }))
    .sort((a, b) => rankOf(a) - rankOf(b));
}
