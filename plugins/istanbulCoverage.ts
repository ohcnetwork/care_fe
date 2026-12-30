import { type NodePath, transformSync, types } from "@babel/core";
import type { FileCoverageData } from "istanbul-lib-coverage";
import { programVisitor } from "istanbul-lib-instrument";
import path from "node:path";
import type { Plugin } from "vite";

const SRC_DIR = path.resolve(import.meta.dirname, "../src") + path.sep;

// Istanbul asks Babel to turn the initial coverage object into a literal.
// Leave the static maps out of that literal only. Istanbul still computes
// its hash over the complete file and returns all maps to the reporter.
const coverageTypes = {
  ...types,
  valueToNode(value: unknown) {
    if (
      !value ||
      typeof value !== "object" ||
      !("statementMap" in value && "fnMap" in value && "branchMap" in value)
    ) {
      return types.valueToNode(value);
    }
    const {
      statementMap: _statements,
      fnMap: _functions,
      branchMap: _branches,
      ...runtime
    } = value;
    return types.valueToNode(runtime);
  },
};

// @types/istanbul-lib-instrument describes Babel 6 and types the Program
// path as a string. Version 6 of the instrumenter uses Babel 7.
const createVisitor = programVisitor as unknown as (
  builders: typeof coverageTypes,
  filename: string,
  options: { coverageGlobalScope: string; coverageGlobalScopeFunc: boolean },
) => {
  enter(program: NodePath<types.Program>): void;
  exit(program: NodePath<types.Program>): { fileCoverage: FileCoverageData };
};

/**
 * Instrument src/ for Playwright. Pages only need the counters. Each worker
 * joins them to the static maps and TypeScript source maps in tests/test.ts.
 */
export function istanbulCoverage(): Plugin {
  const coverageMap: Record<string, object> = {};

  return {
    name: "istanbul-coverage",
    apply: "build",
    enforce: "post",
    transform(code, id) {
      if (!id.startsWith(SRC_DIR) || !/\.tsx?$/.test(id)) return;
      const { sourcesContent: _, ...inputSourceMap } =
        this.getCombinedSourcemap();
      const visitor = createVisitor(coverageTypes, id, {
        // Avoid new Function("return this")(), which a CSP can block.
        coverageGlobalScope: "globalThis",
        coverageGlobalScopeFunc: false,
      });
      const result = transformSync(code, {
        filename: id,
        configFile: false,
        babelrc: false,
        sourceMaps: true,
        compact: true,
        comments: true,
        parserOpts: { allowReturnOutsideFunction: true, sourceType: "module" },
        plugins: [
          {
            visitor: {
              Program: {
                enter: visitor.enter,
                exit(program) {
                  const { fileCoverage } = visitor.exit(program);
                  coverageMap[id] = { ...fileCoverage, inputSourceMap };
                },
              },
            },
          },
        ],
      });
      if (result?.code == null) throw new Error(`Failed to instrument ${id}`);
      return { code: result.code, map: result.map };
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "coverage-map.json",
        source: JSON.stringify(coverageMap),
      });
    },
  };
}
