import { expect, test } from "@playwright/test";
import { facilityRootOrganizationId } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import {
  createFacilityValueSet,
  facilityValueSetOrganizationNames,
  listFacilityValueSets,
  shareFacilityValueSet,
} from "tests/helper/valueSet";
import { getFacilityId } from "tests/support/facilityId";

import {
  noValueSetsFound,
  saveButton,
  searchValueSets,
  uniqueValueSet,
  valuesetsPath,
} from "./valuesetFacilityUi";

/**
 * Who can see a facility value set. Readers see it only once it is shared
 * with one of their departments (here, the root organization
 * "Administration"). Holders of Can Create/Update ValueSets in the root
 * organization (the Facility Admin role) see every value set of the
 * facility: the backend lists them (care
 * `security/authorization/valueset.py`, `get_filtered_valuesets`).
 */
test.describe("Facility value set visibility", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test.describe("as a facility admin", () => {
    test.use({ storageState: "tests/.auth/facilityAdmin.json" });

    test("a facility admin's new value set opens its edit page and is listed before it is shared", async ({
      page,
    }) => {
      // The v3.1 doc says the creator lands on "Not Found" until the value
      // set is shared. Root-organization writers can see unshared facility
      // value sets, so the editor opens with Departments with access.
      const { name, slug } = uniqueValueSet("E2E Admin VS");

      await test.step("Create ValueSet is offered and saves", async () => {
        await page.goto(valuesetsPath(facilityId));
        await page.getByRole("link", { name: "Create ValueSet" }).click();
        await expect(page).toHaveURL(`${valuesetsPath(facilityId)}/create`);
        await page.getByRole("textbox", { name: "Name *" }).fill(name);
        await page.getByRole("textbox", { name: "Slug *" }).fill(slug);
        const created = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/api/v1/valueset/" &&
            response.request().method() === "POST",
        );
        await saveButton(page).click();
        expect((await created).ok()).toBe(true);
        await expectToast(page, "ValueSet created successfully");
      });

      await test.step("The edit page opens, ready for departments", async () => {
        await expect(page).toHaveURL(
          new RegExp(`${valuesetsPath(facilityId)}/[0-9a-f-]+/edit$`),
        );
        await expect(
          page.getByRole("heading", { name: "Edit ValueSet" }),
        ).toBeVisible();
        await expect(page.getByRole("textbox", { name: "Name *" })).toHaveValue(
          name,
        );
        await expect(page.getByText("Departments with access")).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Select Department" }),
        ).toBeVisible();
        await expect(page.getByText("Not Found")).toHaveCount(0);
      });

      await test.step("It is listed under This facility with Edit, though shared with no department", async () => {
        await page.goto(valuesetsPath(facilityId));
        const row = await searchValueSets(page, name);
        await expect(row).toHaveCount(1);
        await expect(row.getByRole("link", { name: "Edit" })).toBeVisible();
        const saved = (await listFacilityValueSets(facilityId)).find(
          (valueset) => valueset.slug === slug,
        );
        expect(saved).toBeDefined();
        expect(await facilityValueSetOrganizationNames(saved!.id)).toEqual([]);
      });
    });
  });

  for (const role of ["nurse", "staff"] as const) {
    test.describe(`as ${role}`, () => {
      test.use({ storageState: `tests/.auth/${role}.json` });

      test(`${role} gets no Create ValueSet and no Customize`, async ({
        page,
      }) => {
        await test.step("The facility list offers no Create ValueSet", async () => {
          await page.goto(valuesetsPath(facilityId));
          await expect(
            page.getByRole("heading", { name: "ValueSets", level: 1 }),
          ).toBeVisible();
          await expect(
            page.getByRole("tab", { name: "This facility" }),
          ).toHaveAttribute("aria-selected", "true");
          await expect(
            page.getByRole("link", { name: "Create ValueSet" }),
          ).toHaveCount(0);
        });

        await test.step("The shared catalogue offers Preview but no Customize", async () => {
          await page.getByRole("tab", { name: "Shared catalogue" }).click();
          const row = await searchValueSets(page, "Nutrients");
          await expect(row).toHaveCount(1);
          await expect(
            row.getByRole("button", { name: "Preview" }),
          ).toBeVisible();
          await expect(
            row.getByRole("link", { name: "Customize" }),
          ).toHaveCount(0);
        });
      });
    });
  }

  test.describe("as a nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("a nurse sees a facility value set only after it is shared with Administration", async ({
      page,
    }) => {
      const { name, slug } = uniqueValueSet("E2E Hidden VS");
      const id = await createFacilityValueSet({ facilityId, name, slug });

      await test.step("Unshared, it is missing from the list and its page is Not Found", async () => {
        await page.goto(valuesetsPath(facilityId));
        await searchValueSets(page, name);
        await expect(noValueSetsFound(page)).toBeVisible();

        const read = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === `/api/v1/valueset/${id}/` &&
            response.request().method() === "GET",
        );
        await page.goto(`${valuesetsPath(facilityId)}/${id}/edit`);
        expect((await read).status()).toBe(404);
        await expectToast(page, "Not Found");
        await expect(page.getByRole("textbox", { name: "Name *" })).toHaveValue(
          "",
        );
      });

      await test.step("Shared with Administration, it is listed with View", async () => {
        await shareFacilityValueSet(id, [
          await facilityRootOrganizationId(facilityId),
        ]);
        await page.goto(valuesetsPath(facilityId));
        const row = await searchValueSets(page, name);
        await expect(row).toHaveCount(1);
        await expect(row.getByRole("link", { name: "View" })).toBeVisible();
        await expect(row.getByRole("link", { name: "Edit" })).toHaveCount(0);
      });
    });
  });
});
