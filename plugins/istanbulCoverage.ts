import { createInstrumenter } from "istanbul-lib-instrument";
import path from "node:path";
import type { Plugin, Rollup } from "vite";

/** The build writes the coverage data of each instrumented file here. */
const COVERAGE_MAP_FILE = "coverage-map.json";

const SRC_DIR = path.resolve(import.meta.dirname, "../src") + path.sep;

/**
 * Instruments `src/` with Istanbul so the Playwright tests can report code
 * coverage (see tests/test.ts and docs/testing.md, Code coverage).
 *
 * Istanbul puts all of a file's coverage data in its instrumented code: the
 * statement, function and branch maps, and the source map to the TypeScript
 * file. The source maps alone made the main chunk 40 MB larger, which every
 * page parsed and every test's service worker precached, and the tests read
 * them back from every page. Here the instrumented code has no source maps.
 * The build writes the coverage data of each file, with its source map, to
 * COVERAGE_MAP_FILE, and the tests read only the counters from the pages.
 */
export function istanbulCoverage(): Plugin {
  const instrumenter = createInstrumenter({
    // `globalThis`, not `new Function("return this")()`, which a CSP can block.
    coverageGlobalScope: "globalThis",
    coverageGlobalScopeFunc: false,
    esModules: true,
    autoWrap: true,
    preserveComments: true,
    produceSourceMap: true,
  });
  const coverageMap: Record<string, object> = {};

  return {
    name: "istanbul-coverage",
    apply: "build",
    enforce: "post",
    transform(code, id) {
      if (!id.startsWith(SRC_DIR) || !/\.tsx?$/.test(id)) return;
      const { sourcesContent: _, ...inputSourceMap } =
        this.getCombinedSourcemap();
      const instrumented = instrumenter.instrumentSync(code, id);
      coverageMap[id] = { ...instrumenter.lastFileCoverage(), inputSourceMap };
      return {
        code: instrumented,
        // Typed with source-map 0.6, whose `version` is a string.
        map: instrumenter.lastSourceMap() as unknown as Rollup.SourceMapInput,
      };
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: COVERAGE_MAP_FILE,
        source: JSON.stringify(coverageMap),
      });
    },
  };
}
