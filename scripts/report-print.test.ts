import assert from "node:assert/strict";
import { test } from "node:test";

import {
  activeReportFile,
  prepareReportImages,
} from "../src/print/reportImages";
import { markdownToRichText } from "../src/print/richText";
import { FileType } from "../src/types/files/file";

const fileId = "e08703c7-7b98-4f85-a61d-4cf7ac96b409";
const otherId = "fbe9f900-97d0-424e-a897-4eb844c97d5d";
const src = `care-report-image:${fileId}/50/right`;
const figure = `![Series \\[A\\]](${src})`;
const comparison = `![Series B](care-report-image:${otherId}/75/center)`;
const picture = { fileId, path: "/assets/attachment-0-0.jpg", isPdf: false };
const second = {
  fileId: otherId,
  path: "/assets/attachment-1-0.jpg",
  isPdf: false,
};
const pdf = [0, 1].map((n) => ({
  fileId: "3873875c-bf42-4446-9665-a9756ce3d9ab",
  path: `/assets/attachment-2-${n}.jpg`,
  isPdf: true,
}));

test("a captioned image follows the report text order, preserving unrelated appendix pages", () => {
  const saved = prepareReportImages("Before\n\n" + figure + "\n\nAfter", [
    picture,
    second,
    ...pdf,
  ]);
  assert.equal(saved.missingImage, false);
  assert.deepEqual(saved.text, [
    "Before",
    { t: "parbreak" },
    {
      t: "image",
      path: picture.path,
      caption: "Series [A]",
      width: 50,
      align: "right",
    },
    { t: "parbreak" },
    "After",
    { t: "parbreak" },
  ]);
  assert.deepEqual(saved.attachments, [second.path, pdf[0].path, pdf[1].path]);
  assert.ok(!JSON.stringify(saved.text).includes(fileId));
});

test("a reused image retains each placement and no duplicate appendix page", () => {
  const saved = prepareReportImages(
    figure + "\n\n" + figure.replace("/50/right", "/25/left"),
    [picture],
  );
  assert.deepEqual(saved.attachments, []);
  assert.deepEqual(
    saved.text.flatMap((n) =>
      typeof n !== "string" && n.t === "image" ? [[n.width, n.align]] : [],
    ),
    [
      [50, "right"],
      [25, "left"],
    ],
  );
});

test("a pair prints as one row in report order with its own captions and no duplicate pages", () => {
  const saved = prepareReportImages(
    "Before\n\n" + figure + comparison + "\n\n" + figure,
    [second, ...pdf, picture],
  );
  assert.equal(saved.missingImage, false);
  assert.deepEqual(saved.text, [
    "Before",
    { t: "parbreak" },
    {
      t: "image-row",
      images: [
        { path: picture.path, caption: "Series [A]" },
        { path: second.path, caption: "Series B" },
      ],
    },
    { t: "parbreak" },
    {
      t: "image",
      path: picture.path,
      caption: "Series [A]",
      width: 50,
      align: "right",
    },
    { t: "parbreak" },
  ]);
  assert.deepEqual(
    saved.attachments,
    pdf.map((page) => page.path),
  );
});

test("a missing or invalid half blocks printing without consuming the other file", () => {
  for (const content of [
    figure + comparison,
    comparison + figure,
    figure + comparison.replace(otherId, pdf[0].fileId),
    figure + comparison.replace("/75/", "/123/"),
    figure + "![External](https://example.org/test.png)",
    figure + figure + figure,
    "Before " + figure + figure,
  ]) {
    const saved = prepareReportImages(content, [picture, ...pdf]);
    assert.equal(saved.missingImage, true, content);
    assert.deepEqual(saved.attachments, [
      picture.path,
      pdf[0].path,
      pdf[1].path,
    ]);
  }
});

test("missing images, PDFs, invalid layouts, and non-standalone references block printing", () => {
  for (const content of [
    figure,
    figure.replace(fileId, pdf[0].fileId),
    figure.replace(src, "care-report-image:../../data.json"),
    figure.replace("/50/", "/49/"),
    "Paragraph " + figure,
  ]) {
    const saved = prepareReportImages(content, [second, ...pdf]);
    assert.equal(saved.missingImage, true);
    assert.deepEqual(saved.attachments, [
      second.path,
      pdf[0].path,
      pdf[1].path,
    ]);
  }
  assert.equal(
    prepareReportImages("Before " + figure, [picture]).missingImage,
    true,
  );
});

test("ordinary links, external image URLs and sample code cannot load a report image", () => {
  const literal =
    "![Example](https://example.org/demo.png)\n\n`" + figure + "`";
  const saved = prepareReportImages(literal, [picture]);
  assert.deepEqual(saved.text, markdownToRichText(literal));
  assert.ok(!JSON.stringify(saved.text).includes("example.org"));
  assert.equal(saved.missingImage, false);
  assert.deepEqual(saved.attachments, [picture.path]);
});

test("only completed, unarchived diagnostic report files for this report can be printed", () => {
  const file = {
    file_type: FileType.DIAGNOSTIC_REPORT,
    associating_id: "this-report",
    upload_completed: true,
    is_archived: false,
  };
  assert.equal(activeReportFile(file, "this-report"), true);
  for (const change of [
    { associating_id: "other-report" },
    { file_type: FileType.ENCOUNTER },
    { upload_completed: false },
    { is_archived: true },
  ]) {
    assert.equal(
      activeReportFile({ ...file, ...change }, "this-report"),
      false,
    );
  }
});
