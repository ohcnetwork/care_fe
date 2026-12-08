import { faker } from "@faker-js/faker";
import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from "@playwright/test";

import type { TokenRead } from "@/types/tokens/token/token";
import type { TokenCategoryRead } from "@/types/tokens/tokenCategory/tokenCategory";
import type { TokenQueueRead } from "@/types/tokens/tokenQueue/tokenQueue";
import type { TokenSubQueueRead } from "@/types/tokens/tokenSubQueue/tokenSubQueue";

import { facilityDay } from "tests/helper/appointments";
import { createFacility } from "tests/helper/facilitySeed";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  createHealthcareService,
  createQueue,
  createServicePoint,
  createTokenCategory,
  tokenUrl,
  type SchedulableResource,
} from "tests/helper/scheduling";
import { getFacilityId } from "tests/support/facilityId";

/**
 * The queue board (`…/queues/:queueId/ongoing|completed`) on the real
 * backend: API seeding for a board of its own, and locators for its columns,
 * service point sections, token cards and menus.
 *
 * Each board belongs to a new healthcare service, so its queue, service
 * points and tokens are the test's own. Token categories belong to the
 * facility (per resource type), so the categories a board creates are new
 * ones with unique names and shorthands.
 */

async function json<T>(response: APIResponse): Promise<T> {
  expect(
    response.ok(),
    `${response.url()}: ${response.status()} ${await response.text()}`,
  ).toBe(true);
  return (await response.json()) as T;
}

/** A token number as the app shows it: shorthand, hyphen, three digits. */
export function tokenNumber(
  token: Pick<TokenRead, "number" | "category">,
): string {
  return `${token.category.shorthand}-${token.number.toString().padStart(3, "0")}`;
}

/**
 * Creates a token without an appointment ("walk-in"), as Generate Token on
 * Patient Home does: it goes in the resource's primary queue of the day,
 * which the backend creates ("System Generated") when there is none.
 */
export async function createWalkInToken(
  request: APIRequestContext,
  { resourceType, resourceId }: SchedulableResource,
  {
    categoryId,
    patientId,
    date = facilityDay(),
    note = "",
    facilityId = getFacilityId(),
  }: {
    categoryId: string;
    patientId?: string;
    /** `yyyy-MM-dd`; defaults to today in the facility's time zone. */
    date?: string;
    note?: string;
    facilityId?: string;
  },
): Promise<TokenRead> {
  return json<TokenRead>(
    await request.post(
      `${apiBaseUrl()}/api/v1/facility/${facilityId}/token/queue/generate_token/`,
      {
        headers: adminApiHeaders(),
        data: {
          resource_type: resourceType,
          resource_id: resourceId,
          date,
          category: categoryId,
          note,
          ...(patientId ? { patient: patientId } : {}),
        },
      },
    ),
  );
}

/** Sets a token's status and service point through the API, as the board does. */
export async function updateToken(
  request: APIRequestContext,
  token: TokenRead,
  {
    status,
    subQueueId = null,
    facilityId = getFacilityId(),
  }: {
    status: `${TokenRead["status"]}`;
    subQueueId?: string | null;
    facilityId?: string;
  },
): Promise<TokenRead> {
  return json<TokenRead>(
    await request.put(tokenUrl(token, facilityId), {
      headers: adminApiHeaders(),
      data: { status, note: token.note, sub_queue: subQueueId },
    }),
  );
}

/** The token as the API returns it now. */
export async function readTokenNow(
  request: APIRequestContext,
  token: TokenRead,
  facilityId = getFacilityId(),
): Promise<TokenRead> {
  return json<TokenRead>(
    await request.get(tokenUrl(token, facilityId), {
      headers: adminApiHeaders(),
    }),
  );
}

export interface QueueBoard {
  facilityId: string;
  service: { id: string; name: string };
  resource: SchedulableResource;
  /** The day's first queue of the service, so its primary queue. */
  queue: TokenQueueRead;
  servicePoints: TokenSubQueueRead[];
  categories: TokenCategoryRead[];
  /** App path of the board's Ongoing or Finished tab. */
  path: (tab?: "ongoing" | "completed") => string;
  /** App path of the service's queue list. */
  listPath: string;
}

