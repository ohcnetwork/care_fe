import type { BrowserContext, Page } from "@playwright/test";
import { test as base } from "@playwright/test";
import { randomUUID } from "crypto";
import fs from "fs";
import type { CoverageMapData, FileCoverageData } from "istanbul-lib-coverage";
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
 *
 * The pages send only their counters, about 1 MB. Each worker adds them up and
 * joins them to the rest of each file's coverage data, which the build wrote
 * to build/coverage-map.json (see plugins/istanbulCoverage.ts).
 */
const COVERAGE_MAP = path.resolve(
  import.meta.dirname,
  "../build/coverage-map.json",
);
const COVERAGE_DIR = path.resolve(import.meta.dirname, "../.nyc_output");
const COLLECT_BINDING = "__collectCoverage__";
const EVALUATE_TIMEOUT = 10_000;

type Counters = Pick<FileCoverageData, "s" | "f" | "b">;

declare global {
  interface Window {
    __coverage__?: CoverageMapData;
    [COLLECT_BINDING]?: (counters: string) => Promise<void>;
  }
}

// Runs in the page: the counters of each instrumented file, as JSON.
function readCounters() {
  const coverage = window.__coverage__;
  if (!coverage) return null;
  const counters: Record<string, Counters> = {};
  for (const [file, { s, f, b }] of Object.entries(coverage)) {
    counters[file] = { s, f, b };
  }
  return JSON.stringify(counters);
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
      const totals = new Map<string, Counters>();
      const instrumented = new WeakMap<BrowserContext, Promise<void>>();
      const collected = new WeakSet<Page>();

      const add = (json: string | null | undefined) => {
        if (!json) return;
        const counters: Record<string, Counters> = JSON.parse(json);
        for (const [file, { s, f, b }] of Object.entries(counters)) {
          const total = totals.get(file);
          if (!total) {
            totals.set(file, { s, f, b });
            continue;
          }
          for (const id in s) total.s[id] += s[id];
          for (const id in f) total.f[id] += f[id];
          for (const id in b) {
            b[id].forEach((hits, i) => (total.b[id][i] += hits));
          }
        }
      };

      // Reads the counters of a page once, before it closes. A page stuck on a
      // dialog or a crashed page gives up after EVALUATE_TIMEOUT.
      const collectPage = async (page: Page) => {
        if (page.isClosed() || collected.has(page)) return;
        collected.add(page);
        let timer: NodeJS.Timeout | undefined;
        const counters = await Promise.race([
          page.evaluate(readCounters).catch(() => null),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), EVALUATE_TIMEOUT);
          }),
        ]);
        clearTimeout(timer);
        add(counters);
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
        // so each page sends its counters before it unloads. If the context
        // closes first, these calls fail: coverage must not fail the test.
        const ready = context
          .exposeFunction(COLLECT_BINDING, add)
          .then(() =>
            context.addInitScript({
              content: `addEventListener("beforeunload", () => {
                const counters = (${readCounters})();
                if (counters) void window.${COLLECT_BINDING}?.(counters);
              });`,
            }),
          )
          .then(
            () => undefined,
            () => undefined,
          );
        instrumented.set(context, ready);
        return ready;
      };

      // Set up the contexts a spec opens itself (browser.newPage() opens one
      // with newContext() too) before the spec opens a page in them.
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await newContext(options);
        await instrument(context);
        return context;
      };

      await use({ instrument, collect: collectContext });

      // A context a spec opened and did not close stays open until the
      // browser closes, after this teardown: read its pages now.
      await Promise.all(browser.contexts().map(collectContext));

      if (totals.size > 0) {
        const coverageMap: CoverageMapData = JSON.parse(
          fs.readFileSync(COVERAGE_MAP, "utf8"),
        );
        const coverage: CoverageMapData = {};
        for (const [file, counters] of totals) {
          if (coverageMap[file]) {
            coverage[file] = { ...coverageMap[file], ...counters };
          }
        }
        fs.mkdirSync(COVERAGE_DIR, { recursive: true });
        fs.writeFileSync(
          path.join(COVERAGE_DIR, `${randomUUID()}.json`),
          JSON.stringify(coverage),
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
