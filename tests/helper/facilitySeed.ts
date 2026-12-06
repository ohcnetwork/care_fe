import { faker } from "@faker-js/faker";
import {
  expect,
  type APIRequestContext,
  type APIResponse,
} from "@playwright/test";

import type {
  DeviceAvailabilityStatus,
  DeviceStatus,
} from "@/types/device/device";
import type { InternalType } from "@/types/healthcareService/healthcareService";

import { adminApiHeaders, apiBaseUrl } from "./questionnaireV2";

/**
 * API seeding for facility settings: facilities, departments, healthcare
 * services and devices, created by the admin superuser. Locations live in
 * `tests/helper/locations.ts` (re-exported here).
 */

export {
  assignLocationToEncounter,
  createLocation,
  createLocationHierarchy,
} from "./locations";

async function json<T>(response: APIResponse): Promise<T> {
  expect(
    response.ok(),
    `${response.url()}: ${response.status()} ${await response.text()}`,
  ).toBe(true);
  return (await response.json()) as T;
}

const facilityUrl = (facilityId: string) =>
  `${apiBaseUrl()}/api/v1/facility/${facilityId}`;

export interface SeededFacility {
  id: string;
  name: string;
  is_public: boolean;
}

/**
 * Creates a facility through the API. The admin who creates it becomes its
 * only member, as Facility Admin of its root department. Without a geo
 * organization it goes in the first government organization.
 */
export async function createFacility(
  request: APIRequestContext,
  {
    name = `E2E Facility ${faker.string.alphanumeric(8)}`,
    isPublic = false,
    geoOrganizationId,
    facilityType = "Private Hospital",
    features = [],
  }: {
    name?: string;
    isPublic?: boolean;
    geoOrganizationId?: string;
    /** A facility type label, as the facility form lists them. */
    facilityType?: string;
    /** Feature ids, e.g. 1 CT Scan Facility, 2 Maternity Care. */
    features?: number[];
  } = {},
): Promise<SeededFacility> {
  const headers = adminApiHeaders();
  let geoOrganization = geoOrganizationId;
  if (!geoOrganization) {
    const organizations = await json<{ results: { id: string }[] }>(
      await request.get(
        `${apiBaseUrl()}/api/v1/organization/?org_type=govt&limit=1`,
        { headers },
      ),
    );
    geoOrganization = organizations.results[0]?.id;
    expect(geoOrganization, "No government organization").toBeTruthy();
  }
  return json<SeededFacility>(
    await request.post(`${apiBaseUrl()}/api/v1/facility/`, {
      headers,
      data: {
        name,
        description: "E2E facility",
        facility_type: facilityType,
        address: "12 Example Road",
        pincode: 682001,
        phone_number: `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`,
        geo_organization: geoOrganization,
        features,
        is_public: isPublic,
      },
    }),
  );
}

/**
 * Returns the id of the government organization with exactly this name, e.g.
 * "Ernakulam" (the fixture district, the first level of the public facility
 * directory's location filter) or "Kerala".
 */
export async function governmentOrganizationIdByName(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const { results } = await json<{ results: { id: string; name: string }[] }>(
    await request.get(
      `${apiBaseUrl()}/api/v1/organization/?org_type=govt&name=${encodeURIComponent(name)}&limit=100`,
      { headers: adminApiHeaders() },
    ),
  );
  const match = results.find((organization) => organization.name === name);
  expect(match, `No government organization named ${name}`).toBeTruthy();
  return match!.id;
}

/**
 * Sets whether a facility is listed publicly (the patient portal, the public
 * facility directory) and returns the previous value, so a test can put it
 * back. The update keeps every other facility field as it is.
 */
export async function setFacilityPublic(
  request: APIRequestContext,
  facilityId: string,
  isPublic: boolean,
): Promise<boolean> {
  const headers = adminApiHeaders();
  const facility = await json<{
    name: string;
    description: string;
    facility_type: string;
    address: string;
    pincode: number;
    phone_number: string;
    latitude?: string | null;
    longitude?: string | null;
    middleware_address?: string | null;
    features: number[];
    is_public: boolean;
    geo_organization: { id: string };
    print_templates?: unknown[];
  }>(await request.get(`${facilityUrl(facilityId)}/`, { headers }));
  if (facility.is_public === isPublic) return isPublic;
  await json(
    await request.put(`${facilityUrl(facilityId)}/`, {
      headers,
      data: {
        name: facility.name,
        description: facility.description ?? "",
        facility_type: facility.facility_type,
        address: facility.address,
        pincode: facility.pincode,
        phone_number: facility.phone_number,
        latitude: facility.latitude ?? undefined,
        longitude: facility.longitude ?? undefined,
        middleware_address: facility.middleware_address ?? undefined,
        features: facility.features ?? [],
        geo_organization: facility.geo_organization.id,
        print_templates: facility.print_templates ?? [],
        is_public: isPublic,
      },
    }),
  );
  return facility.is_public;
}