/**
 * A board no other test touches: a new scheduling healthcare service with
 * its service points (Room 1, Room 2, …, all active), new token categories
 * for healthcare services, and a named queue for today, which is primary.
 * Without `facilityId` the board is in a new facility, so its service and
 * categories never show in the shared facility's lists.
 */
export async function createQueueBoard(
  request: APIRequestContext,
  {
    servicePoints = 2,
    categories = 2,
    facilityId,
  }: { servicePoints?: number; categories?: number; facilityId?: string } = {},
): Promise<QueueBoard> {
  facilityId ??= (await createFacility(request)).id;
  const suffix = faker.string.alphanumeric(6);
  const service = await createHealthcareService(request, facilityId, {
    name: `Queue board service ${suffix}`,
    internalType: "scheduling",
  });
  const resource: SchedulableResource = {
    resourceType: "healthcare_service",
    resourceId: service.id,
  };
  const points: TokenSubQueueRead[] = [];
  for (let index = 1; index <= servicePoints; index++) {
    points.push(
      await createServicePoint(
        request,
        resource,
        `Room ${index} ${suffix}`,
        "active",
        { facilityId },
      ),
    );
  }
  const created: TokenCategoryRead[] = [];
  for (let index = 1; index <= categories; index++) {
    created.push(
      await createTokenCategory(request, {
        facilityId,
        resourceType: "healthcare_service",
        name: `Board category ${index} ${suffix}`,
      }),
    );
  }
  const queue = await createQueue(request, resource, {
    facilityId,
    date: facilityDay(),
    name: `Board queue ${suffix}`,
  });
  const listPath = `/facility/${facilityId}/services/${service.id}/queues`;
  return {
    facilityId,
    service,
    resource,
    queue,
    servicePoints: points,
    categories: created,
    path: (tab = "ongoing") => `${listPath}/${queue.id}/${tab}`,
    listPath,
  };
}

export interface BoardToken {
  token: TokenRead;
  patientId: string;
  patientName: string;
  /** The number the board shows, e.g. `ABCDE-001`. */
  number: string;
}

/**
 * Adds a token for a new patient to the board's queue (category by index).
 * Tokens added one after another are created in that order.
 */
export async function addBoardToken(
  request: APIRequestContext,
  board: QueueBoard,
  {
    category = 0,
    namePrefix = "Queue patient",
  }: {
    category?: number;
    namePrefix?: string;
  } = {},
): Promise<BoardToken> {
  const patientId = await createTestPatient(namePrefix);
  const token = await createWalkInToken(request, board.resource, {
    facilityId: board.facilityId,
    categoryId: board.categories[category].id,
    patientId,
  });
  expect(token.queue.id, "The token went to another queue").toBe(
    board.queue.id,
  );
  return {
    token,
    patientId,
    patientName: token.patient!.name,
    number: tokenNumber(token),
  };
}

// ---------------------------------------------------------------------------
// Locators
// ---------------------------------------------------------------------------

/** A tab of the board ("Ongoing" or "Finished"); its name ends with its count. */
export const boardTab = (page: Page, name: "Ongoing" | "Finished") =>
  page.getByRole("tab", { name: new RegExp(`^${name}`) });

/** Asserts the count badge of a board tab. */
export async function expectTabCount(
  page: Page,
  name: "Ongoing" | "Finished",
  count: number,
) {
  // The count animates up or down to its value.
  await expect(boardTab(page, name)).toHaveText(
    new RegExp(`^${name}\\s*${count}$`),
  );
}

/**
 * A column of the Ongoing tab. The board has no landmarks for them: the title
 * sits in the column's header row, two levels below the column.
 */
export const queueColumn = (
  page: Page,
  title: "Waiting" | "Called + Now Serving",
) =>
  page
    .getByText(title, { exact: true })
    .filter({ visible: true })
    .locator("xpath=../../..");

/**
 * The section of a service point in the Called + Now Serving column: its
 * name and category, its menu, Now Serving and the tokens called to it.
 */
export const servicePointSection = (page: Page, name: string) =>
  queueColumn(page, "Called + Now Serving")
    .getByText(name, { exact: true })
    .locator("xpath=../../..");

