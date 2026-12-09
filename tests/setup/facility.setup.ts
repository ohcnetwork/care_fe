import { test } from "@playwright/test";
import fs from "fs";

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

test("enter facility via UI and save facility id", async ({ page }) => {
  await page.goto("/");

  try {
    // The fixture assigns this administrator to the hospital with the patient charts.
    await page.getByRole("tab", { name: "Facilities" }).click();
    await page.getByRole("tabpanel").getByRole("link").click();
    await page.waitForURL(/\/facility\/([^/]+)\/overview$/);

    const id = page.url().match(/\/facility\/([^/]+)\/overview$/)?.[1];
    if (!id) {
      throw new Error("Could not extract facility ID from URL: " + page.url());
    }

    // Ensure the directory exists
    fs.mkdirSync("tests/.auth", { recursive: true });
    fs.writeFileSync(
      "tests/.auth/facilityMeta.json",
      JSON.stringify({ id }, null, 2),
    );

    console.log(`✅ Facility ID saved: ${id}`);
  } catch (error) {
    console.error("❌ Failed to set up facility:", error);
    throw error;
  }
});
