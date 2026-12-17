import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";

interface ValueSetSummary {
  id: string;
  slug: string;
  name: string;
}

/** Lists a facility's value sets (every status) through the API. */
export async function listFacilityValueSets(
  facilityId: string,
): Promise<ValueSetSummary[]> {
  return listValueSets({ facility: facilityId });
}

async function listValueSets(
  filters: Record<string, string>,
): Promise<ValueSetSummary[]> {
  const results: ValueSetSummary[] = [];
  let count: number;
  do {
    const params = new URLSearchParams({
      ...filters,
      limit: "100",
      offset: String(results.length),
    });
    const res = await fetch(`${apiBaseUrl()}/api/v1/valueset/?${params}`, {
      headers: adminApiHeaders(),
    });
    if (!res.ok) throw new Error(`valueset list failed: ${res.status}`);
    const body = (await res.json()) as {
      count: number;
      results: ValueSetSummary[];
    };
    count = body.count;
    results.push(...body.results);
    if (!body.results.length) break;
  } while (results.length < count);
  return results;
}

/**
 * Removes this facility's value sets with `slug`. The backend enforces slug
 * uniqueness per facility, and specs that create an override run against a
 * DB that may already hold one — from a prior run, or from another spec —
 * so each clears leftovers first and cleans up after itself. Soft-deleted
 * rows no longer count towards the constraint.
 */
export async function deleteFacilityValueSetsBySlug(
  facilityId: string,
  slug: string,
): Promise<void> {
  const leftovers = (await listFacilityValueSets(facilityId)).filter(
    (valueset) => valueset.slug === slug,
  );
  for (const valueset of leftovers) {
    await fetch(`${apiBaseUrl()}/api/v1/valueset/${valueset.id}/`, {
      method: "DELETE",
      headers: adminApiHeaders(),
    });
  }
}

const UCUM_MILLIGRAM = {
  system: "http://unitsofmeasure.org",
  version: null,
  concept: [{ code: "mg", display: "milligram" }],
};

/**
 * Creates a facility override of an instance value set: an `inherited`
 * child that takes the parent's slug and adds one include rule (a UCUM
 * unit unless `include` says otherwise) on top of the parent's
 * composition. Returns the new set's id.
 */
export async function createFacilityOverride({
  facilityId,
  parentId,
  parentSlug,
  name,
  include = UCUM_MILLIGRAM,
}: {
  facilityId: string;
  parentId: string;
  parentSlug: string;
  name: string;
  include?: typeof UCUM_MILLIGRAM;
}): Promise<string> {
  const res = await fetch(`${apiBaseUrl()}/api/v1/valueset/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      auth_context: "facility",
      facility: facilityId,
      parent: parentId,
      inherited: true,
      disable_composition: false,
      name,
      slug: parentSlug,
      description: "Playwright facility override",
      status: "active",
      compose: { include: [include], exclude: [] },
    }),
  });
  if (!res.ok) {
    throw new Error(
      `valueset create failed: ${res.status} ${await res.text()}`,
    );
  }
  const body = (await res.json()) as { id: string };
  return body.id;
}

/**
 * Creates an instance value set (the admin is a superuser) and returns its
 * id. Specs that override a slug use their own instance set, so their
 * facility override never redirects other specs bound to a shared one.
 */
export async function createInstanceValueSet({
  slug,
  name,
  include = UCUM_MILLIGRAM,
}: {
  slug: string;
  name: string;
  include?: typeof UCUM_MILLIGRAM;
}): Promise<string> {
  const res = await fetch(`${apiBaseUrl()}/api/v1/valueset/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      auth_context: "instance",
      inherited: false,
      disable_composition: false,
      name,
      slug,
      description: "Playwright instance value set",
      status: "active",
      compose: { include: [include], exclude: [] },
    }),
  });
  if (!res.ok) {
    throw new Error(
      `valueset create failed: ${res.status} ${await res.text()}`,
    );
  }
  return ((await res.json()) as { id: string }).id;
}

export async function deleteValueSet(id: string): Promise<void> {
  await fetch(`${apiBaseUrl()}/api/v1/valueset/${id}/`, {
    method: "DELETE",
    headers: adminApiHeaders(),
  });
}

/**
 * What `slug` currently resolves to for the calling user inside `facility`
 * — i.e. what `get_closest_valueset` picks after the user's preference.
 * Asserting on this proves a preference reached the backend, which a
 * client-side re-render cannot.
 */
export async function resolveSlugForFacility(
  slug: string,
  facilityId: string,
): Promise<{ id: string; name: string }> {
  return (await expandFirstCode(slug, facilityId)).valueset;
}

