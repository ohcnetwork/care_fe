import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "tests/test";

const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

/** The library loads itself into its web worker from jsDelivr. */
const compressionLibrary = readFileSync(
  path.resolve(
    "node_modules/browser-image-compression/dist/browser-image-compression.js",
  ),
);

test.describe.configure({ mode: "default" });

test.beforeAll(async () => {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const result = await build({
    configFile: false,
    root: path.resolve("tests/fixtures/file-upload-compression"),
    base: "/__file-upload-compression-test/",
    plugins: [react()],
    resolve: {
      alias: {
        "@careConfig": path.resolve("care.config.ts"),
        "@": path.resolve("src"),
      },
    },
    logLevel: "error",
    build: { write: false, target: "esnext" },
  });
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!("output" in bundle))
      throw new Error("Expected an in-memory Vite build");
    for (const file of bundle.output) {
      assets.set(`/__file-upload-compression-test/${file.fileName}`, {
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
  await page.route("**/__file-upload-compression-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
  // Serve the installed copy, so the spec needs no network.
  await page.route(
    "https://cdn.jsdelivr.net/npm/browser-image-compression@*/**",
    (route) =>
      route.fulfill({
        body: compressionLibrary,
        contentType: "application/javascript",
      }),
  );
  await page.goto("/__file-upload-compression-test/index.html");
});

/** A photo named img.jpg, as when two folders each have one. */
const photo = (fixture: string) => ({
  name: "img.jpg",
  mimeType: "image/jpeg",
  buffer: readFileSync(fixture),
});
/** 800×600. */
const smallPhoto = photo("tests/fixtures/images/test-image.jpg");
/** 1600×900. */
const largePhoto = photo("tests/fixtures/images/test-image-2.jpg");

const picker = (page: Page) => page.locator('input[type="file"]');
const selectedFiles = (page: Page) =>
  page.getByRole("list", { name: "Selected files" }).getByRole("listitem");

test("compressing images that share a name keeps each image", async ({
  page,
}) => {
  await picker(page).setInputFiles([smallPhoto, largePhoto]);

  await expect(selectedFiles(page)).toHaveText([
    "img.jpg · 800×600 · compressed",
    "img.jpg · 1600×900 · compressed",
  ]);
});

test("compressing a later image leaves an earlier one with its name", async ({
  page,
}) => {
  await picker(page).setInputFiles(smallPhoto);
  await expect(selectedFiles(page)).toHaveText([
    "img.jpg · 800×600 · compressed",
  ]);

  await picker(page).setInputFiles(largePhoto);

  await expect(selectedFiles(page)).toHaveText([
    "img.jpg · 800×600 · compressed",
    "img.jpg · 1600×900 · compressed",
  ]);
});
