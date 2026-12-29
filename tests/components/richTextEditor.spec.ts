import path from "node:path";
import { expect, test, type Locator, type Page } from "tests/test";

const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

test.describe.configure({ mode: "default" });

test.beforeAll(async () => {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const { default: tailwindcss } = await import("@tailwindcss/vite");
  const result = await build({
    configFile: false,
    root: path.resolve("tests/fixtures/rich-text-editor"),
    base: "/__rich-text-test/",
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": path.resolve("src") } },
    logLevel: "error",
    build: { write: false, target: "esnext" },
  });
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!("output" in bundle))
      throw new Error("Expected an in-memory Vite build");
    for (const file of bundle.output) {
      assets.set(`/__rich-text-test/${file.fileName}`, {
        body: file.type === "chunk" ? file.code : Buffer.from(file.source),
        contentType: file.fileName.endsWith(".html")
          ? "text/html"
          : file.fileName.endsWith(".css")
            ? "text/css"
            : "application/javascript",
      });
    }
  }
});

test.beforeEach(async ({ page }) => {
  await page.route("**/__rich-text-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
});

/** The editor, not the Textarea shown while it loads. */
const content = (page: Page) =>
  page
    .getByRole("textbox", { name: "Note", exact: true })
    .and(page.locator("[contenteditable]"));
const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Formatting options" });
/** The text-style menu button; its name ends with the style at the caret. */
const styleMenu = (page: Page) =>
  toolbar(page).getByRole("button", { name: /^Text style/ });
const control = (page: Page, name: string) =>
  toolbar(page).getByRole("button", { name, exact: true });
const value = (page: Page) => page.getByRole("status", { name: "Value" });
/** Closes the open menu with Escape, once it is open: a key pressed while it
 *  is still opening is ignored. */
async function closeMenu(page: Page) {
  const menu = page.locator('[role="menu"][data-open]');
  await expect(menu).toHaveCount(1);
  await menu.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}
/** Opens a toolbar menu, once the last one is gone. A menu that is still
 *  closing (or the focus that returns to the note after it) can swallow the
 *  click, or close the new menu at once; so retry the click until a menu is
 *  open, and never click the trigger of a menu that is open already. */
async function openMenu(page: Page, trigger: Locator) {
  const open = page.locator('[role="menu"][data-open]');
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(async () => {
    if ((await open.count()) === 0) await trigger.click();
    await expect(open).toHaveCount(1, { timeout: 1000 });
  }).toPass();
}
/** Lexical draws a checklist item as an li with the checkbox role. */
const CHECK_ITEM = 'li[role="checkbox"]';

async function open(page: Page, query = "") {
  await page.goto(`/__rich-text-test/index.html?${query}`);
  await expect(content(page)).toBeVisible();
}

/** Puts the caret at the end of the line that contains `text`: a click at the
 *  text's end, since End does not move the caret in Chromium on macOS. */
async function caretIn(page: Page, text: string) {
  const line = content(page).getByText(text, { exact: false }).first();
  const box = (await line.boundingBox())!;
  await line.click({ position: { x: box.width - 1, y: box.height / 2 } });
}

test("the toolbar sits above the content", async ({ page }) => {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await open(page);
    await expect(toolbar(page)).toHaveCount(1);
    const bar = (await toolbar(page).boundingBox())!;
    const body = (await content(page).boundingBox())!;
    expect(bar.y + bar.height).toBeLessThanOrEqual(body.y + 1);
    await expect(page.getByRole("button", { name: /more/i })).toHaveCount(0);
    await expect(page.getByText("…", { exact: true })).toHaveCount(0);
    for (const name of ["Undo", "Redo"]) {
      await expect(control(page, name)).toBeVisible();
    }
  }
});

