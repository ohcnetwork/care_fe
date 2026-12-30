/**
 * API seeding for the patient specs: patients with every detail filled in,
 * patient tag configs, deployment-wide identifier configs and the users
 * assigned to a patient. All calls act as the admin.
 */
import { faker } from "@faker-js/faker";
import { retryOnCreateLock } from "tests/helper/createLock";
import { ApiError, apiRequest, roleIdByName } from "tests/helper/roleUser";

interface Paginated<T> {
  count: number;
  results: T[];
}

let leafGovtOrganization: Promise<string> | undefined;

/**
 * The id of a government organization without children ("Ernakulam" in the
 * fixtures), so a patient in it passes the registration form's area check.
 */
export function leafGovtOrganizationId(): Promise<string> {
  leafGovtOrganization ??= apiRequest<
    Paginated<{ id: string; has_children: boolean }>
  >("/api/v1/organization/?org_type=govt&limit=100").then(({ results }) => {
    const leaf = results.find((organization) => !organization.has_children);
    if (!leaf) throw new Error("No government organization without children");
    return leaf.id;
  });
  return leafGovtOrganization;
}

/** A random Indian mobile number in E.164 (+91…). */
export function randomPhoneNumber(): string {
  return `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`;
}

/** The patient fields the specs read back. */
export interface SeededPatient {
  id: string;
  name: string;
  phone_number: string;
  emergency_phone_number: string | null;
  gender: string;
  date_of_birth: string | null;
  year_of_birth: number | null;
  address: string;
  permanent_address: string;
  pincode: number | null;
  blood_group: string | null;
  deceased_datetime: string | null;
  instance_identifiers: { config: { id: string }; value: string }[];
}

export interface SeedPatientOptions {
  name?: string;
  phoneNumber?: string;
  /** Defaults to 1990-01-15. */
  dateOfBirth?: string;
  /** ISO date-time; marks the patient deceased. */
  deceasedDatetime?: string;
  identifiers?: { config: string; value: string }[];
}

/**
 * Creates a patient with every field of the registration form filled in
 * (the emergency number is the phone number, the permanent address is the
 * address), so the update form can be saved without other changes.
 */
export async function createSeededPatient({
  name = `E2E Patient ${faker.string.alphanumeric(10)}`,
  phoneNumber = randomPhoneNumber(),
  dateOfBirth = "1990-01-15",
  deceasedDatetime,
  identifiers = [],
}: SeedPatientOptions = {}): Promise<SeededPatient> {
  const address = faker.location.streetAddress({ useFullAddress: true });
  const body = {
    name,
    gender: "female",
    phone_number: phoneNumber,
    emergency_phone_number: phoneNumber,
    date_of_birth: dateOfBirth,
    blood_group: "B_positive",
    address,
    permanent_address: address,
    pincode: Number(`6${faker.string.numeric(5)}`),
    geo_organization: await leafGovtOrganizationId(),
    deceased_datetime: deceasedDatetime,
    identifiers,
  };
  // The backend creates one patient at a time.
  return retryOnCreateLock(() =>
    apiRequest<SeededPatient>("/api/v1/patient/", { body }),
  );
}

/** Reads a patient as the admin. */
export function getPatient(patientId: string): Promise<SeededPatient> {
  return apiRequest<SeededPatient>(`/api/v1/patient/${patientId}/`);
}

// ---------------------------------------------------------------------------
// Patient tag configs
// ---------------------------------------------------------------------------

export interface PatientTagConfig {
  id: string;
  display: string;
}

/**
 * Creates an active patient tag config: a facility's tag when `facilityId`
 * is given, else a deployment-wide one (archive it when done, see
 * {@link archiveTagConfig}). `parent` makes it a child of a tag group.
 */
export function createPatientTagConfig({
  display = `E2E Tag ${faker.string.alphanumeric(8)}`,
  facilityId,
  parent,
  expiryMetadata,
}: {
  display?: string;
  facilityId?: string;
  parent?: string;
  expiryMetadata?: {
    autoset_expiry?: boolean;
    expiry_offset?: { days?: number; hours?: number; minutes?: number };
    modification_allowed?: boolean;
  };
} = {}): Promise<PatientTagConfig> {
  return apiRequest<PatientTagConfig>("/api/v1/tag_config/", {
    body: {
      display,
      description: "",
      category: "admin",
      status: "active",
      resource: "patient",
      ...(facilityId && { facility: facilityId }),
      ...(parent && { parent }),
      ...(expiryMetadata && { expiry_metadata: expiryMetadata }),
    },
  });
}

