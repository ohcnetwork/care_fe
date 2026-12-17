import { expect, test } from "@playwright/test";
import { getApiUrl } from "tests/helper/utils";

// Not the staff user: userTheme.spec.ts checks its other preferences stay put.
const nurseStorageState = "tests/.auth/nurse.json";

test.describe("Save terms not in the list", () => {
  test.use({ storageState: nurseStorageState });

  let headers: Record<string, string>;

  const setPreference = async (enabled: boolean) => {
    const response = await fetch(
      `${getApiUrl()}/api/v1/users/set_preferences/`,
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          preference: "uncoded_entries",
          version: "0.0.1",
          value: { enabled },
        }),
      },
    );
    expect(response.status).toBe(201);
  };

  const savedPreference = async () => {
    const response = await fetch(
      `${getApiUrl()}/api/v1/users/getcurrentuser/`,
      { headers },
    );
    const user = (await response.json()) as {
      preferences: { uncoded_entries?: { enabled?: boolean } };
    };
    return user.preferences.uncoded_entries?.enabled ?? false;
  };

  test.beforeEach(async ({ context }) => {
    const token = (await context.storageState()).origins
      .flatMap((origin) => origin.localStorage)
      .find((item) => item.name === "care_access_token")?.value;
    if (!token) throw new Error("Nurse storage state has no access token");
    headers = { Authorization: `Bearer ${token}` };
    await setPreference(false);
  });

  test.afterEach(async () => {
    await setPreference(false);
  });

  test("is off until the user turns it on in their preferences", async ({
    page,
  }) => {
    const toggle = page.getByRole("switch", {
      name: "Save terms not in the list",
    });

    await test.step("Off by default", async () => {
      await page.goto("/users/care-nurse/preferences");
      await expect(toggle).not.toBeChecked();
    });

    await test.step("Turned on, it is saved to the account", async () => {
      await toggle.click();
      await expect(toggle).toBeChecked();
      await expect.poll(savedPreference).toBe(true);
    });

    await test.step("Stays on after a reload", async () => {
      await page.reload();
      await expect(toggle).toBeChecked();
    });
  });
});
