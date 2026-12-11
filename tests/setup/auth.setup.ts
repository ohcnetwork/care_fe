import { expect, test as setup } from "@playwright/test";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";

import type { WorkspaceUserDefaultAttributes } from "@/types/workspace/workspace";

const authFile = "tests/.auth/user.json";

setup("authenticate", async ({ page }) => {
  // Navigate to login page
  await page.goto("/login");

  // Fill in credentials
  // These should match the credentials from your local backend setup
  await page.getByRole("textbox", { name: /username/i }).fill("admin");
  await page.getByLabel(/^password$/i).fill("admin");

  // Click login button
  await page.getByRole("button", { name: /^sign in$/i }).click();

  // Wait for successful login - adjust based on your app's behavior
  // This could be checking for a redirect, a user menu, etc.
  await page.waitForURL(/(?!.*login)/, { timeout: 15000 });

  // Verify we're logged in by checking for user-specific elements
  // Adjust this selector based on your application
  await expect(
    page.getByRole("heading", {
      name: /^Good (Morning|Afternoon|Evening), .+/,
    }),
  ).toBeVisible();

  // Save signed-in state to 'authFile'
  await page.context().storageState({ path: authFile });

  // Specs expect encounters to open on the standard screens. The fixtures can
  // save a workspace choice for admin, so clear it: the API can't delete a
  // choice, and an empty value restores the standard screens.
  const headers = getApiHeaders();
  const defaults = await page.request.get(
    `${getApiUrl()}/api/v1/workspace/get_user_default_attributes/`,
    { headers },
  );
  expect(defaults.ok(), await defaults.text()).toBe(true);
  const { results } = (await defaults.json()) as {
    results: WorkspaceUserDefaultAttributes[];
  };
  for (const { attribute, value, workspace } of results) {
    if (!value) continue;
    const cleared = await page.request.post(
      `${getApiUrl()}/api/v1/workspace/${workspace.id}/set_default_attributes/`,
      { headers, data: { attribute, value: "" } },
    );
    expect(cleared.ok(), await cleared.text()).toBe(true);
  }
});