test("from md up, every action is a button in the toolbar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await expect(styleMenu(page)).toBeVisible();
  for (const name of [
    "Bold",
    "Italic",
    "Underline",
    "Highlight",
    "Bulleted list",
    "Numbered list",
    "Check list",
  ]) {
    await expect(control(page, name)).toBeVisible();
  }
});

test("on a phone, one row: text style with lists, and formatting, in two menus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const bar = (await toolbar(page).boundingBox())!;
  const controls = toolbar(page).getByRole("button");
  await expect(controls).toHaveCount(5);
  for (const item of await controls.all()) {
    const box = (await item.boundingBox())!;
    // One row, every control a 44px target.
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.y).toBeLessThan(bar.y + 12);
  }
  await expect(control(page, "Hide keyboard")).toHaveCount(0);
  await expect(control(page, "Bold")).toHaveCount(0);
  // Text style and lists share the one menu.
  await expect(styleMenu(page)).toHaveCount(1);

  const style = styleMenu(page);
  const formatting = control(page, "Formatting");
  const choose = async (menu: typeof style, name: string) => {
    await openMenu(page, menu);
    await page.getByRole("menuitemcheckbox", { name, exact: true }).click();
    // The menu closes, and focus goes back to the note.
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(content(page)).toBeFocused();
  };
  await expect(style).toHaveAccessibleName("Text style, Paragraph");
  await content(page).click();
  await page.keyboard.type("Twice daily");
  await page.keyboard.press("Shift+Home");

  await openMenu(page, formatting);
  await expect(page.getByRole("menuitemcheckbox")).toHaveText([
    "Bold",
    "Italic",
    "Underline",
    "Highlight",
  ]);
  await closeMenu(page);
  await choose(formatting, "Bold");
  await expect(content(page).locator("strong")).toHaveText("Twice daily");

  await openMenu(page, style);
  await expect(page.getByRole("menuitemcheckbox")).toHaveText([
    "Paragraph",
    "Quote",
    "Heading 1",
    "Heading 2",
    "Heading 3",
    "Heading 4",
    "Heading 5",
    "Heading 6",
    "Bulleted list",
    "Numbered list",
    "Check list",
  ]);
  await expect(
    page.getByRole("menuitemcheckbox", { checked: true }),
  ).toHaveText("Paragraph");
  await closeMenu(page);

  await choose(style, "Numbered list");
  await expect(content(page).locator("ol > li")).toHaveText("Twice daily");
  await expect(style).toHaveAccessibleName("Text style, Numbered list");
  await openMenu(page, style);
  await expect(
    page.getByRole("menuitemcheckbox", { checked: true }),
  ).toHaveText("Numbered list");
  await closeMenu(page);

  await choose(style, "Check list");
  await expect(content(page).locator("ol")).toHaveCount(0);
  await expect(content(page).locator(CHECK_ITEM)).toHaveText("Twice daily");

  // A text style takes the line out of the list.
  await choose(style, "Heading 2");
  await expect(content(page).locator("ul")).toHaveCount(0);
  await expect(content(page).locator("h2")).toHaveText("Twice daily");
  await expect(style).toHaveAccessibleName("Text style, Heading 2");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("!");
  await expect(content(page).locator("h2")).toHaveText("Twice daily!");
});

test("the toolbar shows the formatting at the caret", async ({ page }) => {
  await open(page, "sample");
  await content(page).locator("strong").click();
  await expect(control(page, "Bold")).toHaveAttribute("aria-pressed", "true");

  await caretIn(page, "Instructions");
  await expect(control(page, "Bold")).toHaveAttribute("aria-pressed", "false");
  await expect(styleMenu(page)).toHaveAccessibleName("Text style, Heading 3");
});

