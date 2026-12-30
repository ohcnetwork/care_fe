import {
  Organization,
  OrganizationParent,
} from "@/types/organization/organization";

// The patient API ends the parent chain with an empty object, so entries without an id are skipped.
export function defaultPatientLocation(
  organization: Organization | OrganizationParent | undefined,
): string | undefined {
  const chain: (Organization | OrganizationParent)[] = [];
  for (let org = organization; org?.id; org = org.parent) chain.push(org);
  return (
    chain.find((org) => org.level_cache === 2) ??
    chain.find((org) => org.level_cache === 1)
  )?.id;
}
