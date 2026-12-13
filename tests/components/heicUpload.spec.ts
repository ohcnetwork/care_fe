import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

const HEIC_FIXTURE_PATH = path.resolve(
  "tests/fixtures/images/sample_heic.heic",
);

test.describe.configure({ mode: "default" });

test.describe("HEIC image preview, crop, and upload", () => {
  test.beforeAll(async () => {
    const { build } = await import("vite");
    const { default: react } = await import("@vitejs/plugin-react");
    const { default: tailwindcss } = await import("@tailwindcss/vite");
    const result = await build({
      configFile: false,
      root: path.resolve("tests/fixtures/heic-upload"),
      base: "/__heic-test/",
      plugins: [react(), tailwindcss()],
      resolve: {
        alias: {
          "@": path.resolve("src"),
          "@careConfig": path.resolve("care.config.ts"),
        },
      },
      logLevel: "error",
      build: { write: false, target: "esnext" },
    });
    for (const bundle of Array.isArray(result) ? result : [result]) {
      if (!("output" in bundle)) {
        throw new Error("Expected an in-memory Vite build");
      }
      for (const file of bundle.output) {
        assets.set(`/__heic-test/${file.fileName}`, {
          body: file.type === "chunk" ? file.code : Buffer.from(file.source),
          contentType: file.fileName.endsWith(".html")
            ? "text/html"
            : file.fileName.endsWith(".css")
              ? "text/css"
              : "application/javascript",
        });
      }
    }
    assets.set("/__heic-test/sample.heic", {
      body: fs.readFileSync(HEIC_FIXTURE_PATH),
      contentType: "image/heic",
    });
  });

  test.beforeEach(async ({ page }) => {
    page.on("pageerror", (error) => {
      throw error;
    });
    await page.route("**/__heic-test/**", (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === "/__heic-test/s3-upload") {
        return route.fulfill({ status: 200, body: "" });
      }
      const asset = assets.get(pathname);
      if (!asset) return route.abort();
      return route.fulfill(asset);
    });
  });

  test("AvatarEditModal previews, crops, and uploads a HEIC image (even with empty MIME type)", async ({
    page,
  }) => {
    await page.goto("/__heic-test/index.html");
    await page.getByRole("button", { name: "Open Avatar Modal" }).click();

    const dialog = page.getByRole("dialog", { name: "Edit Avatar" });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText(/Allowed formats.*jpg.*png.*jpeg.*heic.*heif/i),
    ).toBeVisible();

    const heicBytes = fs.readFileSync(HEIC_FIXTURE_PATH);
    await dialog.locator("input[type='file']").setInputFiles({
      name: "IMG_7143.heic",
      mimeType: "",
      buffer: heicBytes,
    });

    const cropperImage = dialog.locator(".reactEasyCrop_Image");
    await expect(cropperImage).toBeVisible();
    await expect(cropperImage).toHaveAttribute("src", /^blob:/);

    const dimensions = await cropperImage.evaluate((element) => {
      const img = element as HTMLImageElement;
      return {
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
      };
    });
    expect(dimensions).toEqual({
      complete: true,
      naturalWidth: 480,
      naturalHeight: 480,
    });

    const cropButton = dialog.getByRole("button", { name: "Crop" });
    await expect(cropButton).toBeEnabled();
    await cropButton.click();

    const croppedPreview = dialog.getByAltText("Cropped preview");
    await expect(croppedPreview).toBeVisible();
    await expect(croppedPreview).toHaveAttribute("src", /^data:image\/jpeg/);

    await dialog.getByRole("button", { name: "Upload", exact: true }).click();
    await expect(dialog).toBeHidden();

    const uploadedMeta = JSON.parse(
      (await page
        .getByRole("status", { name: "Uploaded Avatar" })
        .textContent()) || "{}",
    );
    expect(uploadedMeta.name).toBe("cropped-image.jpeg");
    expect(uploadedMeta.type).toBe("image/jpeg");
    expect(uploadedMeta.isJpegHeader).toBe(true);
    expect(uploadedMeta.size).toBeGreaterThan(1000);
  });

  test("AvatarEditModal rejects corrupted HEIC file with error message", async ({
    page,
  }) => {
    await page.goto("/__heic-test/index.html");
    await page.getByRole("button", { name: "Open Avatar Modal" }).click();

    const dialog = page.getByRole("dialog", { name: "Edit Avatar" });
    await dialog.locator("input[type='file']").setInputFiles({
      name: "broken.heic",
      mimeType: "image/heic",
      buffer: Buffer.from("not a valid heic image"),
    });

    await expect(page.getByText(/Failed to convert HEIC image/i)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Crop" })).toBeDisabled();
  });

  test("useFileUpload and FileUploadDialog convert, preview thumbnail, and upload HEIC as JPEG", async ({
    page,
  }) => {
    let createPayload: Record<string, unknown> | null = null;
    let putContentType: string | null = null;
    let putHeaderBytes: number[] = [];

    await page.route("**/api/v1/files/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "POST" && url.pathname === "/api/v1/files/") {
        createPayload = request.postDataJSON() as Record<string, unknown>;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            id: "file-1",
            name: createPayload.name,
            file_type: createPayload.file_type,
            file_category: createPayload.file_category,
            associating_id: createPayload.associating_id,
            mime_type: createPayload.mime_type,
            signed_url: `${url.origin}/__heic-test/s3-upload`,
            read_signed_url: `${url.origin}/__heic-test/sample.heic`,
            internal_name: "internal-sample.jpg",
            upload_completed: false,
            created_date: "2026-12-13T00:00:00Z",
            extension: ".jpg",
          }),
        });
      }
      if (
        request.method() === "POST" &&
        url.pathname.endsWith("/mark_upload_completed/")
      ) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            id: "file-1",
            name: createPayload?.name ?? "HEIC Photo",
            file_type: "patient",
            file_category: "unspecified",
            associating_id: "patient-1",
            mime_type: "image/jpeg",
            upload_completed: true,
            created_date: "2026-12-13T00:00:00Z",
            extension: ".jpg",
          }),
        });
      }
      return route.fulfill({ status: 404, body: "{}" });
    });

    await page.route("**/__heic-test/s3-upload", async (route) => {
      const request = route.request();
      putContentType = request.headers()["content-type"] ?? null;
      const bodyBuffer = request.postDataBuffer();
      putHeaderBytes = bodyBuffer ? Array.from(bodyBuffer.subarray(0, 3)) : [];
      return route.fulfill({ status: 200, body: "" });
    });

    await page.goto("/__heic-test/index.html");
    await page.getByRole("button", { name: "Open File Upload Dialog" }).click();

    const dialog = page.getByRole("dialog", { name: "Upload File" });
    await expect(dialog).toBeVisible();

    const fileInput = dialog.locator("input[type='file']");
    await expect(fileInput).toHaveAttribute("accept", /\.heic/);
    await expect(fileInput).toHaveAttribute("accept", /\.heif/);

    await fileInput.setInputFiles(HEIC_FIXTURE_PATH);

    const thumbnail = dialog.getByRole("img", {
      name: /Preview of sample_heic\.jpg/i,
    });
    await expect(thumbnail).toBeVisible();

    const thumbDimensions = await thumbnail.evaluate((element) => {
      const img = element as HTMLImageElement;
      return {
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
      };
    });
    expect(thumbDimensions).toEqual({
      complete: true,
      naturalWidth: 480,
      naturalHeight: 480,
    });

    await dialog.getByRole("textbox", { name: "File Name" }).fill("HEIC Photo");
    await dialog.getByRole("button", { name: "Upload", exact: true }).click();

    await expect(page.getByText("File Uploaded Successfully")).toBeVisible();
    expect(createPayload).toMatchObject({
      original_name: "sample_heic.jpg",
      name: "HEIC Photo",
      mime_type: "image/jpeg",
    });
    expect(putContentType).toBe("image/jpeg");
    expect(putHeaderBytes).toEqual([0xff, 0xd8, 0xff]);
  });

  test("useFileUpload detects and converts renamed empty-MIME HEIC files (photo.jpg)", async ({
    page,
  }) => {
    let createPayload: Record<string, unknown> | null = null;
    let putContentType: string | null = null;
    let putHeaderBytes: number[] = [];

    await page.route("**/api/v1/files/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "POST" && url.pathname === "/api/v1/files/") {
        createPayload = request.postDataJSON() as Record<string, unknown>;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            id: "file-renamed",
            name: createPayload.name,
            file_type: createPayload.file_type,
            file_category: createPayload.file_category,
            associating_id: createPayload.associating_id,
            mime_type: createPayload.mime_type,
            signed_url: `${url.origin}/__heic-test/s3-upload`,
            read_signed_url: `${url.origin}/__heic-test/sample.heic`,
            internal_name: "internal-renamed.jpg",
            upload_completed: false,
            created_date: "2026-12-13T00:00:00Z",
            extension: ".jpg",
          }),
        });
      }
      if (
        request.method() === "POST" &&
        url.pathname.endsWith("/mark_upload_completed/")
      ) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            id: "file-renamed",
            name: createPayload?.name ?? "Renamed HEIC",
            file_type: "patient",
            file_category: "unspecified",
            associating_id: "patient-1",
            mime_type: "image/jpeg",
            upload_completed: true,
            created_date: "2026-12-13T00:00:00Z",
            extension: ".jpg",
          }),
        });
      }
      return route.fulfill({ status: 404, body: "{}" });
    });

    await page.route("**/__heic-test/s3-upload", async (route) => {
      const request = route.request();
      putContentType = request.headers()["content-type"] ?? null;
      const bodyBuffer = request.postDataBuffer();
      putHeaderBytes = bodyBuffer ? Array.from(bodyBuffer.subarray(0, 3)) : [];
      return route.fulfill({ status: 200, body: "" });
    });

    await page.goto("/__heic-test/index.html");
    await page.getByRole("button", { name: "Open File Upload Dialog" }).click();

    const dialog = page.getByRole("dialog", { name: "Upload File" });
    await expect(dialog).toBeVisible();

    const heicBytes = fs.readFileSync(HEIC_FIXTURE_PATH);
    await dialog.locator("input[type='file']").setInputFiles({
      name: "photo.jpg",
      mimeType: "",
      buffer: heicBytes,
    });

    const thumbnail = dialog.getByRole("img", {
      name: /Preview of photo\.jpg/i,
    });
    await expect(thumbnail).toBeVisible();

    await dialog
      .getByRole("textbox", { name: "File Name" })
      .fill("Renamed HEIC");
    await dialog.getByRole("button", { name: "Upload", exact: true }).click();

    await expect(page.getByText("File Uploaded Successfully")).toBeVisible();
    expect(createPayload).toMatchObject({
      original_name: "photo.jpg",
      name: "Renamed HEIC",
      mime_type: "image/jpeg",
    });
    expect(putContentType).toBe("image/jpeg");
    expect(putHeaderBytes).toEqual([0xff, 0xd8, 0xff]);
  });

  test("useFileUpload keeps converting true across overlapping HEIC selections", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (
        window as Window & {
          __uploadTimeline?: { converting: boolean; fileCount: number }[];
        }
      ).__uploadTimeline = [];
    });

    await page.goto("/__heic-test/index.html");
    const heicBytes = Array.from(fs.readFileSync(HEIC_FIXTURE_PATH));

    await page.evaluate((bytes) => {
      const input = document.querySelector(
        '[data-testid="standalone-upload-input"]',
      ) as HTMLInputElement;
      const dt1 = new DataTransfer();
      dt1.items.add(
        new File([new Uint8Array(bytes)], "first.heic", { type: "image/heic" }),
      );
      input.files = dt1.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));

      const dt2 = new DataTransfer();
      dt2.items.add(
        new File([new Uint8Array(bytes)], "second.heic", {
          type: "image/heic",
        }),
      );
      input.files = dt2.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, heicBytes);

    await expect
      .poll(async () => {
        const timeline = await page.evaluate(
          () =>
            (
              window as Window & {
                __uploadTimeline?: { converting: boolean; fileCount: number }[];
              }
            ).__uploadTimeline ?? [],
        );
        return timeline.at(-1);
      })
      .toEqual({ converting: false, fileCount: 2 });

    const timeline = await page.evaluate(
      () =>
        (
          window as Window & {
            __uploadTimeline?: { converting: boolean; fileCount: number }[];
          }
        ).__uploadTimeline ?? [],
    );

    expect(
      timeline.some((entry) => entry.fileCount === 1 && !entry.converting),
    ).toBe(false);
  });

  test("FilePreviewDialog decodes, revokes on close, and re-decodes on reopen", async ({
    page,
  }) => {
    await page.goto("/__heic-test/index.html");
    await page.getByRole("button", { name: "Open HEIC Preview" }).click();

    const previewDialog = page.getByRole("dialog", { name: "File Preview" });
    await expect(previewDialog).toBeVisible();

    const previewImg = previewDialog.getByRole("img", {
      name: "sample-photo.heic",
    });
    await expect(previewImg).toBeVisible();
    await expect(previewImg).toHaveAttribute("src", /^blob:/);

    const firstBlobUrl = await previewImg.getAttribute("src");
    expect(firstBlobUrl).toMatch(/^blob:/);

    const dimensions = await previewImg.evaluate((element) => {
      const img = element as HTMLImageElement;
      return {
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
      };
    });
    expect(dimensions).toEqual({
      complete: true,
      naturalWidth: 480,
      naturalHeight: 480,
    });

    await previewDialog.getByRole("button", { name: "Close" }).click();
    await expect(previewDialog).toBeHidden();

    const firstUrlStillValid = await page.evaluate(async (url) => {
      try {
        const response = await fetch(url);
        return response.ok;
      } catch {
        return false;
      }
    }, firstBlobUrl!);
    expect(firstUrlStillValid).toBe(false);

    await page.getByRole("button", { name: "Open HEIC Preview" }).click();
    await expect(previewDialog).toBeVisible();
    await expect(previewImg).toBeVisible();
    await expect
      .poll(() => previewImg.getAttribute("src"))
      .not.toBe(firstBlobUrl);

    const reopenedDimensions = await previewImg.evaluate((element) => {
      const img = element as HTMLImageElement;
      return {
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
      };
    });
    expect(reopenedDimensions).toEqual({
      complete: true,
      naturalWidth: 480,
      naturalHeight: 480,
    });
  });
});
