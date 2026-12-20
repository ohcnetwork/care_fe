import assert from "node:assert/strict";
import { test } from "node:test";

import { prepareReportImages } from "../src/print/reportImages";
import type { FileReadMinimal } from "../src/types/files/file";
import {
  inspectReportImages,
  referencedReportImages,
} from "../src/Utils/reportImage";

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

test("an unfinished draft still protects figures in the saved report", () => {
  const otherId = "531f3187-d6fd-49ae-9bb1-1735bf5d4610";
  const draft = image.replace(file.id, otherId) + "\n\n~~~";
  assert.deepEqual(referencedReportImages(draft, image), [otherId, file.id]);
  assert.deepEqual(referencedReportImages(image, image), [file.id]);
});

test("unsupported images block approval and printing without resolving remote URLs", () => {
  const remote = "![](https://example.org/image.png)";
  const pages = [{ fileId: file.id, path: "figure.jpg", isPdf: false }];
  for (const markdown of [remote, image + "\n\n" + remote]) {
    assert.equal(inspectReportImages(markdown, reportId, [file]).missing, true);
    assert.equal(prepareReportImages(markdown, pages).missingImage, true);
  }
  assert.equal(prepareReportImages(image + image, pages).missingImage, false);
});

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