export interface SeededDepartment {
  id: string;
  name: string;
}

/**
 * Creates a facility department (or, with `parent`, a sub-department; with
 * `orgType: "team"`, a team) through the API.
 */
export async function createDepartment(
  request: APIRequestContext,
  facilityId: string,
  {
    name = `Department ${faker.string.alphanumeric(8)}`,
    parent,
    orgType = "dept",
    description = "E2E department",
  }: {
    name?: string;
    parent?: string;
    orgType?: "dept" | "team";
    description?: string;
  } = {},
): Promise<SeededDepartment> {
  return json<SeededDepartment>(
    await request.post(`${facilityUrl(facilityId)}/organizations/`, {
      headers: adminApiHeaders(),
      data: {
        name,
        description,
        org_type: orgType,
        facility: facilityId,
        ...(parent ? { parent } : {}),
      },
    }),
  );
}

/** Links a department to a location, as Manage Organizations does. */
export async function linkLocationToDepartment(
  request: APIRequestContext,
  facilityId: string,
  locationId: string,
  departmentId: string,
) {
  await json(
    await request.post(
      `${facilityUrl(facilityId)}/location/${locationId}/organizations_add/`,
      {
        headers: adminApiHeaders(),
        data: { organization: departmentId },
      },
    ),
  );
}

export interface SeededHealthcareService {
  id: string;
  name: string;
}

/**
 * Creates a healthcare service through the API. Pass `internalType` for the
 * service pages (pharmacy, lab, store) or `scheduling` for a schedulable
 * service.
 */
export async function createHealthcareService(
  request: APIRequestContext,
  facilityId: string,
  {
    name = `Service ${faker.string.alphanumeric(8)}`,
    internalType,
    locations = [],
    managingOrganization = null,
    extraDetails = "",
  }: {
    name?: string;
    internalType?: `${InternalType}`;
    /** Location ids the service runs at. */
    locations?: string[];
    /** A department id. */
    managingOrganization?: string | null;
    extraDetails?: string;
  } = {},
): Promise<SeededHealthcareService> {
  const service = await json<{ id: string }>(
    await request.post(`${facilityUrl(facilityId)}/healthcare_service/`, {
      headers: adminApiHeaders(),
      data: {
        name,
        extra_details: extraDetails,
        styling_metadata: {},
        locations,
        managing_organization: managingOrganization,
        ...(internalType ? { internal_type: internalType } : {}),
      },
    }),
  );
  return { id: service.id, name };
}

export interface SeededDevice {
  id: string;
  registered_name: string;
  user_friendly_name?: string;
  identifier?: string;
}

/**
 * Creates a device through the API, optionally placed at a location and
 * managed by a department (both set with their own calls, as the device
 * pages do).
 */
export async function createDevice(
  request: APIRequestContext,
  facilityId: string,
  {
    registeredName = `Device ${faker.string.alphanumeric(8)}`,
    userFriendlyName,
    identifier,
    status = "active",
    availabilityStatus = "available",
    manufacturer,
    serialNumber,
    locationId,
    managingOrganizationId,
  }: {
    registeredName?: string;
    userFriendlyName?: string;
    identifier?: string;
    status?: DeviceStatus;
    availabilityStatus?: DeviceAvailabilityStatus;
    manufacturer?: string;
    serialNumber?: string;
    locationId?: string;
    /** A department id. */
    managingOrganizationId?: string;
  } = {},
): Promise<SeededDevice> {
  const headers = adminApiHeaders();
  const device = await json<SeededDevice>(
    await request.post(`${facilityUrl(facilityId)}/device/`, {
      headers,
      data: {
        registered_name: registeredName,
        user_friendly_name: userFriendlyName,
        identifier,
        status,
        availability_status: availabilityStatus,
        manufacturer,
        serial_number: serialNumber,
        contact: [],
      },
    }),
  );
  if (locationId) {
    await json(
      await request.post(
        `${facilityUrl(facilityId)}/device/${device.id}/associate_location/`,
        { headers, data: { location: locationId } },
      ),
    );
  }
  if (managingOrganizationId) {
    await json(
      await request.post(
        `${facilityUrl(facilityId)}/device/${device.id}/add_managing_organization/`,
        { headers, data: { managing_organization: managingOrganizationId } },
      ),
    );
  }
  return device;
}
