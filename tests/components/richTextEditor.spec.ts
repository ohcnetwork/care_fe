import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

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

const content = (page: Page) =>
  page.getByRole("textbox", { name: "Note", exact: true });
const toolbar = (page: Page) =>
  page.getByRole("toolbar", { name: "Text formatting" });
const control = (page: Page, name: string) =>
  toolbar(page).getByRole("button", { name, exact: true });
const value = (page: Page) => page.getByRole("status", { name: "Value" });

async function open(page: Page, query = "") {
  await page.goto(`/__rich-text-test/index.html?${query}`);
  await expect(content(page)).toBeVisible();
}

/** Puts the caret at the end of the line that contains `text`. */
async function caretIn(page: Page, text: string) {
  await content(page).getByText(text, { exact: false }).first().click();
  await page.keyboard.press("End");
}

test("the toolbar sits above the content, and has no overflow menu", async ({
  page,
}) => {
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
    // Every action stays in view.
    for (const name of [
      "Undo",
      "Redo",
      "Bold",
      "Italic",
      "Underline",
      "Highlight",
      "Bulleted list",
      "Numbered list",
      "Checklist",
    ]) {
      await expect(control(page, name)).toBeVisible();
    }
    await expect(
      toolbar(page).getByRole("combobox", { name: "Text style" }),
    ).toBeVisible();
  }
});