/** Applies a facility's patient tag to the patient. */
export async function applyPatientFacilityTag(
  patientId: string,
  facilityId: string,
  tagId: string,
): Promise<void> {
  await apiRequest(`/api/v1/patient/${patientId}/set_facility_tags/`, {
    body: { tags: [{ tag: tagId }], facility: facilityId },
  });
}

/** Archives a tag config, so pickers no longer offer it. */
export async function archiveTagConfig(tag: PatientTagConfig): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await apiRequest(`/api/v1/tag_config/${tag.id}/`, {
        method: "PUT",
        body: {
          display: tag.display,
          description: "",
          category: "admin",
          status: "archived",
        },
      });
      return;
    } catch (error) {
      // Two workers archiving tags at once can deadlock in Postgres, which
      // rolls one update back (500): send that one again.
      const deadlocked =
        error instanceof ApiError &&
        error.status === 500 &&
        error.body.includes("deadlock detected");
      if (!deadlocked || attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
}

// ---------------------------------------------------------------------------
// Deployment-wide patient identifier configs
// ---------------------------------------------------------------------------

export type IdentifierConfigStatus = "draft" | "active" | "inactive";

/** A patient identifier config, as `/api/v1/patient_identifier_config/` returns it. */
export interface IdentifierConfig {
  id: string;
  status: IdentifierConfigStatus;
  config: {
    use: string;
    description: string;
    system: string;
    required: boolean;
    unique: boolean;
    regex: string;
    display: string;
    retrieve_config: Record<string, boolean>;
    default_value?: string | null;
    auto_maintained?: boolean;
  };
}

/**
 * Creates a deployment-wide (no facility) patient identifier config. An
 * active one shows on every registration form, so keep it optional and set
 * it inactive when done ({@link setIdentifierConfigStatus}).
 */
export function createIdentifierConfig({
  display = `E2E Identifier ${faker.string.alphanumeric(6)}`,
  description = "E2E identifier",
  status = "draft",
  required = false,
  unique = false,
  regex = "",
  defaultValue,
}: {
  display?: string;
  description?: string;
  status?: IdentifierConfigStatus;
  required?: boolean;
  unique?: boolean;
  regex?: string;
  /** An expression such as `f'E2E-{patient_count}'`: Care generates the value. */
  defaultValue?: string;
} = {}): Promise<IdentifierConfig> {
  return apiRequest<IdentifierConfig>("/api/v1/patient_identifier_config/", {
    body: {
      status,
      config: {
        use: "official",
        description,
        system: `https://e2e.example.org/${faker.string.alphanumeric(12).toLowerCase()}`,
        required,
        unique,
        regex,
        display,
        retrieve_config: {
          retrieve_with_dob: false,
          retrieve_with_year_of_birth: false,
          retrieve_with_otp: false,
        },
        ...(defaultValue && { default_value: defaultValue }),
      },
    },
  });
}

/** Changes the status of an identifier config, keeping its settings. */
export async function setIdentifierConfigStatus(
  config: IdentifierConfig,
  status: IdentifierConfigStatus,
): Promise<IdentifierConfig> {
  return apiRequest<IdentifierConfig>(
    `/api/v1/patient_identifier_config/${config.id}/`,
    { method: "PUT", body: { config: config.config, status } },
  );
}

/**
 * Sets inactive the deployment-wide identifier config with this system, if
 * there is one, e.g. one a test created on the admin page. Configs can't be
 * deleted, and an active one shows on every registration form and patient
 * search. `display` is (part of) its display name, to find it.
 */
export async function deactivateIdentifierConfig({
  display,
  system,
}: {
  display: string;
  system: string;
}): Promise<void> {
  const { results } = await apiRequest<Paginated<IdentifierConfig>>(
    `/api/v1/patient_identifier_config/?display=${encodeURIComponent(display)}&limit=100`,
  );
  for (const config of results) {
    if (config.config.system === system && config.status !== "inactive") {
      await setIdentifierConfigStatus(config, "inactive");
    }
  }
}

// ---------------------------------------------------------------------------
// Users assigned to a patient
// ---------------------------------------------------------------------------

/** Assigns a user to the patient with a role (exact name, e.g. "Volunteer"). */
export async function assignUserToPatient(
  patientId: string,
  userId: string,
  roleName: string,
): Promise<void> {
  await apiRequest(`/api/v1/patient/${patientId}/add_user/`, {
    body: { user: userId, role: await roleIdByName(roleName, "FACILITY") },
  });
}
