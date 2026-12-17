import { faker } from "@faker-js/faker";
import { expect, type APIRequestContext } from "@playwright/test";

import type { LocationAssociationStatus } from "@/types/location/association";
import type {
  InventoryUsage,
  LocationForm,
  OperationalStatus,
  Status,
} from "@/types/location/location";

import { adminApiHeaders, apiBaseUrl } from "./questionnaireV2";

interface LocationFixture {
  id: string;
  name: string;
}

export interface CreateLocationOptions {
  /** Defaults to `Location <random>`. */
  name?: string;
  /** The location form, e.g. `bu` building, `wa` ward, `ro` room, `bd` bed. Defaults to `ro`. */
  form?: LocationForm;
  /** Defaults to `instance` for a bed and `kind` for every other form. */
  mode?: "instance" | "kind";
  parent?: string;
  /** Facility organization (department) ids to link at creation. */
  organizations?: string[];
  status?: Status;
  /** Defaults to `U` (unoccupied). */
  operationalStatus?: OperationalStatus;
  description?: string;
  inventoryUsage?: InventoryUsage;
}

/**
 * Creates a facility location through the API as the admin. Only users of a
 * linked department (and superusers) see a location, so pass
 * `organizations` when another role must see it.
 */
export async function createLocation(
  request: APIRequestContext,
  facilityId: string,
  {
    name = `Location ${faker.string.alphanumeric(8)}`,
    form = "ro",
    mode = form === "bd" ? "instance" : "kind",
    parent,
    organizations = [],
    status = "active",
    operationalStatus = "U",
    description = "E2E location",
    inventoryUsage,
  }: CreateLocationOptions = {},
): Promise<LocationFixture> {
  const response = await request.post(
    `${apiBaseUrl()}/api/v1/facility/${facilityId}/location/`,
    {
      headers: adminApiHeaders(),
      data: {
        name,
        form,
        mode,
        parent,
        status,
        operational_status: operationalStatus,
        description,
        organizations,
        ...(inventoryUsage ? { inventory_usage: inventoryUsage } : {}),
      },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as LocationFixture;
}

/**
 * A mixed parent with one direct bed and a ward containing only a bed. The
 * parent is linked to the admin's first department, so it shows in My
 * Locations.
 *
 * `rooms` adds that many rooms and `beds` that many more beds, all directly
 * under the parent (next to `rootBed`), in creation order: `Room 1`, `Room 2`,
 * … and `Bed 1`, `Bed 2`, … after the parent's name.
 */
export async function createLocationHierarchy(
  request: APIRequestContext,
  facilityId: string,
  { rooms = 0, beds = 0 }: { rooms?: number; beds?: number } = {},
) {
  const facilityUrl = `${apiBaseUrl()}/api/v1/facility/${facilityId}`;
  const headers = adminApiHeaders();
  const organizations = await request.get(
    `${facilityUrl}/organizations/mine/`,
    {
      headers,
    },
  );
  expect(organizations.ok()).toBe(true);
  const { results } = (await organizations.json()) as {
    results: { id: string }[];
  };
  expect(
    results.length,
    "The admin needs a department for My Locations",
  ).toBeGreaterThan(0);

  const create = (name: string, form: LocationForm, parent?: string) =>
    createLocation(request, facilityId, {
      name,
      form,
      parent,
      description: "Location navigation regression",
    });

  const name = `Location ${faker.string.alphanumeric(8)}`;
  const root = await create(name, "bu");
  const assignment = await request.post(
    `${facilityUrl}/location/${root.id}/organizations_add/`,
    { headers, data: { organization: results[0].id } },
  );
  expect(assignment.ok(), await assignment.text()).toBe(true);
  const ward = await create(`${name} Ward`, "wa", root.id);
  const rootBed = await create(`${name} Direct Bed`, "bd", root.id);
  const wardBed = await create(`${name} Ward Bed`, "bd", ward.id);
  const roomList: LocationFixture[] = [];
  for (let index = 1; index <= rooms; index++) {
    roomList.push(await create(`${name} Room ${index}`, "ro", root.id));
  }
  const bedList: LocationFixture[] = [];
  for (let index = 1; index <= beds; index++) {
    bedList.push(await create(`${name} Bed ${index}`, "bd", root.id));
  }
  return { root, ward, rootBed, wardBed, rooms: roomList, beds: bedList };
}

/**
 * Places an encounter on a location (usually a bed) through the API, as the
 * bed picker does. An `active` association makes it the encounter's current
 * location, so the bed shows the patient as occupying it.
 */
export async function assignLocationToEncounter(
  request: APIRequestContext,
  facilityId: string,
  locationId: string,
  encounterId: string,
  {
    status = "active",
    start = new Date(),
  }: { status?: LocationAssociationStatus; start?: Date } = {},
): Promise<{ id: string; status: LocationAssociationStatus }> {
  const response = await request.post(
    `${apiBaseUrl()}/api/v1/facility/${facilityId}/location/${locationId}/association/`,
    {
      headers: adminApiHeaders(),
      data: {
        encounter: encounterId,
        location: locationId,
        status,
        start_datetime: start.toISOString(),
      },
    },
  );
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as {
    id: string;
    status: LocationAssociationStatus;
  };
}