test("list types replace one another, every item with them", async ({
  page,
}) => {
  await open(page);
  await content(page).click();
  await page.keyboard.type("First");
  await control(page, "Bulleted list").click();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Second");
  await expect(control(page, "Bulleted list")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await control(page, "Numbered list").click();
  await expect(control(page, "Numbered list")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(control(page, "Bulleted list")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(content(page).locator("ol > li")).toHaveCount(2);

  await control(page, "Check list").click();
  await expect(control(page, "Check list")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(control(page, "Numbered list")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(content(page).locator(CHECK_ITEM)).toHaveCount(2);
  await expect(content(page).locator("ol")).toHaveCount(0);

  await control(page, "Bulleted list").click();
  await expect(content(page).locator("ul > li")).toHaveCount(2);
  await expect(content(page).locator(CHECK_ITEM)).toHaveCount(0);
  // The caret stays in the second item.
  await page.keyboard.type("!");
  await expect(content(page).locator("li").nth(1)).toHaveText("Second!");
});

test("a checklist item ticks with a click on its box", async ({ page }) => {
  await open(page);
  await content(page).click();
  await page.keyboard.type("Recheck temperature");
  await control(page, "Check list").click();
  const item = content(page).locator(CHECK_ITEM);
  await expect(item).toHaveAttribute("aria-checked", "false");
  // The box is drawn at the start of the item.
  await item.click({ position: { x: 6, y: 8 } });
  await expect(item).toHaveAttribute("aria-checked", "true");
  await expect(value(page)).toContainText("- [x] Recheck temperature");
});

test("markdown shortcuts and keyboard shortcuts format as you type", async ({
  page,
}) => {
  await open(page);
  await content(page).click();
  await page.keyboard.type("## Plan");
  await expect(content(page).locator("h2")).toHaveText("Plan");
  await page.keyboard.press("Enter");

  await page.keyboard.press("ControlOrMeta+b");
  await expect(control(page, "Bold")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.type("Rest");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type(" well");
  await expect(content(page).locator("strong")).toHaveText("Rest");

  await page.keyboard.press("Enter");
  await page.keyboard.type("- Fluids");
  await expect(content(page).locator("ul > li")).toHaveText("Fluids");

  await expect(control(page, "Undo")).toBeEnabled();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(control(page, "Redo")).toBeEnabled();
});

test("a toolbar button keeps the selection in the editor", async ({ page }) => {
  await open(page);
  await content(page).click();
  await page.keyboard.type("Stop if a rash appears");
  await page.keyboard.press("Shift+Home");
  await control(page, "Highlight").click();
  await expect(content(page)).toBeFocused();
  await expect(content(page).locator("mark")).toHaveText(
    "Stop if a rash appears",
  );
});

test("markdown round-trips in the forms the note views render", async ({
  page,
}) => {
  await open(page, "sample");
  await expect(content(page).locator("h3")).toHaveText("Instructions");
  await expect(content(page).locator("mark")).toHaveText(
    "Stop if a rash appears.",
  );
  await expect(
    content(page).locator(`${CHECK_ITEM}[aria-checked="true"]`),
  ).toHaveText("Counsel patient");

  await caretIn(page, "Recheck on day 3");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+u");
  await page.keyboard.type("Review");
  const markdown = await value(page).textContent();
  expect(markdown).toContain("### Instructions");
  expect(markdown).toContain("**one capsule**");
  expect(markdown).toContain("==Stop if a rash appears.==");
  expect(markdown).toContain("- [x] Counsel patient");
  expect(markdown).toContain("- [ ] Recheck on day 3");
  expect(markdown).toContain("- [ ] <u>Review</u>");
});

const PLACEHOLDER = "Add any notes for this prescription…";

test("an empty note shows the placeholder and gives an empty value", async ({
  page,
}) => {
  await open(page, "sample");
  const line = content(page).locator("[data-placeholder]");
  await expect(line).toHaveCount(0);
  await content(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await expect(line).toHaveAttribute("data-placeholder", PLACEHOLDER);
  await expect(value(page)).toHaveText("");
  await page.keyboard.type("x");
  await expect(line).toHaveCount(0);
});

test("the placeholder starts where the caret does, in any style", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await content(page).click();
  const line = content(page).locator("[data-placeholder]");
  const offset = () =>
    line.evaluate((element) => {
      // An empty line's caret sits at its line break, which has a box.
      const caret =
        window.getSelection()!.getRangeAt(0).getClientRects()[0] ??
        element.querySelector("br")!.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element, "::before");
      return {
        text: style.content,
        // From the start of the content box: past a quote's border too.
        x: Math.round(
          caret.left -
            (box.left +
              parseFloat(getComputedStyle(element).borderLeftWidth) +
              parseFloat(getComputedStyle(element).paddingLeft)),
        ),
        y: Math.round(caret.top - box.top),
      };
    });
  // The line break's box sits a few pixels inside its line's leading.
  const expectAligned = async (pseudo = "::before") => {
    const { x, y } = await offset();
    const text = await line.evaluate(
      (element, which) => getComputedStyle(element, which).content,
      pseudo,
    );
    expect(text).toBe(`"${PLACEHOLDER}"`);
    expect(Math.abs(x)).toBeLessThanOrEqual(2);
    expect(Math.abs(y)).toBeLessThanOrEqual(4);
  };
  await expectAligned();

  for (const style of ["Quote", "Heading 2"]) {
    await openMenu(page, styleMenu(page));
    await page
      .getByRole("menuitemcheckbox", { name: style, exact: true })
      .click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(content(page)).toBeFocused();
    await expect(line).toHaveCount(1);
    await expectAligned();
  }
  await control(page, "Check list").click();
  await expect(content(page).locator(CHECK_ITEM)).toHaveCount(1);
  // A checklist item draws its box with ::before; the placeholder is after it.
  await expectAligned("::after");
});

test("the arrow keys move along the toolbar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await content(page).click();
  await page.keyboard.type("Text");
  // Undo is the first enabled control: Tab from before the editor lands on it.
  // Lexical may still be settling the typed text and take focus back once.
  await expect(async () => {
    await control(page, "Undo").focus();
    await expect(control(page, "Undo")).toBeFocused({ timeout: 500 });
  }).toPass();
  await page.keyboard.press("ArrowRight");
  await expect(styleMenu(page)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(control(page, "Bold")).toBeFocused();
  // From the first control, ArrowLeft wraps to the last.
  await control(page, "Undo").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(
    toolbar(page).getByRole("button", { name: "Clear" }),
  ).toBeFocused();
  // One tab stop for the whole toolbar.
  const tabStops = await toolbar(page)
    .getByRole("button")
    .evaluateAll((items) => items.filter((item) => item.tabIndex === 0).length);
  expect(tabStops).toBe(1);
});

test("a disabled note can't be edited or formatted", async ({ page }) => {
  await open(page, "sample&disabled");
  await expect(content(page)).toHaveAttribute("contenteditable", "false");
  await expect(toolbar(page)).toHaveCount(0);
});

test.describe("report images", () => {
  const image =
    "![Frontal view](care-report-image:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/75/center)";
  const attachment = (page: Page) =>
    page.getByRole("button", { name: "Frontal view" });

  test("Enhance formats in place, excludes attachment data, and undoes in a single step", async ({
    page,
  }) => {
    const source = [
      "Findings: **Marker 1.** Marker 2.",
      image,
      "Impression: Uncertain.",
      "[Evidence](https://example.org/evidence)",
    ].join("\n\n");
    await open(page, "report&enhance&md=" + encodeURIComponent(source));
    await page.route("**/__rich-text-test/enhance", (route) =>
      route.fulfill({
        body: route.request().postData()!.replace(" Marker 2.", "\nMarker 2."),
      }),
    );
    const request = page.waitForRequest("**/__rich-text-test/enhance");
    await control(page, "Enhance").click();
    expect((await request).postData()).toBe(
      "Findings: Marker 1. Marker 2.\n\nImpression: Uncertain.\n\nEvidence",
    );
    await expect(content(page).locator("h2")).toHaveText([
      "Findings:",
      "Impression:",
    ]);
    await expect(content(page).locator("strong")).toHaveText("Marker 1.");
    await expect(
      content(page).locator("p").getByText("Marker 2.", { exact: true }),
    ).toBeVisible();
    await expect(value(page)).toContainText(image);
    await expect(value(page)).toContainText(
      "[Evidence](https://example.org/evidence)",
    );
    await expect(page.getByRole("status", { name: "Changes" })).toHaveText("1");
    await control(page, "Undo").click();
    await expect(value(page)).toHaveText(source);
    await expect(content(page).locator("img")).toHaveCount(1);
    await control(page, "Redo").click();
    await expect(content(page).locator("h2")).toHaveCount(2);
  });

  test("Enhance uses the typed report with no headings and leaves formatted text alone", async ({
    page,
  }) => {
    await open(page, "report&enhance");
    const enhance = control(page, "Enhance");
    await expect(enhance).toBeDisabled();
    await content(page).click();
    await page.keyboard.type("First marker. Second marker.");
    await enhance.hover();
    await expect(page.getByText(/CareAI.*Local/)).toBeVisible();
    await page.route("**/__rich-text-test/enhance", (route) =>
      route.fulfill({ body: "First marker.\nSecond marker." }),
    );
    await enhance.click();
    await expect(value(page)).toHaveText("First marker.\n\nSecond marker.");
    await expect(content(page).locator("p")).toHaveText([
      "First marker.",
      "Second marker.",
    ]);
    await expect(content(page).locator("h2")).toHaveCount(0);
    await enhance.click();
    await expect(
      page.getByText("The report is already formatted."),
    ).toBeVisible();
    await expect(content(page)).toBeFocused();
    await page.keyboard.type(" More.");
    await expect(value(page)).toHaveText(
      "First marker.\n\nSecond marker. More.",
    );
    await expect(
      page.getByText("The report is already formatted."),
    ).toHaveCount(0);
  });

  test("Enhance ignores image-only reports and concurrent edits", async ({
    page,
  }) => {
    await open(page, "report&enhance&md=" + encodeURIComponent(image));
    await expect(control(page, "Enhance")).toBeDisabled();
    await open(page, "report&enhance&md=Findings%3A%20Marker");
    const pending = Promise.withResolvers<void>();
    await page.route("**/__rich-text-test/enhance", async (route) => {
      await pending.promise;
      await route.fulfill({ body: route.request().postData()! });
    });
    await control(page, "Enhance").click();
    await expect(control(page, "Cancel")).toBeVisible();
    await caretIn(page, "Marker");
    await page.keyboard.type(" 1.");
    pending.resolve();
    await expect(control(page, "Enhance")).toBeEnabled();
    await expect(value(page)).toHaveText("Findings: Marker 1.");
    await expect(content(page).locator("h2")).toHaveCount(0);
  });

  test("Enhance can be cancelled across a resize and retried after failure", async ({
    page,
  }) => {
    await open(page, "report&enhance&md=Findings%3A%20Marker");
    const pending = Promise.withResolvers<void>();
    await page.route(
      "**/__rich-text-test/enhance",
      async (route) => {
        await pending.promise;
        await route.fulfill({ body: "Findings: Marker" });
      },
      { times: 1 },
    );
    const started = page.waitForRequest("**/__rich-text-test/enhance");
    await control(page, "Enhance").click();
    await started;
    await page.setViewportSize({ width: 390, height: 844 });
    await control(page, "Cancel").click();
    pending.resolve();
    await expect(control(page, "Enhance")).toBeEnabled();
    await page.route(
      "**/__rich-text-test/enhance",
      (route) => route.fulfill({ status: 503 }),
      { times: 1 },
    );
    await control(page, "Enhance").click();
    await expect(page.getByRole("alert")).toContainText("CareAI");
    await expect(value(page)).toHaveText("Findings: Marker");
    await page.route("**/__rich-text-test/enhance", (route) =>
      route.fulfill({ body: "Findings: Marker" }),
    );
    await control(page, "Enhance").click();
    await expect(content(page).locator("h2")).toHaveText("Findings:");
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("preserves literal brackets in captions after reopening", async ({
    page,
  }) => {
    await open(page, "report&md=" + encodeURIComponent(image));
    const caption = page.getByRole("textbox", { name: "Image caption" });
    await caption.fill("AP [supine]");
    const saved = image.replace("Frontal view", "AP \\[supine\\]");
    await expect(value(page)).toHaveText(saved);
    await open(page, "report&md=" + encodeURIComponent(saved));
    await expect(caption).toHaveValue("AP [supine]");
  });

  test("a reopened image row leaves room to type below it", async ({
    page,
  }) => {
    await open(page, "report&md=" + encodeURIComponent(image + image));
    await content(page).locator(":scope > p:last-child").click();
    await page.keyboard.type("Comparison");
    await expect(value(page)).toHaveText(image + image + "\n\nComparison");
  });

  test("copying a figure includes only its captions in HTML", async ({
    page,
  }) => {
    const pair = image + image.replace("Frontal view", "Lateral <view>");
    await open(page, "report&md=" + encodeURIComponent("Views\n\n" + pair));
    await caretIn(page, "Views");
    await page.keyboard.press("ControlOrMeta+a");
    const html = await content(page).evaluate((editor) => {
      const clipboardData = new DataTransfer();
      editor.dispatchEvent(
        new ClipboardEvent("copy", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
      return clipboardData.getData("text/html");
    });
    expect(html).toContain("Frontal view");
    expect(html).toContain("Lateral &lt;view&gt;");
    expect(html).not.toMatch(/<img|care-report-image:|data:image/);
  });

  test("a failed thumbnail can be retried before inserting it", async ({
    page,
  }) => {
    await open(page, "report");
    await control(page, "Insert image").click();
    const thumbnail = attachment(page).getByRole("img");
    await thumbnail.dispatchEvent("error");
    const retry = page.getByRole("button", { name: "Try Again" });
    await expect(retry).toBeVisible();
    await expect(attachment(page)).toHaveCount(0);
    await page.route("**/api/v1/files/*/", (route) =>
      route.fulfill({
        json: {
          id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
          file_type: "diagnostic_report",
          associating_id: "test-report",
          upload_completed: true,
          extension: "gif",
          read_signed_url:
            "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=",
        },
      }),
    );
    await retry.click();
    await expect(thumbnail).toBeVisible();
    await expect(value(page)).toBeEmpty();
    await attachment(page).click();
    await expect(value(page)).toHaveText(image);
  });

  test("can keep a pending image as an attachment in plain text mode", async ({
    page,
  }) => {
    const text = "Findings\n\n    12 mm x 13 mm";
    await page.goto(
      "/__rich-text-test/index.html?report&pending&md=" +
        encodeURIComponent(text),
    );
    const keep = page.getByRole("button", {
      name: "Keep image as attachment only",
    });
    await keep.click();
    await expect(keep).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Note" })).toHaveValue(text);
    await expect(value(page)).toHaveText(text);
  });

  test("preserves reference links across figures and suppresses external images", async ({
    page,
  }) => {
    const markdown = [
      "[Evidence][ref]",
      image,
      "After **review** ![external](https://example.com/image.png)",
      "[ref]: https://example.com/evidence",
    ].join("\n\n");
    await page.goto(
      `/__rich-text-test/index.html?preview&md=${encodeURIComponent(markdown)}`,
    );
    await expect(page.getByRole("link", { name: "Evidence" })).toHaveAttribute(
      "href",
      "https://example.com/evidence",
    );
    await expect(page.locator("img")).toHaveAttribute("alt", "Frontal view");
    await expect(page.locator("strong")).toHaveText("review");
  });

  test("undo restores a figure removed before text focus after enabling editing", async ({
    page,
  }) => {
    await open(page, "report&disabled&md=" + encodeURIComponent(image));
    const remove = page.getByRole("button", {
      name: "Remove from text and keep attachment",
    });
    await expect(content(page).locator("img")).toHaveCount(1);
    await expect(remove).toHaveCount(0);
    await page.getByRole("button", { name: "Enable editing" }).click();
    await remove.click();
    await expect(value(page)).toHaveText("");
    await control(page, "Undo").click();
    await expect(value(page)).toHaveText(image);
    await expect(content(page).locator("img")).toHaveCount(1);
  });

  test("inserts an incoming image just once when editing becomes enabled", async ({
    page,
  }) => {
    await open(page, "report&pending&disabled&md=Findings");
    await expect(value(page)).toHaveText("Findings");
    await page.getByRole("button", { name: "Enable editing" }).click();
    await expect(value(page)).toContainText(image);
    await page.getByRole("button", { name: "Disable editing" }).click();
    await page.getByRole("button", { name: "Enable editing" }).click();
    await expect(content(page)).toHaveAttribute("contenteditable", "true");
    await expect(content(page).locator("[data-report-row]")).toHaveCount(1);
  });

  test("can enable image editing after mount without losing typed text", async ({
    page,
  }) => {
    await open(page, "late");
    await content(page).click();
    await page.keyboard.type("New findings");
    await expect(value(page)).toHaveText("New findings");
    await page.getByRole("button", { name: "Enable report images" }).click();
    await control(page, "Insert image").click();
    await attachment(page).click();
    await expect(value(page)).toHaveText(`New findings\n\n${image}`);
  });

  test("keyboard opening after cancellation inserts at the new caret", async ({
    page,
  }) => {
    await open(
      page,
      "report&md=" + encodeURIComponent("First\n\nSecond\n\nLast"),
    );
    const trigger = control(page, "Insert image");
    await caretIn(page, "First");
    await trigger.click();
    await expect(attachment(page)).toBeVisible();
    await attachment(page).press("Escape");
    await expect(attachment(page)).toBeHidden();
    await expect(trigger).toBeFocused();
    await caretIn(page, "Second");
    await trigger.press("Enter");
    await attachment(page).press("Enter");
    await expect(value(page)).toHaveText(`First\n\nSecond\n\n${image}\n\nLast`);
    await expect(content(page)).toBeFocused();
  });
});

test("the text style shows a glyph, and its list each glyph with its name", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  const style = styleMenu(page);
  // Only the glyph of the current style, and the chevron.
  await expect(style).toHaveText("");
  await expect(style.locator("svg")).toHaveCount(2);
  await expect(style).toHaveAccessibleName("Text style, Paragraph");

  await content(page).click();
  await page.keyboard.type("Keep warm");
  const pick = async (name: string) => {
    await openMenu(page, style);
    await page.getByRole("menuitemcheckbox", { name, exact: true }).click();
    await expect(page.getByRole("menu")).toHaveCount(0);
  };

  await openMenu(page, style);
  // The same CareUI menu as the phone toolbar's, not a select list.
  await expect(
    page.locator('[data-slot="dropdown-menu-content"]'),
  ).toBeVisible();
  const options = page.getByRole("menuitemcheckbox");
  await expect(options).toHaveText([
    "Paragraph",
    "Quote",
    "Heading 1",
    "Heading 2",
    "Heading 3",
    "Heading 4",
    "Heading 5",
    "Heading 6",
  ]);
  for (const option of await options.all()) {
    await expect(option.locator("svg").first()).toBeVisible();
  }
  await page
    .getByRole("menuitemcheckbox", { name: "Quote", exact: true })
    .click();
  await expect(content(page).locator("blockquote")).toHaveText("Keep warm");
  await expect(content(page)).toBeFocused();
  await expect(style).toHaveAccessibleName("Text style, Quote");

  await pick("Heading 5");
  await expect(content(page).locator("h5")).toHaveText("Keep warm");
  await expect(content(page).locator("blockquote")).toHaveCount(0);
  await expect(content(page)).toBeFocused();
  await page.keyboard.type("!");
  await expect(content(page).locator("h5")).toHaveText("Keep warm!");

  await pick("Paragraph");
  // A heading at the end keeps an empty paragraph after it to type into.
  await expect(content(page).locator("p").first()).toHaveText("Keep warm!");
});

test("the toolbar dividers match the controls, clear of its edges", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  const bar = (await toolbar(page).boundingBox())!;
  const bold = (await control(page, "Bold").boundingBox())!;
  const dividers = toolbar(page).locator('[data-slot="separator"]');
  await expect(dividers).toHaveCount(3);
  for (const divider of await dividers.all()) {
    const box = (await divider.boundingBox())!;
    expect(box.y).toBeGreaterThan(bar.y + 2);
    expect(box.y + box.height).toBeLessThan(bar.y + bar.height - 2);
    expect(box.height).toBeGreaterThanOrEqual(bold.height);
  }
});

test("quotes, links and dividers in saved markdown are kept", async ({
  page,
}) => {
  const saved = [
    "> Quoted advice",
    "",
    "See [the protocol](https://example.org/protocol).",
    "",
    "***",
    "",
    "After the divider",
  ].join("\n");
  await open(page, `md=${encodeURIComponent(saved)}`);
  await expect(content(page).locator("blockquote")).toHaveText("Quoted advice");
  await expect(content(page).getByRole("link")).toHaveText("the protocol");
  await expect(content(page).locator("hr")).toHaveCount(1);

  await caretIn(page, "After the divider");
  await page.keyboard.type("!");
  const markdown = await value(page).textContent();
  expect(markdown).toContain("> Quoted advice");
  expect(markdown).toContain("[the protocol](https://example.org/protocol)");
  expect(markdown).toMatch(/^(\*\*\*|---)$/m);
  expect(markdown).toContain("After the divider!");
  expect(markdown).not.toContain("&nbsp;");
});

test("the note starts small, grows with the text, then scrolls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  const area = content(page);
  const empty = (await area.boundingBox())!.height;
  expect(empty).toBeLessThan(120);

  await content(page).click();
  for (let line = 0; line < 4; line++) {
    await page.keyboard.type(`Line ${line}`);
    await page.keyboard.press("Enter");
  }
  const grown = (await area.boundingBox())!.height;
  expect(grown).toBeGreaterThan(empty);

  for (let line = 4; line < 20; line++) {
    await page.keyboard.type(`Line ${line}`);
    await page.keyboard.press("Enter");
  }
  const full = (await area.boundingBox())!.height;
  expect(full).toBeLessThanOrEqual(321);
  expect(
    await area.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true);
});

test("when the keyboard opens, the caret stays in view in a long paragraph", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // One paragraph taller than the space left above the keyboard.
  const paragraph = "Take one capsule after food. ".repeat(60).trim();
  await open(page, `md=${encodeURIComponent(paragraph)}`);
  await content(page).click();
  // The caret at the end of the paragraph's text, and a letter typed there,
  // so the editor has scrolled to it.
  await content(page).evaluate((editor) => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let last: Node | null = null;
    while (walker.nextNode()) last = walker.currentNode;
    const range = document.createRange();
    range.setStart(last!, last!.textContent!.length);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.keyboard.type(".");
  // The keyboard takes most of the screen: the page resizes.
  await page.setViewportSize({ width: 390, height: 300 });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const box = document
          .getSelection()!
          .getRangeAt(0)
          .getBoundingClientRect();
        return box.top >= 0 && box.bottom <= window.innerHeight;
      }),
    )
    .toBe(true);
});
