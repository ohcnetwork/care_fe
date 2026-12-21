import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createResourceRequest,
  currentUserName,
  resourcePaths,
} from "./resourceSetup";

test.use({ storageState: "tests/.auth/user.json" });

// Comment on a resource request
// (flows/facility/resource-request/comment-on-resource-request.mdx).

test("posts comments newest first, with their author", async ({ page }) => {
  const created = await createResourceRequest();
  const author = await currentUserName();
  const suffix = faker.string.alphanumeric(8);
  const firstComment = `First note ${suffix}`;
  const secondComment = `Second note ${suffix}`;
  const commentBox = page.getByPlaceholder("Type your comment");
  const post = page.getByRole("button", { name: "Post Your Comment" });
  const comments = page
    .locator('[data-slot="card"]')
    .filter({
      has: page.locator('[data-slot="card-title"]', { hasText: /^Comments$/ }),
    })
    .getByRole("listitem");

  await page.goto(resourcePaths(getFacilityId()).details(created.id));
  await expect(
    page.getByText("No comments available", { exact: true }),
  ).toBeVisible();

  await test.step("Post stays inactive for an empty or blank comment", async () => {
    await expect(post).toBeDisabled();
    await commentBox.fill("   ");
    await expect(post).toBeDisabled();
  });

  await test.step("Post two comments", async () => {
    await commentBox.fill(firstComment);
    await expect(post).toBeEnabled();
    await post.click();
    await expectAndDismissToast(page, "Comment added successfully");
    await expect(commentBox).toHaveValue("");
    await expect(comments).toHaveCount(1);

    await commentBox.fill(secondComment);
    await post.click();
    await expectAndDismissToast(page, "Comment added successfully");
    await expect(comments).toHaveCount(2);
  });

  await test.step("The newest is first; each names its author; none can be changed", async () => {
    await page.reload();
    await expect(comments).toHaveCount(2);
    await expect(comments.nth(0)).toContainText(secondComment);
    await expect(comments.nth(1)).toContainText(firstComment);
    for (const comment of await comments.all()) {
      await expect(comment.getByText(author, { exact: true })).toBeVisible();
      await expect(
        comment.getByRole("button", { name: /edit|delete|remove/i }),
      ).toHaveCount(0);
    }
    await expect(page.getByText("No comments available")).toHaveCount(0);
  });
});
