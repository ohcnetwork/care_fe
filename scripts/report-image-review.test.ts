import assert from "node:assert/strict";
import { test } from "node:test";

import { prepareReportImages } from "../src/print/reportImages";
import { type FileReadMinimal, FileType } from "../src/types/files/file";
import {
  activeReportFile,
  belongsToReport,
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

test("protects attachments in unsupported layouts in either version", () => {
  for (const markdown of [
    "Text next to " + image,
    "> " + image,
    "- " + image,
    image + image + image,
    image.replace("/100/center", "/33/right"),
  ]) {
    assert.deepEqual(referencedReportImages(markdown), [file.id], markdown);
    assert.deepEqual(referencedReportImages("~~~", markdown), [file.id]);
    assert.equal(inspectReportImages(markdown, reportId, [file]).missing, true);
  }
});

test("attachment protection ignores prose, links, code and external images", () => {
  const markdown = [
    destination,
    `[Link](${destination})`,
    "`" + image + "`",
    `![${destination}](https://example.org/image.png)`,
    "~~~\n" + image + "\n~~~",
  ].join("\n\n");
  assert.deepEqual(referencedReportImages(markdown), []);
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

test("only this report's active files count as attachment-only results", () => {
  const pdf = { ...file, extension: "pdf" };
  assert.equal(activeReportFile(pdf, reportId), true);
  for (const mismatch of [
    { ...pdf, associating_id: "another-report" },
    { ...pdf, file_type: FileType.PATIENT },
  ]) {
    assert.equal(belongsToReport(mismatch, reportId), false);
    assert.equal(activeReportFile(mismatch, reportId), false);
  }
  for (const inactive of [
    { ...pdf, is_archived: true },
    { ...pdf, upload_completed: false },
  ]) {
    assert.equal(belongsToReport(inactive, reportId), true);
    assert.equal(activeReportFile(inactive, reportId), false);
  }
});
