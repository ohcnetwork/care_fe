import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { Code, codeKey, isSameCode } from "@/types/base/code/code";
import { ExpandSlugResponse } from "@/types/valueSet/valueSet";
import valueSetApi from "@/types/valueSet/valueSetApi";
import query from "@/Utils/request/query";

/** The most codes the expand API returns at once (its limit is below 100). */
const MAX_CODES = 99;

/** How many matches a search of a long valueset shows. */
const SEARCH_COUNT = 20;

/**
 * Loads all codes of a short valueset, such as a list of units, for a picker
 * that shows every option. The slug resolves per facility (override or user
 * preference) like the search pickers do, so the valueset can be of any
 * terminology: nothing here assumes UCUM.
 *
 * The terminology server sorts an expansion by code, so the codes are put back
 * in the order the valueset lists its concepts: the first code is the
 * valueset's default. Codes it includes by a filter or a whole system follow,
 * by name.
 *
 * `isComplete` is false when the valueset has more codes than one expansion
 * returns, such as one that includes a whole hierarchy: a picker then has to
 * search it instead of listing it.
 *
 * `defaultCode` is the code a field starts with: the valueset's code for
 * `preferred` (see `findEquivalentCode`), else its first code. A valueset too
 * long to list has no meaningful first code, so then it has no default.
 */
export function useValueSetCodes(slug: string, preferred?: Code | null) {
  const { facilityId } = useCurrentFacilitySilently();
  const { data, isLoading } = useQuery({
    queryKey: ["valueset", slug, facilityId, "codes"],
    queryFn: query(valueSetApi.expandSlug, {
      body: { slug, facility: facilityId, search: "", count: MAX_CODES },
    }),
    staleTime: 5 * 60 * 1000,
  });
  const codes = useMemo(() => (data ? orderedCodes(data) : []), [data]);
  const isComplete = !data || !isTruncated(data);
  const defaultCode =
    findEquivalentCode(codes, preferred) ?? (isComplete ? codes[0] : undefined);
  return { codes, isLoading, isComplete, defaultCode };
}

/** Searches a valueset that is too long to list, while `enabled`. */
export function useValueSetCodeSearch(
  slug: string,
  search: string,
  enabled: boolean,
) {
  const { facilityId } = useCurrentFacilitySilently();
  const { data, isFetching } = useQuery({
    queryKey: ["valueset", slug, facilityId, "codes", search],
    queryFn: query.debounced(valueSetApi.expandSlug, {
      body: { slug, facility: facilityId, search, count: SEARCH_COUNT },
    }),
    enabled: enabled && search !== "",
  });
  const codes = useMemo(() => (data ? orderedCodes(data) : []), [data]);
  return { codes, isSearching: isFetching };
}

/**
 * The code of `codes` that stands for `preferred`: the same coding, or else a
 * code of another terminology that has its name. A form's preferred unit is
 * a UCUM unit, and this finds it in a valueset of SNOMED CT units too: UCUM's
 * "mL" is SNOMED CT's "mL", and UCUM's "h" is "hour" in both.
 */
function findEquivalentCode(
  codes: Code[],
  preferred?: Code | null,
): Code | undefined {
  if (!preferred) return undefined;
  const names = [preferred.code, preferred.display]
    .filter(Boolean)
    .map((name) => name.toLowerCase());
  return (
    codes.find((code) => isSameCode(code, preferred)) ??
    codes.find(({ display }) => names.includes(display?.toLowerCase()))
  );
}

function orderedCodes({ valueset, results }: ExpandSlugResponse): Code[] {
  const rank = new Map<string, number>();
  // Ordering is best effort: an expansion without a compose keeps its order.
  for (const { system, concept } of valueset?.compose?.include ?? []) {
    for (const { code } of concept ?? []) {
      const key = codeKey({ system, code });
      if (!rank.has(key)) rank.set(key, rank.size);
    }
  }
  const rankOf = (code: Code) => rank.get(codeKey(code)) ?? rank.size;
  return results
    .map(({ system, code, display }) => ({ system, code, display }))
    .sort(
      (a, b) =>
        rankOf(a) - rankOf(b) ||
        (a.display ?? "").localeCompare(b.display ?? ""),
    );
}

/** The expand API returns up to `count` codes from each code system. */
function isTruncated({ results }: ExpandSlugResponse): boolean {
  const perSystem = new Map<string, number>();
  for (const { system } of results) {
    perSystem.set(system, (perSystem.get(system) ?? 0) + 1);
  }
  return [...perSystem.values()].some((count) => count >= MAX_CODES);
}
