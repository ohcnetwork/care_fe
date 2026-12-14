import { faker } from "@faker-js/faker";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { createPatient } from "tests/helper/patient";
import {
  DEFAULT_DISPOSABLE_USER_PASSWORD,
  signIn,
  type StorageState,
} from "tests/helper/user";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

/**
 * The patient page shows one message when the patient cannot be loaded: the
 * patient may not exist, or the user may have no access to the patient.
 *
 * The backend answers 404 in both cases, so the page cannot tell them apart.
 * Facility staff get access to a patient through an active encounter in a
 * department they belong to.
 *
 * The spec creates a user with a Doctor role in the facility root
 * organization and no other role, and a patient with no encounter. That user
 * has no access to the patient.
 */

const NOT_FOUND_TITLE = "Patient not found or not accessible";
const NOT_FOUND_DESCRIPTION =
  "This patient may not exist, or may not have an active encounter in any of your departments.";
const PATIENT_NAME_PREFIX = "Not Accessible Patient";

interface ApiListResponse<T> {
  results: T[];
}

async function api<T>(
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  const response = await fetch(`${getApiUrl()}${path}`, {
    method: init?.method ?? "GET",
    headers: getApiHeaders(),
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  if (!response.ok) {
    throw new Error(
      `${init?.method ?? "GET"} ${path} failed: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as T;
}

async function getRoleId(name: string): Promise<string> {
  const { results } = await api<ApiListResponse<{ id: string; name: string }>>(
    `/api/v1/role/?name=${encodeURIComponent(name)}`,
  );
  const role = results.find((item) => item.name === name);
  if (!role) throw new Error(`Role not found: ${name}`);
  return role.id;
}

async function getRootOrganizationId(facilityId: string): Promise<string> {
  const { results } = await api<ApiListResponse<{ id: string }>>(
    `/api/v1/facility/${facilityId}/organizations/?org_type=root`,
  );
  const id = results[0]?.id;
  if (!id) throw new Error("No root organization in the facility");
  return id;
}

/** Creates a user with a Doctor role in the facility root organization only. */
async function createFacilityDoctor(facilityId: string) {
  const stamp = faker.string.alphanumeric(8).toLowerCase();
  const username = `no-access-${stamp}`;
  const user = await api<{ id: string }>("/api/v1/users/", {
    method: "POST",
    body: {
      username,
      password: DEFAULT_DISPOSABLE_USER_PASSWORD,
      first_name: "NoAccess",
      last_name: stamp,
      email: `${username}@example.test`,
      phone_number: `+919${faker.string.numeric(9)}`,
      gender: "non_binary",
      role_orgs: [],
    },
  });
  const rootOrganizationId = await getRootOrganizationId(facilityId);
  await api(
    `/api/v1/facility/${facilityId}/organizations/${rootOrganizationId}/users/`,
    {
      method: "POST",
      body: { user: user.id, role: await getRoleId("Doctor") },
    },
  );
  return { username, password: DEFAULT_DISPOSABLE_USER_PASSWORD };
}

/** An in-app navigation through the app router, not a page load. */
function navigateInApp(page: Page, href: string) {
  return page.evaluate(async (href) => {
    const router = (
      window as unknown as {
        __TSR_ROUTER__: {
          navigate: (options: { href: string }) => Promise<void>;
        };
      }
    ).__TSR_ROUTER__;
    await router.navigate({ href });
  }, href);
}

async function expectNotFoundState(page: Page) {
  await expect(page.getByText(NOT_FOUND_TITLE, { exact: true })).toBeVisible();
  await expect(
    page.getByText(NOT_FOUND_DESCRIPTION, { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Go Back" })).toBeVisible();
  // The page explains the 404 itself, so no error toast shows.
  await expect(page.getByText("Not Found", { exact: true })).toHaveCount(0);
  // The page must not offer a retry: the request did not fail, the patient
  // is only out of reach.
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
}

test.describe("Patient page for a patient the user cannot open", () => {
  // Serial mode keeps the tests in one worker, so the shared setup runs once.
  test.describe.configure({ mode: "serial" });

  const facilityId = getFacilityId();
  let patientId: string;
  let doctorState: StorageState;

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    // A new patient has no encounter, so no facility staff can open it.
    patientId = await createPatient(PATIENT_NAME_PREFIX);
    doctorState = await signIn(browser, await createFacilityDoctor(facilityId));
  });

  test("explains that the patient has no active encounter in the user's department", async ({
    browser,
  }) => {
    const context = await browser.newContext({ storageState: doctorState });
    const page = await context.newPage();

    await page.goto(`/facility/${facilityId}/patient/${patientId}`);
    await expectNotFoundState(page);
    await expect(page.getByText(PATIENT_NAME_PREFIX)).toHaveCount(0);

    await context.close();
  });

  test("shows the same message for a patient that does not exist", async ({
    browser,
  }) => {
    const context = await browser.newContext({ storageState: doctorState });
    const page = await context.newPage();

    await page.goto(`/facility/${facilityId}/patient/${faker.string.uuid()}`);
    await expectNotFoundState(page);

    await context.close();
  });

  test("goes back to the page the user came from", async ({ browser }) => {
    const context = await browser.newContext({ storageState: doctorState });
    const page = await context.newPage();

    await page.goto(`/facility/${facilityId}/patients`);
    await page.waitForFunction(() => "__TSR_ROUTER__" in window);
    await navigateInApp(page, `/facility/${facilityId}/patient/${patientId}`);
    await expectNotFoundState(page);

    await page.getByRole("button", { name: "Go Back" }).click();
    await expect(page).toHaveURL(
      new RegExp(`/facility/${facilityId}/patients$`),
    );

    await context.close();
  });

  test("goes to the facility overview when the page was opened directly", async ({
    browser,
  }) => {
    const context = await browser.newContext({ storageState: doctorState });
    const page = await context.newPage();

    await page.goto(`/facility/${facilityId}/patient/${patientId}`);
    await expectNotFoundState(page);

    await page.getByRole("button", { name: "Go Back" }).click();
    await expect(page).toHaveURL(
      new RegExp(`/facility/${facilityId}/overview$`),
    );

    await context.close();
  });

  test("opens the same patient for a user with access", async ({ browser }) => {
    const context = await browser.newContext({
      storageState: "tests/.auth/user.json",
    });
    const page = await context.newPage();

    await page.goto(`/facility/${facilityId}/patient/${patientId}`);
    // The header renders the name more than once (one copy stays hidden).
    await expect(
      page.getByText(PATIENT_NAME_PREFIX).filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(page.getByText(NOT_FOUND_TITLE)).toHaveCount(0);

    await context.close();
  });
});
