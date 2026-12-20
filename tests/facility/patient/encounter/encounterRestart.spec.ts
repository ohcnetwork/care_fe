import { expect, test } from "@playwright/test";
import { addHours } from "date-fns";
import {
  createLifecycleEncounter,
  editEncounterLink,
  encounterAction,
  encounterDates,
  getEncounter,
  openEncounter,
  openEncounterActions,
  sidePanelTab,
  statusBadge,
} from "tests/facility/patient/encounter/encounterLifecycle";
import { guardRoute } from "tests/helper/route";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Restart an encounter (flows/clinical/encounter/restart-encounter). The
// backend refuses a restart once ENCOUNTER_RESTART_TIME_LIMIT_HOURS have
// passed since the last change; the default limit is 0, so every restart is
// refused. The success path stubs the restart endpoint.

/** A completed encounter that started two hours ago and ended an hour ago. */
const createCompletedEncounter = () =>
  createLifecycleEncounter({
    status: "completed",
    start: addHours(new Date(), -2),
    end: addHours(new Date(), -1),
  });

// Stop route handlers before the page closes. "wait" would hang on a route a
// handler leaves unanswered on purpose, so errors after the test are ignored.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test.describe("Restart an encounter", () => {
  test("Restart Encounter is offered only for a completed encounter", async ({
    page,
  }) => {
    await test.step("A completed encounter offers it", async () => {
      await openEncounter(page, await createCompletedEncounter());
      const actions = await openEncounterActions(page);
      await expect(encounterAction(actions, "Restart Encounter")).toBeVisible();
      await page.keyboard.press("Escape");
    });

    for (const [status, label] of [
      ["cancelled", "Cancelled"],
      ["discontinued", "Discontinued"],
      ["entered_in_error", "Entered in error"],
    ] as const) {
      await test.step(`A ${label} encounter does not`, async () => {
        await openEncounter(page, await createLifecycleEncounter({ status }));
        await expect(statusBadge(page)).toHaveAccessibleName(
          `Status History: ${label}`,
        );
        const actions = await openEncounterActions(page);
        await expect(
          encounterAction(actions, "Location History"),
        ).toBeVisible();
        await expect(encounterAction(actions, "Restart Encounter")).toHaveCount(
          0,
        );
        await page.keyboard.press("Escape");
      });
    }

    await test.step("An open encounter does not", async () => {
      await openEncounter(page, await createLifecycleEncounter());
      const actions = await openEncounterActions(page);
      await expect(encounterAction(actions, "Mark as Completed")).toBeVisible();
      await expect(encounterAction(actions, "Restart Encounter")).toHaveCount(
        0,
      );
    });
  });

  test("the default time limit refuses the restart", async ({ page }) => {
    const encounter = await createCompletedEncounter();
    await openEncounter(page, encounter);

    const actions = await openEncounterActions(page);
    const restart = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
        `/api/v1/encounter/${encounter.encounterId}/restart/`,
    );
    await encounterAction(actions, "Restart Encounter").click();
    expect((await restart).status()).toBe(400);
    await expectToast(page, "Failed to restart encounter");
    await expectToast(page, "Encounter cannot be restarted after 0 hours");

    await expect(statusBadge(page)).toHaveAccessibleName(
      "Status History: Completed",
    );
    await expect(editEncounterLink(page)).toHaveCount(0);
    expect((await getEncounter(encounter.encounterId)).status).toBe(
      "completed",
    );
  });

  test("a permitted restart reopens the encounter on its Overview", async ({
    page,
  }) => {
    const encounter = await createCompletedEncounter();
    const encounterPath = `/api/v1/encounter/${encounter.encounterId}/`;
    // Stands in for a deployment that allows the restart: the endpoint
    // answers as the backend does (204), and the encounter reads back as the
    // backend leaves it, In Progress with its dates unchanged.
    let restarted = false;
    await page.route(
      (url) => url.pathname === `${encounterPath}restart/`,
      async (route) => {
        restarted = true;
        await route.fulfill({ status: 204, body: "" });
      },
    );
    await page.route(
      (url) => url.pathname === encounterPath,
      guardRoute(async (route) => {
        if (!restarted || route.request().method() !== "GET") {
          await route.fallback();
          return;
        }
        const response = await route.fetch();
        await route.fulfill({
          response,
          json: { ...(await response.json()), status: "in_progress" },
        });
      }),
    );

    await openEncounter(page, encounter, "notes");
    await expect(editEncounterLink(page)).toHaveCount(0);
    const actions = await openEncounterActions(page);
    await encounterAction(actions, "Restart Encounter").click();

    await expectToast(page, "Encounter restarted successfully");
    await expect(page).toHaveURL((url) => url.pathname.endsWith("/updates"));
    await expect(statusBadge(page)).toHaveAccessibleName(
      "Status History: In Progress",
    );
    // Only the status changes: the end date still shows.
    await expect(encounterDates(page)).not.toContainText("Ongoing");
    await expect(editEncounterLink(page)).toBeVisible();
    await expect(sidePanelTab(page, "Actions")).toBeVisible();
    expect(restarted).toBe(true);
  });
});
