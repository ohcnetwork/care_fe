import assert from "node:assert/strict";
import test from "node:test";
import {
  parseReportImage,
  referencedReportImages,
  reportImageBlocks,
  reportImageSrc,
} from "../src/Utils/reportImage";

const fileId = "4cc904ca-e3cc-4ecf-b50a-37a6494137aa";
const source = reportImageSrc({ fileId, width: 50, align: "right" });
const photo = "![First](" + source + ")";

test("only canonical report references can be embedded", () => {
  assert.deepEqual(parseReportImage(source), {
    fileId,
    width: 50,
    align: "right",
  });
  for (const invalid of [
    "https://example.org/image",
    "file:///scan.jpg",
    source + "/suffix",
    source.replace("50/right", "90/right"),
    source.replace(fileId, "../outside"),
  ]) {
    assert.equal(parseReportImage(invalid), null);
  }
});

test("a pair is one row and remains separate from surrounding paragraphs", () => {
  const pair = photo + photo.replace("First", "Second");
  const blocks = reportImageBlocks("Text\n\n" + pair + "\n\nTail");
  assert.equal(blocks.length, 1);
  assert.deepEqual(
    blocks[0].images.map((item) => item.caption),
    ["First", "Second"],
  );
  assert.deepEqual(referencedReportImages(pair), [fileId, fileId]);
  for (const invalid of [
    pair + photo,
    "Before " + photo,
    "> " + photo,
    "`" + photo + "`",
  ]) {
    assert.deepEqual(reportImageBlocks(invalid), []);
  }
});