/** The first `count` distinct displays `slug` expands to, for specs that
 *  need more than one code. */
export async function valueSetDisplays(
  slug: string,
  facilityId: string,
  count: number,
) {
  const { results } = await expandFirstCode(slug, facilityId, count * 3);
  const displays = [
    ...new Set(results.map((result) => result.display).filter(Boolean)),
  ].slice(0, count);
  if (displays.length < count) {
    throw new Error(`Fewer than ${count} codes available in ${slug}`);
  }
  return displays;
}

async function expandFirstCode(slug: string, facilityId: string, count = 1) {
  const res = await fetch(`${apiBaseUrl()}/api/v1/valueset/expand_slug/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({ slug, facility: facilityId, search: "", count }),
  });
  if (!res.ok) {
    throw new Error(`expand_slug failed: ${res.status}`);
  }
  return (await res.json()) as {
    valueset: { id: string; name: string };
    results: { display: string }[];
  };
}

type ValueSetStatus = "active" | "draft" | "retired" | "unknown";

/**
 * Creates a separate facility value set (its own slug, no parent) as the
 * admin and returns its id. It is shared with no department, so only
 * superusers and root-organization writers can see it until
 * {@link shareFacilityValueSet} shares it.
 */
export async function createFacilityValueSet({
  facilityId,
  slug,
  name,
  description = "Playwright facility value set",
  status = "active",
  include = UCUM_MILLIGRAM,
}: {
  facilityId: string;
  slug: string;
  name: string;
  description?: string;
  status?: ValueSetStatus;
  include?: typeof UCUM_MILLIGRAM;
}): Promise<string> {
  const res = await fetch(`${apiBaseUrl()}/api/v1/valueset/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      auth_context: "facility",
      facility: facilityId,
      inherited: false,
      disable_composition: false,
      name,
      slug,
      description,
      status,
      compose: { include: [include], exclude: [] },
    }),
  });
  if (!res.ok) {
    throw new Error(
      `valueset create failed: ${res.status} ${await res.text()}`,
    );
  }
  return ((await res.json()) as { id: string }).id;
}

/**
 * Shares a facility value set with exactly these facility organizations
 * (departments), as the Departments with access field does. An empty list
 * removes every department. For the root organization ("Administration")
 * use `facilityRootOrganizationId` from `tests/helper/roleUser.ts`.
 */
export async function shareFacilityValueSet(
  id: string,
  organizationIds: string[],
): Promise<void> {
  const res = await fetch(
    `${apiBaseUrl()}/api/v1/valueset/${id}/set_facility_organizations/`,
    {
      method: "POST",
      headers: adminApiHeaders(),
      body: JSON.stringify({ facility_organizations: organizationIds }),
    },
  );
  if (!res.ok) {
    throw new Error(
      `set_facility_organizations failed: ${res.status} ${await res.text()}`,
    );
  }
}

/** Names of the departments a facility value set is shared with. */
export async function facilityValueSetOrganizationNames(
  id: string,
): Promise<string[]> {
  const res = await fetch(
    `${apiBaseUrl()}/api/v1/valueset/${id}/get_facility_organizations/`,
    { headers: adminApiHeaders() },
  );
  if (!res.ok) {
    throw new Error(`get_facility_organizations failed: ${res.status}`);
  }
  const body = (await res.json()) as { results: { name: string }[] };
  return body.results.map((organization) => organization.name);
}

/** Changes a value set's status through the API, keeping everything else. */
export async function setValueSetStatus(
  id: string,
  status: ValueSetStatus,
): Promise<void> {
  const current = await fetch(`${apiBaseUrl()}/api/v1/valueset/${id}/`, {
    headers: adminApiHeaders(),
  });
  if (!current.ok) throw new Error(`valueset get failed: ${current.status}`);
  const valueset = (await current.json()) as Record<string, unknown>;
  const res = await fetch(`${apiBaseUrl()}/api/v1/valueset/${id}/`, {
    method: "PUT",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      id,
      slug: valueset.slug,
      name: valueset.name,
      description: valueset.description,
      compose: valueset.compose,
      disable_composition: valueset.disable_composition,
      status,
    }),
  });
  if (!res.ok) {
    throw new Error(
      `valueset update failed: ${res.status} ${await res.text()}`,
    );
  }
}

/** Resolves an instance value set by slug (the list has no slug filter). */
export async function getInstanceValueSetIdBySlug(
  slug: string,
): Promise<string> {
  const valuesets = await listValueSets({ auth_context: "instance" });
  const match = valuesets.find((valueset) => valueset.slug === slug);
  if (!match) {
    throw new Error(`instance value set ${slug} not found`);
  }
  return match.id;
}
