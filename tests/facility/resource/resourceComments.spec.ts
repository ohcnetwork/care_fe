import { faker } from "@faker-js/faker";
import { Page, expect, test } from "@playwright/test";
import {
  expectAndDismissToast,
  getCardByTitle,
  selectComboboxOption,
} from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Seeds a resource request through the UI and lands on its detail page.
 * Returns the request title so the detail page can be identified.
 */
async function createResourceRequest(page: Page, facilityId: string) {
  const title = `Resource ${faker.string.alphanumeric(6)}`;

  await page.goto(`/facility/${facilityId}/resource/new`);

  await selectComboboxOption(
    page.getByRole("combobox", { name: "Category" }),
    { name: "Medicines", exact: true },
  );
  await page.getByRole("textbox", { name: "Request Title *" }).fill(title);
  await page
    .getByRole("textbox", { name: "Reason for Request *" })
    .fill(faker.lorem.sentence());
  await selectComboboxOption(
    page.getByRole("combobox").filter({ hasText: "Start typing to search..." }),
  );
  await page
    .getByRole("textbox", { name: "Name of Contact Person at Facility *" })
    .fill(faker.person.fullName());
  await page
    .getByRole("textbox", { name: "Contact Person Number *" })
    .fill(`${faker.helpers.arrayElement([7, 8, 9])}${faker.string.numeric(9)}`);

  const createResponse = page.waitForResponse(
    (response) =>
      response.url().includes("/api/v1/resource/") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Submit" }).click();
  expect((await createResponse).status()).toBe(200);

  // The create form and the detail page both render "Request Details", so wait
  // for the detail page's own card title (the request title) instead.
  await expect(getCardByTitle(page, title)).toBeVisible();

  return title;
}

test.describe("Resource request comments", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("shows the empty state, blocks a whitespace-only comment and posts a comment", async ({
    page,
  }) => {
    const title = await createResourceRequest(page, facilityId);
    const commentsCard = getCardByTitle(page, "Comments");
    const commentBox = commentsCard.getByPlaceholder("Type your comment");
    const postButton = commentsCard.getByRole("button", {
      name: "Post Your Comment",
      exact: true,
    });

    await test.step("A new request has no comments", async () => {
      await expect(commentsCard).toBeVisible();
      await expect(commentsCard.getByText("No comments available")).toBeVisible();
    });

    await test.step("Post Your Comment is disabled while the box is empty or whitespace-only", async () => {
      await expect(commentBox).toHaveValue("");
      await expect(postButton).toBeDisabled();

      await commentBox.fill("   ");
      await expect(postButton).toBeDisabled();
      await expect(
        commentsCard.getByText("No comments available"),
      ).toBeVisible();
    });

    const comment = `Comment ${faker.string.alphanumeric(8)}`;

    await test.step("Posting a comment succeeds and the comment appears", async () => {
      await commentBox.fill(comment);
      await expect(postButton).toBeEnabled();

      const postResponse = page.waitForResponse(
        (response) =>
          response.url().includes("/comment/") &&
          response.request().method() === "POST",
      );
      await postButton.click();
      // The exact 2xx code for the comment POST is unverified, so assert ok().
      expect((await postResponse).ok()).toBe(true);

      await expectAndDismissToast(page, "Comment added successfully");
      await expect(commentBox).toHaveValue("");
      await expect(
        commentsCard.getByText("No comments available"),
      ).toBeHidden();

      const commentItem = commentsCard
        .locator("li")
        .filter({ hasText: comment });
      await expect(commentItem).toHaveCount(1);
      // The body goes through a Markdown renderer, so assert on the rendered
      // article rather than on the raw textarea value.
      await expect(commentItem.locator("article")).toContainText(comment);
      // The relative timestamp text ("a few seconds ago") is time-dependent;
      // assert the machine-readable attribute instead.
      await expect(commentItem.locator("time")).toHaveAttribute(
        "datetime",
        /\d{4}-\d{2}-\d{2}T/,
      );
    });

    await test.step("The comment survives a reload of the detail page", async () => {
      await page.reload();
      await expect(getCardByTitle(page, title)).toBeVisible();
      await expect(
        getCardByTitle(page, "Comments")
          .locator("li")
          .filter({ hasText: comment }),
      ).toHaveCount(1);
    });
  });

  test("appends a second comment without dropping the first", async ({
    page,
  }) => {
    await createResourceRequest(page, facilityId);

    const commentsCard = getCardByTitle(page, "Comments");
    const commentBox = commentsCard.getByPlaceholder("Type your comment");
    const postButton = commentsCard.getByRole("button", {
      name: "Post Your Comment",
      exact: true,
    });

    const first = `First ${faker.string.alphanumeric(8)}`;
    const second = `Second ${faker.string.alphanumeric(8)}`;

    for (const text of [first, second]) {
      await test.step(`Post "${text.split(" ")[0]}" comment`, async () => {
        await commentBox.fill(text);
        const postResponse = page.waitForResponse(
          (response) =>
            response.url().includes("/comment/") &&
            response.request().method() === "POST",
        );
        await postButton.click();
        // The exact 2xx code for the comment POST is unverified, so assert ok().
        expect((await postResponse).ok()).toBe(true);
        // Dismiss between posts: the same toast text repeats, and a lingering
        // toast from the first post would satisfy the second assertion.
        await expectAndDismissToast(page, "Comment added successfully");
      });
    }

    await test.step("Both comments are listed", async () => {
      // The API sets the order, so assert presence rather than position.
      await expect(
        commentsCard.locator("li").filter({ hasText: first }),
      ).toHaveCount(1);
      await expect(
        commentsCard.locator("li").filter({ hasText: second }),
      ).toHaveCount(1);
    });
  });
});