/**
 * The two icon buttons in the header of a service point section. Neither
 * has an accessible name: the first is Serve Next Patient (the megaphone),
 * the second opens the section's settings menu (Set Category).
 */
const sectionHeaderButtons = (section: Locator) =>
  section.locator("xpath=./div[1]").getByRole("button");

/** Selects Serve Next Patient (the megaphone) in a service point's header. */
export async function serveNext(page: Page, servicePoint: string) {
  await sectionHeaderButtons(servicePointSection(page, servicePoint))
    .first()
    .click();
}

/** Sets (or, with "All", clears) the category of a service point section. */
export async function setSectionCategory(
  page: Page,
  servicePoint: string,
  category: string,
) {
  await sectionHeaderButtons(servicePointSection(page, servicePoint))
    .last()
    .click();
  await page
    .getByRole("menuitem", { name: "Set Category", exact: true })
    .click();
  const radio = page.getByRole("radio", { name: category, exact: true });
  await radio.click();
  await expect(radio).toBeChecked();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator('[role="menu"]')).toHaveCount(0);
}

/** The card of a patient's token, in a column, section or dialog. */
export function tokenCard(scope: Locator | Page, patientName: string) {
  const page = "page" in scope ? scope.page() : scope;
  return scope.locator('[data-slot="context-menu-trigger"]').filter({
    has: page.getByRole("link", { name: patientName, exact: true }),
  });
}

/** Asserts the status label and the number of a token card. */
export async function expectTokenLabel(
  card: Locator,
  label: "Waiting" | "Call Next" | "Serving" | "Recall",
  number: string,
) {
  // A service point section lists Now Serving and its called tokens from
  // separate requests, refetched one by one after a change: a token moving
  // between them shows in both for a moment. Wait for the card with the new
  // label, then for the old card to go.
  await expect(
    card.filter({ has: card.page().getByText(`${label}:`, { exact: true }) }),
  ).toBeVisible();
  await expect(card).toHaveCount(1);
  await expect(card).toBeVisible();
  await expect(card.getByText(`${label}:`, { exact: true })).toBeVisible();
  await expect(card.getByText(number, { exact: true })).toBeVisible();
}

/** Opens the menu of a token card with its three-dot button. */
export async function openTokenMenu(page: Page, card: Locator) {
  await card.getByRole("button", { name: "Actions", exact: true }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

/** Selects an item of a token card's menu. */
export async function chooseTokenAction(
  page: Page,
  card: Locator,
  item: string,
) {
  const menu = await openTokenMenu(page, card);
  await menu.getByRole("menuitem", { name: item, exact: true }).click();
  await expect(page.locator('[role="menu"]')).toHaveCount(0);
}

/** The **Service Points** selector of the Ongoing tab. */
export const servicePointsSelector = (page: Page) =>
  page
    .getByText("Service Points", { exact: true })
    .filter({ visible: true })
    .locator("xpath=..")
    .getByRole("button");

/** The **Awaiting Re-Call** button of the Called + Now Serving column. */
export const awaitingRecallButton = (page: Page) =>
  page.getByRole("button", { name: "Awaiting Re-Call", exact: true });

/** The count badge next to **Awaiting Re-Call**. */
export const awaitingRecallCount = (page: Page) =>
  awaitingRecallButton(page).locator("xpath=following-sibling::div[1]");

/** A row of the Finished table, by token number. */
export const finishedRow = (page: Page, number: string) =>
  page.getByRole("row").filter({
    has: page.getByRole("cell", { name: number, exact: true }),
  });

// ---------------------------------------------------------------------------
// Patient Home: the patient's tokens
// ---------------------------------------------------------------------------

/** The **Tokens** heading of the patient's token list on Patient Home. */
export const patientTokensHeading = (page: Page) =>
  page.getByRole("heading", { name: "Tokens", exact: true, level: 3 });

/** The count badge next to the **Tokens** heading. */
export const patientTokensCount = (page: Page) =>
  patientTokensHeading(page).locator("xpath=following-sibling::*[1]");

/**
 * A token's card in the patient's token list, by token number. Expanded, it
 * holds the printable token card, which shows the number again: the list's
 * card is the outer one.
 */
export const patientTokenCard = (page: Page, number: string) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByText(number, { exact: true }) })
    .first();
