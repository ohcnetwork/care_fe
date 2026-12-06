import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import { apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Setup for the resource request specs: requests created and changed
 * through the API as the admin, and locators for the request pages.
 */

export type ResourceStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "cancelled"
  | "transportation_to_be_arranged"
  | "transfer_in_progress"
  | "completed";

export type ResourceCategory =
  "patient_care" | "comfort_devices" | "medicines" | "financial" | "other";

export interface ResourceRequestRead {
  id: string;
  title: string;
  reason: string;
  status: ResourceStatus;
  category: ResourceCategory;
  emergency: boolean;
  priority: number;
  referring_facility_contact_name: string;
  referring_facility_contact_number: string;
  origin_facility: { id: string; name: string };
  assigned_facility: { id: string; name: string } | null;
  approving_facility: { id: string } | null;
  related_patient: { id: string } | null;
  assigned_to: { id: string } | null;
}

export interface CreateResourceRequestOptions {
  /** Defaults to the fixture facility. */
  originFacilityId?: string;
  assignedFacilityId?: string;
  /** A user of the assigned facility. */
  assignedTo?: string;
  relatedPatient?: string;
  title?: string;
  reason?: string;
  status?: ResourceStatus;
  category?: ResourceCategory;
  emergency?: boolean;
  contactName?: string;
  contactNumber?: string;
}

/** A valid Indian mobile number in E.164, as the phone input saves it. */
export const randomPhoneNumber = () =>
  `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`;

/** Creates a resource request through the API, as the admin. */
export function createResourceRequest(
  options: CreateResourceRequestOptions = {},
): Promise<ResourceRequestRead> {
  return apiRequest<ResourceRequestRead>("/api/v1/resource/", {
    body: {
      origin_facility: options.originFacilityId ?? getFacilityId(),
      assigned_facility: options.assignedFacilityId ?? null,
      assigned_to: options.assignedTo ?? null,
      approving_facility: null,
      related_patient: options.relatedPatient ?? null,
      title: options.title ?? `E2E Request ${faker.string.alphanumeric(8)}`,
      reason: options.reason ?? faker.lorem.sentence(),
      status: options.status ?? "pending",
      category: options.category ?? "medicines",
      emergency: options.emergency ?? false,
      priority: 1,
      referring_facility_contact_name:
        options.contactName ?? faker.person.fullName(),
      referring_facility_contact_number:
        options.contactNumber ?? randomPhoneNumber(),
    },
  });
}

/**
 * Sets the status of a request through the API, keeping its other fields,
 * as Update Status does. The admin becomes its last modifier.
 */
export async function setResourceStatus(
  id: string,
  status: ResourceStatus,
): Promise<ResourceRequestRead> {
  const current = await apiRequest<ResourceRequestRead>(
    `/api/v1/resource/${id}/`,
  );
  return apiRequest<ResourceRequestRead>(`/api/v1/resource/${id}/`, {
    method: "PUT",
    body: {
      origin_facility: current.origin_facility.id,
      assigned_facility: current.assigned_facility?.id ?? null,
      assigned_to: current.assigned_to?.id ?? null,
      approving_facility: current.approving_facility?.id ?? null,
      title: current.title,
      reason: current.reason,
      status,
      category: current.category,
      emergency: current.emergency,
      priority: current.priority,
      referring_facility_contact_name: current.referring_facility_contact_name,
      referring_facility_contact_number:
        current.referring_facility_contact_number,
    },
  });
}

/** The current user (the admin of `user.json`) and the name the app shows. */
export async function currentUserName(): Promise<string> {
  const user = await apiRequest<{
    first_name: string;
    last_name: string;
    username: string;
  }>("/api/v1/users/getcurrentuser/");
  return (
    [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username
  );
}

/** Paths of the resource pages of a facility. */
export const resourcePaths = (facilityId = getFacilityId()) => ({
  list: (params: Record<string, string> = {}) => {
    const search = new URLSearchParams(params).toString();
    return `/facility/${facilityId}/resource${search ? `?${search}` : ""}`;
  },
  new: `/facility/${facilityId}/resource/new`,
  details: (id: string) => `/facility/${facilityId}/resource/${id}`,
  update: (id: string) => `/facility/${facilityId}/resource/${id}/update`,
  print: (id: string) => `/facility/${facilityId}/resource/${id}/print`,
});

/** A form field (label, control and message) of the request form, by label. */
export const formField = (page: Page, label: string | RegExp): Locator =>
  page.locator('[data-slot="form-item"]').filter({
    has: page.locator('[data-slot="form-label"]', { hasText: label }),
  });

/** The validation message of a request form field. */
export const fieldMessage = (page: Page, label: string | RegExp) =>
  formField(page, label).locator('[data-slot="form-message"]');

/** The Facility for Care Support picker of the request form. */
export const facilityPicker = (page: Page) =>
  formField(page, /^Facility for Care Support/).getByRole("combobox");

/** Picks the Facility for Care Support by searching its name. */
export async function pickCareFacility(page: Page, name: string) {
  await facilityPicker(page).click();
  await page
    .getByRole("combobox", { name: "Search option...", exact: true })
    .fill(name);
  await page.getByRole("option", { name, exact: true }).click();
  await expect(facilityPicker(page)).toHaveText(name);
}

/** Picks an option of a select (Status, Category) of the request form. */
export async function pickFormOption(
  page: Page,
  label: string | RegExp,
  option: string,
) {
  await formField(page, label).getByRole("combobox").click();
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(formField(page, label).getByRole("combobox")).toHaveText(option);
}

/** A request's card in the resource list, by title. */
export const resourceCard = (page: Page, title: string) =>
  page.locator('[data-slot="card"]').filter({
    has: page.locator('[data-slot="card-title"]', { hasText: title }),
  });

/** A card of the Request Details page, by its title ("Current facility", …). */
export const detailCard = (page: Page, title: string) =>
  page.locator('[data-slot="card"]').filter({
    has: page.locator('[data-slot="card-title"]', { hasText: title }),
  });

/** A labelled value on the Request Details page ("Status", "Category", …). */
export const detailValue = (scope: Page | Locator, label: string) =>
  scope
    .locator("div")
    .filter({ has: scope.getByText(label, { exact: true }) })
    .last();
