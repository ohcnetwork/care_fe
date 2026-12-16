import assert from "node:assert/strict";
import { test } from "node:test";

import type { FileReadMinimal } from "../src/types/files/file";
import { inspectReportImages } from "../src/Utils/reportImage";

const reportId = "report-1";
const file = {
  id: "e58ba8cb-4ea4-48b7-a20a-ca17b1414c0d",
  associating_id: reportId,
  file_type: "diagnostic_report",
  extension: "png",
  upload_completed: true,
} as FileReadMinimal;
const destination = `care-report-image:${file.id}/100/center`;
const image = `![care-report-image: example](${destination})`;

test("counts actual image destinations independently of captions, prose and code", () => {
  const markdown = [
    "The text care-report-image: is part of the description.",
    image + image,
    "`" + image + "`",
  ].join("\n\n");
  assert.deepEqual(inspectReportImages(markdown, reportId, [file]), {
    ids: [file.id],
    missing: false,
  });
});

test("rejects malformed destinations and images outside supported rows", () => {
  for (const markdown of [
    "![Malformed](care-report-image:bad)",
    `![Wrong size](care-report-image:${file.id}/33/right)`,
    "Text next to " + image,
    image + image + image,
    "> " + image,
  ]) {
    assert.equal(
      inspectReportImages(markdown, reportId, [file]).missing,
      true,
      markdown,
    );
  }
});

test("requires a completed, active attachment on this report", () => {
  for (const files of [
    [],
    [{ ...file, is_archived: true }],
    [{ ...file, upload_completed: false }],
    [{ ...file, associating_id: "other" }],
  ]) {
    assert.equal(inspectReportImages(image, reportId, files).missing, true);
  }
});
