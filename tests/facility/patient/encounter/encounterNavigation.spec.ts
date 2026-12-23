import { faker } from "@faker-js/faker";
import { expect, test, type Page, type Request } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { navigateInApp } from "tests/helper/history";
import { createTestPatient } from "tests/helper/patient";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import type { EncounterRead } from "@/types/emr/encounter/encounter";
import type {
  AppointmentRead,
  AppointmentStatus,
  SchedulableResourceType,
} from "@/types/scheduling/schedule";
import type { TokenStatus } from "@/types/tokens/token/token";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Encounter navigation", () => {
  test.describe.configure({ mode: "serial" });
  let patientId: string;
  let primaryEncounterId: string;
  let pastEncounterId: string;

  test.beforeAll(async () => {
    const encounter = await createQuestionnaireEncounter(getFacilityId());
    patientId = encounter.patientId;
    primaryEncounterId = encounter.encounterId;

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    // The helper retries the facility's encounter-create lock.
    pastEncounterId = await createTestEncounter(getFacilityId(), patientId, {
      status: "completed",
      period: { start: yesterday, end: yesterday },
    });
  });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
  });

  for (const [layout, width] of [
    ["desktop", 1440],
    ["mobile", 390],
  ] as const) {
    test.describe(layout, () => {
      test.use({ viewport: { width, height: 900 } });

      test("keeps the chosen encounter across sections and returns to the current encounter", async ({
        page,
        context,
        baseURL,
      }) => {
        if (layout === "desktop") {
          await context.addCookies([
            { name: "sidebar:state", value: "true", url: baseURL! },
          ]);
        }
        const sectionTrigger = page.getByRole("button", {
          name: /^Encounter section:/,
        });
        const sectionPicker = page.getByRole("dialog", {
          name: "Encounter sections",
          exact: true,
        });
        const chooseSection = async (name: string) => {
          if (layout === "mobile") {
            await sectionTrigger.click();
            await sectionPicker
              .getByRole("button", { name, exact: true })
              .click();
            await expect(sectionPicker).toBeHidden();
            await expect(sectionTrigger).toHaveAccessibleName(
              `Encounter section: ${name}`,
            );
          } else {
            await page.getByRole("tab", { name, exact: true }).click();
          }
        };
        const expectSelectedSection = async (name: string) => {
          if (layout === "mobile") {
            await expect(sectionTrigger).toHaveAccessibleName(
              `Encounter section: ${name}`,
            );
          } else {
            await expect(
              page.getByRole("tab", { name, exact: true }),
            ).toHaveAttribute("aria-selected", "true");
          }
        };
        const encounterContext = page.getByRole("region", {
          name: "Encounter",
          exact: true,
        });
        const updateEncounter = encounterContext.getByRole("link", {
          name: "Edit encounter",
          exact: true,
        });
        const historicalContext = page.getByText("Viewing another encounter", {
          exact: true,
        });
        const returnToCurrent = page.getByRole("button", {
          name: "Back to current encounter",
          exact: true,
        });
        let currentFacilityName = "";
        let patientName = "";
        await page.route(
          (url) => url.pathname === `/api/v1/encounter/${primaryEncounterId}/`,
          async (route) => {
            const response = await route.fetch();
            const encounter = await response.json();
            currentFacilityName = encounter.facility.name;
            patientName = encounter.patient.name;
            await route.fulfill({
              response,
              // The backend embeds an empty object for an encounter with
              // no appointment; it is not a complete AppointmentRead.
              json: { ...encounter, period: {}, appointment: {} },
            });
          },
        );

        await page.goto(
          `/facility/${getFacilityId()}/patient/${patientId}/encounter/${primaryEncounterId}/updates`,
        );
        await expect(
          page.getByRole("button", { name: /Encounter History/i }),
        ).toBeVisible();
        // The encounter takes the full width and carries its own back button.
        await expect(page.locator("[data-cui-app-header]")).toHaveCount(0);
        await expect(page.locator('[data-sidebar="sidebar"]')).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Back", exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("group", { name: "Appointment", exact: true }),
        ).toHaveCount(0);
        await expect(historicalContext).toBeHidden();
        await expect(returnToCurrent).toBeHidden();
        await expect(updateEncounter).toBeVisible();
        expect(currentFacilityName).not.toBe("");
        await expect(
          encounterContext.getByText(currentFacilityName, { exact: true }),
        ).toBeHidden();
        await expect(
          encounterContext.getByRole("button", { name: /^Encounter dates:/ }),
        ).toHaveText(/\d{1,2} [A-Za-z]{3}.*Ongoing/);

        if (layout === "desktop") {
          await test.step("Keep patient identity and encounter actions on the same row when there is room", async () => {
            const patient = page.getByRole("button", {
              name: patientName,
              exact: true,
            });
            const actions = page.getByRole("button", {
              name: "Encounter Actions",
              exact: true,
            });
            for (const headerWidth of [900, 1440]) {
              await page.setViewportSize({ width: headerWidth, height: 900 });
              await expect(patient).toBeVisible();
              await expect(actions).toBeVisible();
              await expect
                .poll(async () => {
                  const [patientBox, actionsBox] = await Promise.all([
                    patient.boundingBox(),
                    actions.boundingBox(),
                  ]);
                  if (!patientBox || !actionsBox) return false;
                  return (
                    patientBox.x + patientBox.width <= actionsBox.x &&
                    patientBox.y < actionsBox.y + actionsBox.height &&
                    actionsBox.y < patientBox.y + patientBox.height
                  );
                })
                .toBe(true);
              await expect
                .poll(() =>
                  page.evaluate(
                    () =>
                      document.documentElement.scrollWidth - window.innerWidth,
                  ),
                )
                .toBeLessThanOrEqual(0);
            }
          });
        }

        if (layout === "mobile") {
          await test.step("Find labeled sections at phone widths and dismiss the picker with the keyboard", async () => {
            for (const mobileWidth of [320, 390]) {
              await page.setViewportSize({ width: mobileWidth, height: 900 });
              await expect(sectionTrigger).toHaveAccessibleName(
                "Encounter section: Overview",
              );
              await expect(sectionTrigger).toContainText("Overview");
              await expect(sectionTrigger).toBeInViewport({ ratio: 1 });
              expect(
                (await sectionTrigger.boundingBox())?.height,
              ).toBeGreaterThanOrEqual(48);
              await expect
                .poll(() =>
                  page.evaluate(
                    () =>
                      document.documentElement.scrollWidth - window.innerWidth,
                  ),
                )
                .toBeLessThanOrEqual(0);

              await sectionTrigger.focus();
              await page.keyboard.press("Enter");
              await expect(sectionPicker).toBeVisible();
              await expect(
                sectionPicker.getByRole("button", {
                  name: "Overview",
                  exact: true,
                }),
              ).toHaveAttribute("aria-current", "page");
              for (const label of [
                "Overview",
                "Diagnostic Reports",
                "Consents",
              ]) {
                const option = sectionPicker.getByRole("button", {
                  name: label,
                  exact: true,
                });
                await option.scrollIntoViewIfNeeded();
                await expect(option).toBeInViewport({ ratio: 1 });
                await expect(option).toContainText(label);
                expect(
                  (await option.boundingBox())?.height,
                ).toBeGreaterThanOrEqual(48);
              }
              await page.keyboard.press("Escape");
              await expect(sectionPicker).toBeHidden();
              await expect(sectionTrigger).toBeFocused();
            }
          });
        }

        await test.step("Read encounter status and dates using the keyboard", async () => {
          await encounterContext
            .getByRole("button", { name: /^Status History:/ })
            .focus();
          await page.keyboard.press("Enter");
          const details = page.getByRole("dialog");
          await expect(
            details.getByRole("heading", { name: "Status History" }),
          ).toBeVisible();
          await expect(
            details.getByText("In Progress", { exact: true }),
          ).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(details).toBeHidden();

          await encounterContext
            .getByRole("button", { name: /^Encounter dates:/ })
            .focus();
          await page.keyboard.press("Enter");
          await expect(
            details.getByText("Start date", { exact: true }),
          ).toBeVisible();
          await expect(
            details.getByText("Not Specified", { exact: true }),
          ).toBeVisible();
          await expect(
            details.getByText("Created Date", { exact: true }),
          ).toBeVisible();
          await expect(
            details.getByText("End date", { exact: true }),
          ).toBeVisible();
          await expect(details.getByText(/\d{1,2}:\d{2}/)).toBeVisible();
          await expect(
            details.getByText("Ongoing", { exact: true }),
          ).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(details).toBeHidden();
        });

        await test.step("Choose the historical encounter", async () => {
          await page
            .getByRole("button", { name: /Encounter History/i })
            .click();
          const history = page.getByRole("dialog");
          await history.locator('button[aria-pressed="false"]:visible').click();
          await expect(history).toBeHidden();
          await expect(page).toHaveURL(
            (url) =>
              url.searchParams.get("selectedEncounter") === pastEncounterId,
          );
          await expect(historicalContext).toBeVisible();
          await expect(returnToCurrent).toBeVisible();
          await expect(updateEncounter).toBeHidden();
          await expect(
            encounterContext.getByText(currentFacilityName, { exact: true }),
          ).toBeVisible();
          const dates = encounterContext.getByRole("button", {
            name: /^Encounter dates:/,
          });
          await expect(dates).not.toContainText("Ongoing");
          await dates.focus();
          await page.keyboard.press("Enter");
          const details = page.getByRole("dialog");
          await expect(details.getByText(/\d{1,2}:\d{2}/)).toHaveCount(2);
          await expect(
            details.getByText("Created Date", { exact: true }),
          ).toBeHidden();
          await page.keyboard.press("Escape");
          await expect(details).toBeHidden();
        });

        await test.step("Open Notes and retain the historical encounter", async () => {
          await chooseSection("Notes");
          await expect(page).toHaveURL(
            (url) =>
              url.pathname.endsWith("/notes") &&
              url.searchParams.get("selectedEncounter") === pastEncounterId,
          );
          await expectSelectedSection("Notes");
          if (layout === "mobile") {
            await sectionTrigger.click();
            await expect(
              sectionPicker.getByRole("button", { name: "Notes", exact: true }),
            ).toHaveAttribute("aria-current", "page");
            await expect(
              sectionPicker.getByRole("button", {
                name: "Overview",
                exact: true,
              }),
            ).not.toHaveAttribute("aria-current", "page");
            await page.keyboard.press("Escape");
            await expect(sectionPicker).toBeHidden();
          }
          await expect(
            page.getByRole(layout === "mobile" ? "button" : "heading", {
              name: layout === "mobile" ? /^Threads/ : "Discussions",
              exact: true,
            }),
          ).toBeVisible();
        });

        await test.step("Switch sections without breadcrumb navigation", async () => {
          await expect(
            page.getByRole("navigation", { name: "breadcrumb" }),
          ).toHaveCount(0);
          await chooseSection("Overview");
          await expect(page).toHaveURL(
            (url) =>
              url.pathname.endsWith("/updates") &&
              url.searchParams.get("selectedEncounter") === pastEncounterId,
          );
          await chooseSection("Notes");
          await expect(page).toHaveURL(
            (url) =>
              url.pathname.endsWith("/notes") &&
              url.searchParams.get("selectedEncounter") === pastEncounterId,
          );
          await expect(historicalContext).toBeVisible();
          if (layout === "mobile") {
            await page.goBack();
            await expect(page).toHaveURL(
              (url) =>
                url.pathname.endsWith("/updates") &&
                url.searchParams.get("selectedEncounter") === pastEncounterId,
            );
            await expectSelectedSection("Overview");
            await chooseSection("Notes");
            await expect(page).toHaveURL(
              (url) =>
                url.pathname.endsWith("/notes") &&
                url.searchParams.get("selectedEncounter") === pastEncounterId,
            );
          }
        });

        await test.step("Return to the current encounter while staying on Notes", async () => {
          await returnToCurrent.click();
          await expect(page).toHaveURL(
            (url) =>
              url.pathname.endsWith(`/encounter/${primaryEncounterId}/notes`) &&
              !url.searchParams.has("selectedEncounter"),
          );
          await expectSelectedSection("Notes");
          await expect(historicalContext).toBeHidden();
          await expect(returnToCurrent).toBeHidden();
          await expect(updateEncounter).toBeVisible();
        });

        await test.step("Fall back to the patient when the encounter was opened directly", async () => {
          // Every page in this test so far belongs to the encounter, so Back
          // skips the sections and historical encounter visited above.
          await page.getByRole("button", { name: "Back", exact: true }).click();
          await expect(page).toHaveURL(
            (url) =>
              url.pathname ===
              `/facility/${getFacilityId()}/patient/${patientId}`,
          );
          await expect(page.locator("[data-cui-app-header]")).toBeVisible();
        });
      });

      test("keeps an exit when the encounter fails to load", async ({
        page,
      }) => {
        const patientPath = `/facility/${getFacilityId()}/patient/${patientId}`;
        await page.route(
          (url) => url.pathname === `/api/v1/encounter/${primaryEncounterId}/`,
          (route) =>
            route.fulfill({ status: 500, json: { detail: "Server error" } }),
        );
        await page.goto(
          `${patientPath}/encounter/${primaryEncounterId}/updates`,
        );
        // On a phone the failure's toast covers Back, and stays while the
        // pointer is over it, so let it close first.
        await expect(
          page.locator('li[data-sonner-toast][data-type="error"]').first(),
        ).toBeVisible();
        await page.mouse.move(0, (page.viewportSize()?.height ?? 900) - 1);
        await expect(page.locator("li[data-sonner-toast]")).toHaveCount(0);
        // No sidebar or header on this route, so Back is the only way out.
        await page.getByRole("button", { name: "Back", exact: true }).click();
        await expect(page).toHaveURL((url) => url.pathname === patientPath);
      });

      test("shows appointment actions below the patient header and clears them after navigation", async ({
        page,
      }) => {
        const facilityId = getFacilityId();
        const appointmentId = faker.string.uuid();
        const resourceId = faker.string.uuid();
        const tokenId = faker.string.uuid();
        const queueId = faker.string.uuid();
        const writes: Request[] = [];
        let batchResponse = Promise.resolve();
        let releaseBatchResponse: (() => void) | undefined;
        let facilityName = "";
        const planned = layout === "desktop";
        const encounterPath = `/api/v1/encounter/${primaryEncounterId}/`;

        // Headless Chromium has no camera, so Scan QR's scanner fails and
        // toasts "Camera permission denied" at an unpredictable moment. At
        // phone widths that toast covers the Back button clicked below.
        // Keep the camera starting instead: the scan step only checks that
        // the dialog opens.
        await page.addInitScript(() => {
          navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
        });
        await page.route(
          (url) => url.pathname === encounterPath,
          async (route) => {
            if (route.request().method() !== "GET") {
              writes.push(route.request());
              // Capture the frontend write boundary without changing clinical data.
              // encounterStart.spec and encounterComplete.spec check the real
              // outcome of these actions against the backend.
              await route.fulfill({ json: {} });
              return;
            }
            const response = await route.fetch();
            const encounter: EncounterRead = await response.json();
            facilityName = encounter.facility.name;
            const appointment: AppointmentRead = {
              id: appointmentId,
              facility: encounter.facility,
              patient: encounter.patient,
              resource_type: "practitioner" as SchedulableResourceType,
              resource: { ...encounter.created_by, id: resourceId },
              status: "in_consultation" as AppointmentStatus,
              note: "Header action boundary fixture",
              tags: [],
              booked_on: "2026-09-27T10:00:00Z",
              booked_by: encounter.created_by,
              created_by: encounter.created_by,
              updated_by: encounter.created_by,
              modified_date: "2026-09-27T10:00:00Z",
              token_slot: {
                id: faker.string.uuid(),
                start_datetime: "2026-09-27T10:00:00Z",
                end_datetime: "2026-09-27T10:30:00Z",
                allocated: 1,
                availability: {
                  name: faker.word.words(2),
                  tokens_per_slot: 1,
                  schedule: {
                    id: faker.string.uuid(),
                    name: faker.word.words(2),
                  },
                },
              },
              token: planned
                ? null
                : {
                    id: tokenId,
                    number: 7,
                    note: "Token fixture",
                    status: "IN_PROGRESS" as TokenStatus,
                    category: {
                      id: faker.string.uuid(),
                      name: faker.word.words(2),
                      shorthand: "OP",
                      default: true,
                      resource_type: "practitioner" as SchedulableResourceType,
                    },
                    queue: {
                      id: queueId,
                      name: faker.word.words(2),
                      date: "2026-09-27",
                      is_primary: true,
                      system_generated: false,
                    },
                  },
            };
            await route.fulfill({
              response,
              json: {
                ...encounter,
                encounter_class: "amb",
                status: planned ? "planned" : "in_progress",
                period: { start: "2026-09-27T10:00:00Z" },
                appointment,
              },
            });
          },
        );
        await page.route("**/api/v1/batch_requests/", async (route) => {
          writes.push(route.request());
          await batchResponse;
          await route.fulfill({ json: { results: [] } });
        });

        await page.goto(
          `/facility/${facilityId}/patient/${patientId}/encounter/${primaryEncounterId}/updates`,
        );
        const bar = page.locator('[data-cy="encounter-appointment-bar"]');
        const appointmentGroup = bar.getByRole("group", {
          name: "Appointment",
          exact: true,
        });
        await expect(appointmentGroup).toBeVisible();
        await expect(
          page.getByRole("group", { name: "Appointment", exact: true }),
        ).toHaveCount(1);
        await expect(page.locator("[data-cui-app-header]")).toHaveCount(0);
        const actionSurface =
          layout === "mobile"
            ? page.getByRole("menu", {
                name: "Encounter Actions",
                exact: true,
              })
            : bar;
        if (layout === "mobile") {
          await test.step("Keep the mobile appointment bar on one line", async () => {
            for (const mobileWidth of [390, 320]) {
              await page.setViewportSize({ width: mobileWidth, height: 900 });
              await expect
                .poll(() =>
                  bar.evaluate(
                    (element) => element.getBoundingClientRect().height,
                  ),
                )
                .toBeLessThanOrEqual(64);
              await expect
                .poll(() =>
                  bar.getByRole("button").evaluateAll((buttons) => {
                    const centers = buttons.map((button) => {
                      const { y, height } = button.getBoundingClientRect();
                      return y + height / 2;
                    });
                    return centers.length
                      ? Math.max(...centers) - Math.min(...centers)
                      : Infinity;
                  }),
                )
                .toBeLessThanOrEqual(4);
            }
          });

          await bar
            .getByRole("button", { name: "More Actions", exact: true })
            .click();
          await expect(actionSurface).toBeVisible();
        }
        await expect(
          actionSurface.getByRole(layout === "mobile" ? "menuitem" : "link", {
            name: planned ? "View Appointment" : "View Appointment OP-007",
            exact: true,
          }),
        ).toHaveAttribute(
          "href",
          `/facility/${facilityId}/patient/${patientId}/appointments/${appointmentId}`,
        );
        if (!planned) {
          await expect(
            actionSurface.getByRole(layout === "mobile" ? "menuitem" : "link", {
              name: "Queue board",
              exact: true,
            }),
          ).toHaveAttribute(
            "href",
            `/facility/${facilityId}/practitioner/${resourceId}/queues/${queueId}`,
          );
        }
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            ),
          )
          .toBeLessThanOrEqual(0);

        if (layout === "mobile") {
          await page.keyboard.press("Escape");
          await expect(actionSurface).toBeHidden();
        }

        await test.step("Activate the Scan control with Enter", async () => {
          await bar
            .getByRole("button", { name: "Scan QR", exact: true })
            .focus();
          await page.keyboard.press("Enter");
          const scanDialog = page.getByRole("dialog", {
            name: "Scan Patient QR Code",
          });
          await expect(scanDialog).toBeVisible();
          expect(writes).toHaveLength(0);
          // The dialog takes focus a frame after it shows. An Escape before
          // then still targets Scan QR, and the global Escape shortcut
          // swallows it (useKeyboardShortcuts looks for an open overlay by
          // data-state="open", which Base UI dialogs do not set), so press it
          // once the dialog has focus, as a keyboard user would.
          await expect(scanDialog.locator(":focus")).toHaveCount(1);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toBeHidden();
        });

        await test.step("Send the appointment bar action to the intended request boundary", async () => {
          if (layout === "mobile") {
            await bar
              .getByRole("button", { name: "More Actions", exact: true })
              .focus();
            await page.keyboard.press("Enter");
            await expect(actionSurface).toBeVisible();
          }
          if (!planned) {
            await expect(
              actionSurface.getByRole("menuitem", {
                name: /^Close Appointment/,
              }),
            ).toBeVisible();
          }
          const action = actionSurface.getByRole(
            layout === "mobile" ? "menuitem" : "button",
            {
              name: planned ? "Start Encounter" : "Complete",
              exact: true,
            },
          );
          if (layout === "mobile") {
            batchResponse = new Promise<void>((resolve) => {
              releaseBatchResponse = resolve;
            });
          }
          try {
            await action.focus();
            await page.keyboard.press("Enter");
            await expect.poll(() => writes.length).toBe(1);
            if (layout === "mobile") {
              await expect(actionSurface).toBeHidden();
              await bar
                .getByRole("button", { name: "More Actions", exact: true })
                .focus();
              await page.keyboard.press("Enter");
              await expect(actionSurface).toBeVisible();
              await expect(action).toBeDisabled();
              await page.keyboard.press("Escape");
              await expect(actionSurface).toBeHidden();
              await bar
                .getByRole("button", { name: "More Actions", exact: true })
                .focus();
              await page.keyboard.press("Enter");
              await expect(actionSurface).toBeVisible();
              await expect(action).toBeDisabled();
            }
          } finally {
            releaseBatchResponse?.();
          }
          await expect(action).toBeEnabled();
          const request = writes[0];
          if (planned) {
            expect(new URL(request.url()).pathname).toBe(encounterPath);
            expect(request.method()).toBe("PUT");
            expect(request.postDataJSON()).toMatchObject({
              id: primaryEncounterId,
              status: "in_progress",
              encounter_class: "amb",
            });
          } else {
            expect(new URL(request.url()).pathname).toBe(
              "/api/v1/batch_requests/",
            );
            expect(request.method()).toBe("POST");
            const requests = request.postDataJSON().requests;
            expect(requests).toHaveLength(3);
            expect(requests).toEqual(
              expect.arrayContaining([
                expect.objectContaining({
                  url: encounterPath,
                  method: "PUT",
                  body: expect.objectContaining({ status: "completed" }),
                }),
                expect.objectContaining({
                  url: `/api/v1/facility/${facilityId}/appointments/${appointmentId}/`,
                  method: "PUT",
                  body: {
                    status: "fulfilled",
                    note: "Header action boundary fixture",
                  },
                }),
                expect.objectContaining({
                  url: `/api/v1/facility/${facilityId}/token/queue/${queueId}/token/${tokenId}/`,
                  method: "PUT",
                  body: expect.objectContaining({
                    status: "FULFILLED",
                    sub_queue: null,
                    note: "Token fixture",
                  }),
                }),
              ]),
            );
          }
        });

        await test.step("Open the appointments board and restore the app header", async () => {
          const list = actionSurface.getByRole(
            layout === "mobile" ? "menuitem" : "link",
            {
              name: "Appointments board",
              exact: true,
            },
          );
          await expect(list).toHaveAttribute(
            "href",
            `/facility/${facilityId}/appointments?practitioners=${resourceId}&date_from=2026-09-27&date_to=2026-09-27`,
          );
          await list.focus();
          await page.keyboard.press("Enter");
          await expect(page).toHaveURL(
            (url) => url.pathname === `/facility/${facilityId}/appointments`,
          );
          await expect(
            page.getByRole("group", { name: "Appointment", exact: true }),
          ).toHaveCount(0);
          await expect(bar).toHaveCount(0);
          await expect(
            page
              .locator("[data-cui-app-header]")
              .getByText(facilityName, { exact: true }),
          ).toBeVisible();
        });

        await test.step("Return to the appointments board with the back button", async () => {
          // Leaving mid-request would cancel the mocked encounter refetch.
          const refetched = page.waitForResponse(
            (response) => new URL(response.url()).pathname === encounterPath,
          );
          // Push the encounter from the filtered board. Browser Back would
          // put the board ahead of us in history, not behind us.
          await navigateInApp(
            page,
            `/facility/${facilityId}/patient/${patientId}/encounter/${primaryEncounterId}/updates`,
          );
          await refetched;
          await expect(bar).toBeVisible();
          await page.getByRole("button", { name: "Back", exact: true }).click();
          await expect(page).toHaveURL(
            (url) =>
              url.pathname === `/facility/${facilityId}/appointments` &&
              url.searchParams.get("practitioners") === resourceId,
          );
        });
      });
    });
  }
});

