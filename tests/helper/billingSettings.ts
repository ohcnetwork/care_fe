import { faker } from "@faker-js/faker";
import type { APIRequestContext } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createFacility } from "tests/helper/facilitySeed";

/**
 * Seeding for the facility billing settings specs
 * (`tests/facility/settings/billing/`): discount codes, discount components,
 * the discount configuration and the invoice number expression.
 *
 * These settings are facility-wide, so each test makes them on a facility of
 * its own ({@link createBillingSettingsFacility}): specs that bill on the
 * fixture facility never see them, and tests can run in parallel.
 */

export const DISCOUNT_SYSTEM = "http://ohc.network/codes/monetary/discount";

/** The deployment's discount codes (care's default `DISCOUNT_CODES`). */
export const INSTANCE_DISCOUNT_CODES = [
  { code: "oldage", display: "Old Age Discount" },
  { code: "child", display: "Child Discount" },
  { code: "student", display: "Student Discount" },
];

/**
 * The deployment's discount components (care's default
 * `DISCOUNT_MONETARY_COMPONENT_DEFINITIONS`), 10% each.
 */
export const INSTANCE_DISCOUNT_COMPONENTS = [
  { title: "Old Age Discount", code: "oldage" },
  { title: "Child Discount", code: "child" },
];

export interface DiscountCode {
  code: string;
  display: string;
  system: string;
}

export interface DiscountComponent {
  title: string;
  monetary_component_type: "discount";
  factor?: string | number | null;
  amount?: string | number | null;
  code?: DiscountCode;
  conditions?: unknown[];
}

export interface DiscountConfiguration {
  max_applicable: number;
  applicability_order: "total_desc" | "total_asc";
}

/** The billing settings of a facility, as the facility retrieve returns them. */
export interface FacilityBillingSettings {
  discount_codes: DiscountCode[];
  discount_monetary_components: DiscountComponent[];
  /** `{}` until the facility saves one. */
  discount_configuration: DiscountConfiguration | Record<string, never> | null;
  invoice_number_expression: string | null;
}

/**
 * A discount configuration to seed. Until a facility saves one, it reads as
 * `{}` and Care refuses to save its discount codes and components.
 */
export const DEFAULT_DISCOUNT_CONFIGURATION: DiscountConfiguration = {
  max_applicable: 2,
  applicability_order: "total_desc",
};

/**
 * Creates a facility for one test's billing settings. The admin of
 * `tests/.auth/user.json` creates it and is its Facility Admin. The facility
 * has no discount configuration yet: seed one with
 * {@link setDiscountSettings} before the UI saves codes or components.
 */
export async function createBillingSettingsFacility(
  request: APIRequestContext,
): Promise<string> {
  const facility = await createFacility(request, {
    name: `E2E Billing settings ${faker.string.alphanumeric(8)}`,
  });
  return facility.id;
}

/** Reads a facility's billing settings. */
export function getBillingSettings(
  facilityId: string,
): Promise<FacilityBillingSettings> {
  return apiRequest("GET", `/api/v1/facility/${facilityId}/`);
}

/**
 * Replaces a facility's discount codes, discount components and discount
 * configuration, as every save on those settings pages does. The
 * configuration defaults to {@link DEFAULT_DISCOUNT_CONFIGURATION}.
 */
export function setDiscountSettings(
  facilityId: string,
  settings: {
    codes?: DiscountCode[];
    components?: DiscountComponent[];
    configuration?: DiscountConfiguration | null;
  },
): Promise<FacilityBillingSettings> {
  return apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/set_monetary_config/`,
    {
      discount_codes: settings.codes ?? [],
      discount_monetary_components: settings.components ?? [],
      discount_configuration:
        settings.configuration === undefined
          ? DEFAULT_DISCOUNT_CONFIGURATION
          : settings.configuration,
    },
  );
}

/** Sets a facility's invoice number expression. */
export function setInvoiceNumberExpression(
  facilityId: string,
  expression: string,
): Promise<FacilityBillingSettings> {
  return apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/set_invoice_expression/`,
    { invoice_number_expression: expression },
  );
}

/** A new facility discount code with a unique name and code. */
export function discountCode(label = "Discount"): DiscountCode {
  const suffix = faker.string.alphanumeric(6).toLowerCase();
  return {
    code: `e2e-${suffix}`,
    display: `E2E ${label} ${suffix}`,
    system: DISCOUNT_SYSTEM,
  };
}

/** A percentage discount component, optionally with a discount code. */
export function discountComponent(
  factor: number,
  code?: DiscountCode,
  label = "Discount component",
): DiscountComponent {
  return {
    title: `E2E ${label} ${faker.string.alphanumeric(6)}`,
    monetary_component_type: "discount",
    factor,
    code,
    conditions: [],
  };
}
