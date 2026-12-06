import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(
  new URL("./generate-build-version.js", import.meta.url),
);

test("exits unsuccessfully when build metadata cannot be written", async (t) => {
  const tempDir = await mkdtemp(join(tmpdir(), "care-build-meta-"));

  t.after(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  // Reproduce the exact failure
  await mkdir(join(tempDir, "public", "build-meta.json"), {
    recursive: true,
  });

  const result = spawnSync(process.execPath, [scriptPath], {
    cwd: tempDir,
    encoding: "utf8",
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Failed to generate build metadata/);
});

test("generates valid build metadata when writing succeeds", async (t) => {
  const tempDir = await mkdtemp(join(tmpdir(), "care-build-meta-"));

  t.after(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  await mkdir(join(tempDir, "public"));

  const result = spawnSync(process.execPath, [scriptPath], {
    cwd: tempDir,
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);

  const metadata = JSON.parse(
    await readFile(join(tempDir, "public", "build-meta.json"), "utf8"),
  );

  assert.equal(typeof metadata.version, "string");
  assert.equal(typeof metadata.built_at, "string");
  assert.ok(!Number.isNaN(Date.parse(metadata.built_at)));
});
