import { expect, test } from "tests/test";

test.beforeEach(async ({ page, baseURL }) => {
  const url = new URL("/__file-read", baseURL).href;

  await page.route(url, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>File read</title>",
    }),
  );

  await page.goto(url);

  await page.evaluate(async () => {
    const refreshPath = "/@react-refresh";
    const { default: refresh } = await import(refreshPath);

    refresh.injectIntoGlobalHook(window);

    Object.assign(window, {
      $RefreshReg$: () => {},
      $RefreshSig$: () => (type: unknown) => type,
      __vite_plugin_react_preamble_installed__: true,
    });
  });
});

test("reads a file as a data URL", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const modulePath = "/src/Utils/utils.ts";
    const { readFileAsDataURL } = await import(modulePath);

    const file = new File(["ok"], "sample.txt", {
      type: "text/plain",
    });

    return readFileAsDataURL(file);
  });

  expect(result).toBe("data:text/plain;base64,b2s=");
});

for (const failure of ["error", "abort"] as const) {
  test(`rejects on ${failure} and allows a retry`, async ({
    page,
  }) => {
    const result = await page.evaluate(async (failure) => {
      const modulePath = "/src/Utils/utils.ts";
      const { readFileAsDataURL } = await import(modulePath);

      const file = new File(["ok"], "sample.txt", {
        type: "text/plain",
      });

      const originalRead = FileReader.prototype.readAsDataURL;
      const readError = new DOMException(
        "Cannot read file",
        "NotReadableError",
      );

      let errorName: string | undefined;
      let originalErrorPreserved = false;

      try {
        FileReader.prototype.readAsDataURL = function (
          this: FileReader,
          blob: Blob,
        ) {
          if (failure === "abort") {
            originalRead.call(this, blob);
            this.abort();
            return;
          }

          Object.defineProperty(this, "error", {
            configurable: true,
            value: readError,
          });

          queueMicrotask(() => {
            this.dispatchEvent(new ProgressEvent("error"));
          });
        };

        await readFileAsDataURL(file);
      } catch (error) {
        if (error instanceof DOMException) {
          errorName = error.name;
          originalErrorPreserved = error === readError;
        }
      } finally {
        FileReader.prototype.readAsDataURL = originalRead;
      }

      const retry = await readFileAsDataURL(file);

      return {
        errorName,
        originalErrorPreserved,
        retry,
      };
    }, failure);

    expect(result.errorName).toBe(
      failure === "error" ? "NotReadableError" : "AbortError",
    );

    expect(result.originalErrorPreserved).toBe(failure === "error");

    expect(result.retry).toBe("data:text/plain;base64,b2s=");
  });
}
