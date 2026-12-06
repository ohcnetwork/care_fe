import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createResourceRequest,
  currentUserName,
  detailCard,
  detailValue,
  facilityPicker,
  fieldMessage,
  formField,
  pickCareFacility,
  pickFormOption,
  resourceCard,
  resourcePaths,
} from "./resourceSetup";

test.use({ storageState: "tests/.auth/user.json" });

// Create, view and update resource requests
// (flows/facility/resource-request/create-resource-request.mdx,
// view-resource-requests.mdx, update-resource-request-status.mdx). Creating
// from the patient's Requests tab is in
// tests/facility/patient/patientDetails/request/requestCreate.spec.ts.

const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name, exact: true });

async function searchByTitle(page: Page, title: string) {
  await page.getByPlaceholder("Search by resource title").fill(title);
  await expect
    .poll(() => new URL(page.url()).searchParams.get("title"))
    .toBe(title);
}

test.describe("Resource request lifecycle", () => {
  const facilityId = getFacilityId();
  const paths = resourcePaths(facilityId);

  test("creates an emergency request and finds it in the lists", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    const careFacility = await createFacility(request, {
      name: `E2E Care Support ${suffix}`,
      isPublic: true,
    });
    const origin = await apiRequest<{ name: string }>(
      `/api/v1/facility/${facilityId}/`,
    );
    const title = `Oxygen cylinders ${suffix}`;
    const reason = `Running low on oxygen ${suffix}`;
    const contactName = faker.person.fullName();
    const phone = `9${faker.string.numeric(9)}`;
    let requestId = "";

    await test.step("Fill and submit the form", async () => {
      await page.goto(paths.new);
      await expect(
        page.getByRole("heading", { name: "Create Request" }),
      ).toBeVisible();
      await expect(formField(page, /^Status/).getByRole("combobox")).toHaveText(
        "Pending",
      );
      await pickCareFacility(page, careFacility.name);
      await formField(page, "Is this an Emergency?")
        .getByRole("radio", { name: "Yes" })
        .click();
      await pickFormOption(page, /^Category/, "Medicines");
      await page.getByRole("textbox", { name: /^Request Title/ }).fill(title);
      await page
        .getByRole("textbox", { name: /^Reason for Request/ })
        .fill(reason);
      await page
        .getByRole("textbox", { name: /^Name of Contact Person at Facility/ })
        .fill(contactName);
      await page
        .getByRole("textbox", { name: /^Contact Person Number/ })
        .fill(phone);
      await page.getByRole("button", { name: "Submit" }).click();
      await expectToast(page, "Request created successfully");
      await expect(page).toHaveURL(
        new RegExp(`/facility/${facilityId}/resource/[0-9a-f-]{36}$`),
      );
      requestId = new URL(page.url()).pathname.split("/").at(-1)!;
    });

    await test.step("Request Details shows what was entered", async () => {
      await expect(page.getByText(title, { exact: true })).toBeVisible();
      await expect(page.getByText("Emergency", { exact: true })).toBeVisible();
      await expect(detailValue(page, "Status")).toContainText("Pending");
      await expect(detailValue(page, "Category")).toContainText("Medicines");
      await expect(
        detailValue(page, "Name of Contact Person at Facility"),
      ).toContainText(contactName);
      await expect(
        page.getByRole("link", { name: `+91${phone}` }),
      ).toHaveAttribute("href", `tel:+91${phone}`);
      await expect(
        page.locator(`a[href="https://wa.me/91${phone}"]`),
      ).toBeVisible();
      await expect(page.getByText(reason, { exact: true })).toBeVisible();
      await expect(page.getByText("Linked Patient Details")).toHaveCount(0);
      await expect(
        detailCard(page, "Current facility").getByText(origin.name),
      ).toBeVisible();
      await expect(
        detailCard(page, "Facility assigned").getByText(careFacility.name),
      ).toBeVisible();
      await expect(detailValue(page, "Created By")).toContainText(
        await currentUserName(),
      );
      await expect(
        page.getByRole("link", { name: "Request Letter" }),
      ).toHaveAttribute("href", paths.print(requestId));
      await expect(
        page.getByRole("link", { name: "Update Status" }),
      ).toHaveAttribute("href", paths.update(requestId));
    });

    await test.step("Outgoing, Active, Pending lists it; search finds it", async () => {
      await page.goto(paths.list());
      await expect(tab(page, "Outgoing")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(tab(page, "Active")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(tab(page, "Pending")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await searchByTitle(page, title);
      const card = resourceCard(page, title);
      await expect(card).toHaveCount(1);
      await expect(card).toContainText(reason);
      await expect(card.getByText("Emergency", { exact: true })).toBeVisible();
      await expect(card.getByText("Medicines", { exact: true })).toBeVisible();
      await expect(card).toContainText(origin.name);
      await expect(card).toContainText(careFacility.name);
      await expect(
        card.getByRole("link", { name: "View Details" }),
      ).toHaveAttribute("href", paths.details(requestId));

      await searchByTitle(page, `No such request ${suffix}`);
      await expect(page.getByText("No resources found")).toBeVisible();
      await expect(resourceCard(page, title)).toHaveCount(0);
    });

    await test.step("The Facility for Care Support lists it under Incoming", async () => {
      await page.goto(
        resourcePaths(careFacility.id).list({ incoming: "true", title }),
      );
      await expect(tab(page, "Incoming")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(resourceCard(page, title)).toBeVisible();
    });
  });

  test("validates facility, category and phone; Fill My Details fills the name", async ({
    page,
  }) => {
    let posts = 0;
    page.on("request", (sent) => {
      if (
        sent.method() === "POST" &&
        new URL(sent.url()).pathname === "/api/v1/resource/"
      )
        posts += 1;
    });
    await page.goto(paths.new);

    await page.getByRole("button", { name: "Submit" }).click();
    await expect(fieldMessage(page, /^Facility for Care Support/)).toHaveText(
      "Required",
    );
    await expect(fieldMessage(page, /^Category/)).toHaveText("Required");
    await expect(fieldMessage(page, /^Contact Person Number/)).toHaveText(
      "This field is required",
    );

    await page
      .getByRole("textbox", { name: /^Contact Person Number/ })
      .fill("12345");
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(fieldMessage(page, /^Contact Person Number/)).toHaveText(
      "Entered phone number is not valid",
    );

    // The admin has no phone number, so only the name is filled.
    await page.getByRole("button", { name: "Fill My Details" }).click();
    await expect(
      page.getByRole("textbox", {
        name: /^Name of Contact Person at Facility/,
      }),
    ).toHaveValue(await currentUserName());
    await expect(
      fieldMessage(page, /^Name of Contact Person at Facility/),
    ).toHaveCount(0);
    expect(posts).toBe(0);
  });

  test("only public facilities are offered as the Facility for Care Support", async ({
    page,
    request,
  }) => {
    const prefix = `E2E Visibility ${faker.string.alphanumeric(8)}`;
    const publicFacility = await createFacility(request, {
      name: `${prefix} Public`,
      isPublic: true,
    });
    const privateFacility = await createFacility(request, {
      name: `${prefix} Private`,
      isPublic: false,
    });

    await page.goto(paths.new);
    await facilityPicker(page).click();
    await page
      .getByRole("combobox", { name: "Search option...", exact: true })
      .fill(prefix);
    await expect(
      page.getByRole("option", { name: publicFacility.name, exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("option")).toHaveCount(1);
    await expect(
      page.getByRole("option", { name: privateFacility.name }),
    ).toHaveCount(0);
  });

  test("approves then rejects a request and the list tab follows", async ({
    page,
  }) => {
    const created = await createResourceRequest({
      title: `Status request ${faker.string.alphanumeric(8)}`,
      category: "comfort_devices",
    });
    const status = formField(page, /^Status/).getByRole("combobox");

    await test.step("Update Status opens the form prefilled, Submit inactive", async () => {
      await page.goto(paths.details(created.id));
      await page.getByRole("link", { name: "Update Status" }).click();
      await expect(page).toHaveURL(paths.update(created.id));
      await expect(
        page.getByRole("heading", { name: "Update Resource Request" }),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: /^Request Title/ }),
      ).toHaveValue(created.title);
      await expect(status).toHaveText("Pending");
      await expect(page.getByRole("button", { name: "Submit" })).toBeDisabled();
    });

    await test.step("Approve it", async () => {
      await pickFormOption(page, /^Status/, "Approved");
      await page.getByRole("button", { name: "Submit" }).click();
      await expectToast(page, "Resource updated successfully");
      await expect(page).toHaveURL(paths.details(created.id));
      await expect(detailValue(page, "Status")).toContainText("Approved");
    });

    await test.step("The list shows it under Active, Approved", async () => {
      await page.goto(paths.list({ title: created.title }));
      await expect(resourceCard(page, created.title)).toHaveCount(0);
      await tab(page, "Approved").click();
      await expect(tab(page, "Active")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(resourceCard(page, created.title)).toBeVisible();
    });

    await test.step("Reject it", async () => {
      await page.goto(paths.update(created.id));
      await expect(status).toHaveText("Approved");
      await pickFormOption(page, /^Status/, "Rejected");
      await page.getByRole("button", { name: "Submit" }).click();
      await expectToast(page, "Resource updated successfully");
      await expect(detailValue(page, "Status")).toContainText("Rejected");
    });

    await test.step("The list shows it under Completed, Rejected", async () => {
      await page.goto(paths.list({ title: created.title }));
      await tab(page, "Completed").click();
      // Completed shows the completed statuses, with the Completed one first.
      await expect(page).toHaveURL(/[?&]status=completed(&|$)/);
      await expect(tab(page, "Pending")).toHaveCount(0);
      await expect(resourceCard(page, created.title)).toHaveCount(0);
      await tab(page, "Rejected").click();
      await expect(resourceCard(page, created.title)).toBeVisible();
    });
  });

  test.fixme(
    "the Update form shows the saved category",
    // Expected the saved category ("Comfort Devices"); actual the placeholder
    // "Choose the category": the form has no default category, so the Select
    // mounts uncontrolled (value undefined) and ignores the later form.reset
    // (src/components/Resource/ResourceForm.tsx:122-131, 396-418;
    // src/components/ui/select.tsx:57).
    async ({ page }) => {
      const created = await createResourceRequest({
        category: "comfort_devices",
      });
      await page.goto(paths.update(created.id));
      await expect(
        page.getByRole("textbox", { name: /^Request Title/ }),
      ).toHaveValue(created.title);
      await expect(
        formField(page, /^Category/).getByRole("combobox"),
      ).toHaveText("Comfort Devices");
    },
  );
});