test.describe("Encounter History", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  /**
   * A patient with four encounters at this facility, oldest first: one
   * completed last year, a cancelled one, another open one and the current
   * one.
   */
  async function createEncounterHistory() {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Past Visits");
    const lastYear = new Date().getFullYear() - 1;
    const completedId = await createTestEncounter(facilityId, patientId, {
      status: "completed",
      encounterClass: "imp",
      period: {
        start: `${lastYear}-06-10T09:00:00.000Z`,
        end: `${lastYear}-06-12T09:00:00.000Z`,
      },
    });
    await createTestEncounter(facilityId, patientId, {
      status: "cancelled",
      encounterClass: "emer",
    });
    const otherOpenId = await createTestEncounter(facilityId, patientId);
    const currentId = await createTestEncounter(facilityId, patientId, {
      encounterClass: "vr",
    });
    return {
      facilityId,
      patientId,
      lastYear,
      completedId,
      otherOpenId,
      currentId,
      encounterUrl: (id: string) =>
        `/facility/${facilityId}/patient/${patientId}/encounter/${id}/updates`,
    };
  }

  /** The next page of Encounter History's list. */
  const historyListRequest = (page: Page) =>
    page.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        url.pathname === "/api/v1/encounter/" &&
        url.searchParams.get("limit") === "14"
      );
    });
  const historyTrigger = (page: Page) =>
    page.getByRole("button", { name: /^Encounter History(\s*\d+)?$/ });
  const historyPanel = (page: Page) =>
    page.getByRole("dialog", { name: "Encounter History", exact: true });
  /**
   * The cards under Other Encounters. Each card is a toggle button; the
   * chosen encounter's is pressed. (A role query with `pressed: false` would
   * also match the plain Filter button.) Each card renders twice, for wide
   * and narrow screens; only one shows.
   */
  const otherEncounterCards = (page: Page) =>
    historyPanel(page)
      .locator('button[aria-pressed="false"]')
      .filter({ visible: true });
  const chosenEncounterCard = (page: Page) =>
    historyPanel(page)
      .getByRole("button", { pressed: true })
      .filter({ visible: true });

  test("groups the other encounters by year, filters them and shows the picked one read-only", async ({
    page,
  }) => {
    const history = await createEncounterHistory();
    const thisYear = String(history.lastYear + 1);
    await page.goto(history.encounterUrl(history.currentId));

    await test.step("The list has the chosen encounter and the others by year", async () => {
      await expect(historyTrigger(page)).toContainText("4");
      const listRequest = historyListRequest(page);
      await historyTrigger(page).click();
      // An open encounter lists the patient's encounters at every facility.
      const params = new URL((await listRequest).url()).searchParams;
      expect(params.get("patient")).toBe(history.patientId);
      expect(params.has("facility")).toBe(false);

      const panel = historyPanel(page);
      await expect(
        panel.getByRole("heading", { name: "Chosen Encounter" }),
      ).toBeVisible();
      await expect(
        panel.getByRole("heading", { name: "Other Encounters" }),
      ).toBeVisible();
      await expect(chosenEncounterCard(page)).toContainText("Virtual");
      await expect(otherEncounterCards(page)).toHaveCount(3);
      await expect(panel.getByText(thisYear, { exact: true })).toBeVisible();
      await expect(
        panel.getByText(String(history.lastYear), { exact: true }),
      ).toBeVisible();
      await expect(
        otherEncounterCards(page).filter({ hasText: "Emergency" }),
      ).toContainText("Cancelled");
      await expect(
        otherEncounterCards(page).filter({ hasText: "Inpatient" }),
      ).toContainText("Completed");
    });

    await test.step("The picked open encounter is read-only", async () => {
      await otherEncounterCards(page).filter({ hasText: "Ambulatory" }).click();
      await expect(historyPanel(page)).toBeHidden();
      await expect(page).toHaveURL(
        (url) =>
          url.searchParams.get("selectedEncounter") === history.otherOpenId,
      );
      const encounterBar = page.getByRole("region", {
        name: "Encounter",
        exact: true,
      });
      await expect(
        encounterBar.getByText("Viewing another encounter", { exact: true }),
      ).toBeVisible();
      await expect(
        encounterBar.getByRole("button", { name: /^Status History:/ }),
      ).toHaveAccessibleName("Status History: In Progress");
      await expect(
        encounterBar.getByRole("link", { name: "Edit encounter" }),
      ).toHaveCount(0);
      for (const name of ["Complete", "Start Encounter"]) {
        await expect(
          encounterBar.getByRole("button", { name, exact: true }),
        ).toHaveCount(0);
      }
      await expect(
        page.getByRole("tab", { name: "Details", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", { name: "Actions", exact: true }),
      ).toHaveCount(0);
      await page
        .getByRole("button", { name: "Encounter Actions", exact: true })
        .click();
      const actions = page
        .getByRole("dialog")
        .getByRole("group", { name: /^(Encounter Actions|Actions)$/ });
      await expect(
        actions.getByRole("option", { name: /^Location History/ }),
      ).toBeVisible();
      for (const name of ["Update Encounter Details", "Mark as Completed"]) {
        await expect(
          actions.getByRole("option", { name: new RegExp(`^${name}`) }),
        ).toHaveCount(0);
      }
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "Back to current encounter" })
        .click();
      await expect(
        encounterBar.getByRole("link", { name: "Edit encounter" }),
      ).toBeVisible();
    });

    await test.step("Status Completed narrows the list", async () => {
      await historyTrigger(page).click();
      const panel = historyPanel(page);
      await expect(otherEncounterCards(page)).toHaveCount(3);
      await panel.getByRole("button", { name: /^filter$/i }).click();
      await page.getByRole("option", { name: /^status$/i }).click();
      await page.getByRole("option", { name: /^completed$/i }).click();
      // The menu closes on the pick and the new Status filter then opens its
      // own value list. Leave that list open: an Escape pressed between the
      // two closes Encounter History instead.
      await expect(panel).toBeVisible();
      await expect(otherEncounterCards(page)).toHaveCount(1);
      await expect(otherEncounterCards(page)).toContainText("Inpatient");
      await expect(otherEncounterCards(page)).toContainText("Completed");
      await expect(panel.getByText(thisYear, { exact: true })).toHaveCount(0);
      // The chosen encounter stays listed above the filters.
      await expect(chosenEncounterCard(page)).toHaveCount(1);
    });
  });

  test("a completed encounter lists only the encounters at this facility", async ({
    page,
  }) => {
    const history = await createEncounterHistory();
    await page.goto(history.encounterUrl(history.completedId));

    await expect(historyTrigger(page)).toContainText("4");
    const listRequest = historyListRequest(page);
    await historyTrigger(page).click();
    // Scoped to this facility, through the encounters the user can list.
    const params = new URL((await listRequest).url()).searchParams;
    expect(params.get("facility")).toBe(history.facilityId);
    expect(params.get("patient_filter")).toBe(history.patientId);
    expect(params.has("patient")).toBe(false);
    await expect(chosenEncounterCard(page)).toContainText("Completed");
    await expect(otherEncounterCards(page)).toHaveCount(3);
  });
});