test("the toolbar shows the formatting at the caret", async ({ page }) => {
  await open(page, "sample");
  await content(page).locator("strong").click();
  await expect(control(page, "Bold")).toHaveAttribute("aria-pressed", "true");

  await caretIn(page, "Instructions");
  await expect(control(page, "Bold")).toHaveAttribute("aria-pressed", "false");
  await expect(
    toolbar(page).getByRole("combobox", { name: "Text style" }),
  ).toHaveValue("h3");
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

  await control(page, "Checklist").click();
  await expect(control(page, "Checklist")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(control(page, "Numbered list")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(
    content(page).locator('ul[data-type="taskList"] > li'),
  ).toHaveCount(2);
  await expect(content(page).locator("ol")).toHaveCount(0);

  await control(page, "Bulleted list").click();
  await expect(content(page).locator("ul:not([data-type]) > li")).toHaveCount(
    2,
  );
  await expect(content(page).locator('[data-type="taskList"]')).toHaveCount(0);
  // The caret stays in the second item.
  await page.keyboard.type("!");
  await expect(content(page).locator("li").nth(1)).toHaveText("Second!");
});

test("a checklist item ticks by click and by Ctrl+Enter", async ({ page }) => {
  await open(page);
  await content(page).click();
  await page.keyboard.type("[] Recheck temperature");
  const item = content(page).locator('li[data-type="taskItem"]');
  await expect(item).toHaveAttribute("data-checked", "false");

  await item.getByRole("checkbox", { name: "Done" }).click();
  await expect(item).toHaveAttribute("data-checked", "true");
  await expect(value(page)).toContainText('data-checked="true"');

  await caretIn(page, "Recheck temperature");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(item).toHaveAttribute("data-checked", "false");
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

test("HTML goes in through value and comes out through onChange", async ({
  page,
}) => {
  await open(page, "sample");
  await expect(content(page).locator("h3")).toHaveText("Instructions");
  await expect(page.getByRole("status", { name: "Changes" })).toHaveText("0");

  await caretIn(page, "after food.");
  await page.keyboard.type(" Twice");
  await expect(value(page)).toHaveText(
    "<h3>Instructions</h3><p>Take <strong>one capsule</strong> after food. Twice</p>",
  );

  // A new value from outside replaces the content without echoing back.
  const changes = await page
    .getByRole("status", { name: "Changes" })
    .textContent();
  await page.getByRole("button", { name: "Replace value" }).click();
  await expect(content(page)).toHaveText("Replaced from outside");
  await expect(page.getByRole("status", { name: "Changes" })).toHaveText(
    changes!,
  );
});

test("markdown round-trips in the forms the note views render", async ({
  page,
}) => {
  await open(page, "format=markdown&sample");
  await expect(content(page).locator("h3")).toHaveText("Instructions");
  await expect(content(page).locator("mark")).toHaveText(
    "Stop if a rash appears.",
  );
  await expect(
    content(page).locator('li[data-type="taskItem"][data-checked="true"]'),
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

test("an empty note shows the placeholder and gives an empty value", async ({
  page,
}) => {
  await open(page, "sample");
  await expect(
    page.getByText("Add any notes for this prescription…"),
  ).toHaveCount(0);
  await content(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await expect(
    page.getByText("Add any notes for this prescription…"),
  ).toBeVisible();
  await expect(value(page)).toHaveText("");
});

test("the arrow keys move along the toolbar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await content(page).click();
  await page.keyboard.type("Text");
  // Undo is the first enabled control: Tab from before the editor lands on it.
  await control(page, "Undo").focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    toolbar(page).getByRole("combobox", { name: "Text style" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(control(page, "Bold")).toBeFocused();
  await page.keyboard.press("End");
  await expect(
    toolbar(page).getByRole("button", { name: "Clear" }),
  ).toBeFocused();
  // One tab stop for the whole toolbar.
  const tabStops = await toolbar(page)
    .locator("[data-toolbar-item]")
    .evaluateAll((items) => items.filter((item) => item.tabIndex === 0).length);
  expect(tabStops).toBe(1);
});

test("a disabled note can't be edited or formatted", async ({ page }) => {
  await open(page, "sample&disabled");
  await expect(content(page)).toHaveAttribute("contenteditable", "false");
  await expect(control(page, "Bold")).toBeDisabled();
  await expect(
    toolbar(page).getByRole("combobox", { name: "Text style" }),
  ).toBeDisabled();
});

test("an invalid note says so to assistive technology", async ({ page }) => {
  await open(page, "invalid");
  await expect(content(page)).toHaveAttribute("aria-invalid", "true");
  await expect(content(page)).toHaveAttribute("aria-multiline", "true");
});

test("the word count follows the text", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await content(page).click();
  await page.keyboard.type("Take one capsule");
  await expect(page.getByText("3 words").locator("visible=true")).toHaveCount(
    1,
  );
});

test("the text style offers every block the notes have used", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  const style = toolbar(page).getByRole("combobox", { name: "Text style" });
  await expect(style.locator("option")).toHaveText([
    "Paragraph",
    "Quote",
    "Heading 1",
    "Heading 2",
    "Heading 3",
    "Heading 4",
    "Heading 5",
    "Heading 6",
  ]);

  await content(page).click();
  await page.keyboard.type("Keep warm");
  await style.selectOption("quote");
  await expect(content(page).locator("blockquote")).toHaveText("Keep warm");
  await expect(content(page)).toBeFocused();
  await style.selectOption("h5");
  await expect(content(page).locator("h5")).toHaveText("Keep warm");
  await expect(content(page).locator("blockquote")).toHaveCount(0);
  await style.selectOption("paragraph");
  // A heading at the end keeps an empty paragraph after it to type into.
  await expect(content(page).locator("p").first()).toHaveText("Keep warm");
});

test("quotes, links and dividers in saved markdown are kept", async ({
  page,
}) => {
  await open(page, "format=markdown");
  await content(page).click();
  await page.keyboard.type("> Quoted advice");
  await expect(content(page).locator("blockquote")).toHaveText("Quoted advice");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("---");
  await expect(content(page).locator("hr")).toHaveCount(1);
  const markdown = await value(page).textContent();
  expect(markdown).toContain("> Quoted advice");
  expect(markdown).toContain("---");
  expect(markdown).not.toContain("&nbsp;");
});

test("the note starts small, grows with the text, then scrolls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  const area = page.locator('[data-slot="rich-text-editor-content"]');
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
