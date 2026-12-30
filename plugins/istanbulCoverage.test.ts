import { createInstrumenter } from "istanbul-lib-instrument";
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { istanbulCoverage } from "./istanbulCoverage.js";

test("the coverage build moves only the static maps out of the page", async () => {
  const id = path.resolve(import.meta.dirname, "../src/fixture.ts");
  const code = `
    const plugin = { statementMap: "keep", fnMap: "these", branchMap: "keys" };
    function pick(flag) { return flag ? plugin.statementMap : plugin.fnMap; }
    globalThis.result = [pick(true), pick(false), pick(false)];
  `;
  const inputSourceMap = {
    version: 3,
    sources: ["fixture.ts"],
    mappings: "AAAA",
  };
  const plugin = istanbulCoverage();
  assert.ok(typeof plugin.transform === "function");
  const result = await plugin.transform.call(
    {
      getCombinedSourcemap: () => ({
        ...inputSourceMap,
        sourcesContent: [code],
      }),
    } as never,
    code,
    id,
  );
  assert.ok(result && typeof result === "object" && result.code);
  assert.ok(
    result.map && typeof result.map === "object" && result.map.mappings,
  );

  const instrumenter = createInstrumenter({
    esModules: true,
    coverageGlobalScope: "globalThis",
    coverageGlobalScopeFunc: false,
  });
  function execute(source: string) {
    const page = {};
    runInNewContext(source, page);
    // Convert objects created in the VM to this realm for deep equality.
    return JSON.parse(JSON.stringify(page));
  }
  const baseline = execute(instrumenter.instrumentSync(code, id));
  const page = execute(result.code.toString());
  const {
    statementMap: _s,
    fnMap: _f,
    branchMap: _b,
    ...runtime
  } = baseline.__coverage__[id];
  assert.deepEqual(page.result, ["keep", "these", "these"]);
  assert.deepEqual(page.__coverage__[id], runtime);
  assert.deepEqual(runtime.b, { "0": [1, 2] });

  const assets: Record<string, string> = {};
  assert.ok(typeof plugin.generateBundle === "function");
  await plugin.generateBundle.call(
    {
      emitFile: (asset: { fileName: string; source: string }) => {
        assets[asset.fileName] = asset.source;
      },
    } as never,
    {} as never,
    {},
    false,
  );
  const files = JSON.parse(assets["coverage-map.json"]);
  assert.deepEqual(files[id], {
    ...instrumenter.lastFileCoverage(),
    inputSourceMap,
  });
});