test.describe("Encounter tab links", () => {
  // A staff user sees the clinical tabs through the patient's permissions,
  // which load apart from the encounter's.
  test.use({ storageState: "tests/.auth/staff.json" });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
  });

  test("a link to a clinical tab stays on it when the patient loads last", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    let releasePatient!: () => void;
    const patientHeld = new Promise<void>((resolve) => {
      releasePatient = resolve;
    });
    await page.route(`**/api/v1/patient/${patientId}/?*`, async (route) => {
      await patientHeld;
      await route.continue();
    });
    const loaded = (path: string) =>
      page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          new URL(response.url()).pathname === path,
      );
    const encounterAndWorkspaces = Promise.all([
      loaded(`/api/v1/encounter/${encounterId}/`),
      loaded("/api/v1/workspace/get_user_default_attributes/"),
      loaded("/api/v1/workspace/"),
    ]);

    try {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/medicines`,
      );

      await test.step("While the patient loads, the page stays on the tab", async () => {
        await encounterAndWorkspaces;
        // Let the page render what those responses changed.
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => setTimeout(resolve, 0)),
            ),
        );
        await expect(page).toHaveURL(/\/encounter\/[^/]+\/medicines$/);
      });

      await test.step("Once the patient loads, the Medications tab opens", async () => {
        releasePatient();
        await expect(
          page.getByRole("tab", { name: "Medications" }),
        ).toHaveAttribute("aria-selected", "true");
        await expect(page).toHaveURL(/\/encounter\/[^/]+\/medicines$/);
      });
    } finally {
      // The route handler waits for this; a failed check must not leave it
      // waiting until the test times out.
      releasePatient();
    }
  });
});
