import type { BrowserContext, Page } from "@playwright/test";
import { test as base } from "@playwright/test";
import { randomUUID } from "crypto";
import fs from "fs";
import libCoverage, { type CoverageMapData } from "istanbul-lib-coverage";
import path from "path";

export * from "@playwright/test";

/**
 * Collects Istanbul code coverage from an instrumented build
 * (`COVERAGE=true npm run build`). Against a normal build the pages have no
 * `window.__coverage__`, and this does nothing.
 *
 * Every spec imports `test` and `expect` from this file instead of
 * `@playwright/test` (ESLint enforces it), so coverage is collected from every
 * page of every context, including the ones a spec opens itself.
 */
const COVERAGE_DIR = path.resolve(import.meta.dirname, "../.nyc_output");
const COLLECT_BINDING = "__collectCoverage__";
const EVALUATE_TIMEOUT = 10_000;

declare global {
  interface Window {
    __coverage__?: CoverageMapData;
    [COLLECT_BINDING]?: (coverage: string) => Promise<void>;
  }
}

export const test = base.extend<
  { _coverage: void },
  {
    _coverageCollector: {
      instrument: (context: BrowserContext) => Promise<void>;
      collect: (context: BrowserContext) => Promise<void>;
    };
  }
>({
  _coverageCollector: [
    async ({ browser }, use) => {
      const coverageMap = libCoverage.createCoverageMap({});
      const instrumented = new WeakMap<BrowserContext, Promise<void>>();
      const collected = new WeakSet<Page>();

      const add = (coverage: string | null | undefined) => {
        if (coverage) coverageMap.merge(JSON.parse(coverage));
      };

      // Reads the coverage of a page once, before it closes. A page stuck on a
      // dialog or a crashed page gives up after EVALUATE_TIMEOUT.
      const collectPage = async (page: Page) => {
        if (page.isClosed() || collected.has(page)) return;
        collected.add(page);
        let timer: NodeJS.Timeout | undefined;
        const coverage = await Promise.race([
          page
            .evaluate(() =>
              window.__coverage__ ? JSON.stringify(window.__coverage__) : null,
            )
            .catch(() => null),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), EVALUATE_TIMEOUT);
          }),
        ]);
        clearTimeout(timer);
        add(coverage);
      };

      const collectContext = (context: BrowserContext) =>
        Promise.all(context.pages().map(collectPage)).then(() => undefined);

      const patchPage = (page: Page) => {
        const close = page.close.bind(page);
        page.close = async (options) => {
          await collectPage(page);
          return close(options);
        };
      };

      const instrument = (context: BrowserContext): Promise<void> => {
        const existing = instrumented.get(context);
        if (existing) return existing;

        context.pages().forEach(patchPage);
        context.on("page", patchPage);

        const close = context.close.bind(context);
        context.close = async (options) => {
          await collectContext(context);
          return close(options);
        };

        // A full page load (page.goto, reload) replaces window.__coverage__,
        // so each page sends its coverage before it unloads.
        const ready = context
          .exposeFunction(COLLECT_BINDING, add)
          .then(() =>
            context.addInitScript((binding) => {
              window.addEventListener("beforeunload", () => {
                if (window.__coverage__) {
                  void window[binding as typeof COLLECT_BINDING]?.(
                    JSON.stringify(window.__coverage__),
                  );
                }
              });
            }, COLLECT_BINDING),
          )
          .then(() => undefined);
        instrumented.set(context, ready);
        return ready;
      };

      browser.contexts().forEach(instrument);
      browser.on("context", instrument);

      await use({ instrument, collect: collectContext });

      browser.off("context", instrument);

      if (coverageMap.files().length > 0) {
        fs.mkdirSync(COVERAGE_DIR, { recursive: true });
        fs.writeFileSync(
          path.join(COVERAGE_DIR, `${randomUUID()}.json`),
          JSON.stringify(coverageMap.toJSON()),
        );
      }
    },
    { scope: "worker", auto: true },
  ],

  // Set up the context of this test before the test opens a page in it, and
  // read its pages when the test ends.
  _coverage: [
    async ({ context, _coverageCollector }, use) => {
      await _coverageCollector.instrument(context);
      await use();
      await _coverageCollector.collect(context);
    },
    { auto: true },
  ],
});
