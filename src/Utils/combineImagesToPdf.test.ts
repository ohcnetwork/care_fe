import assert from "node:assert/strict";
import { test } from "node:test";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

import { combineImagesToPdf } from "./combineImagesToPdf";

// Two portrait scans and a landscape scan with a black stripe on the last row.
const scans = [
  {
    ratio: 9 / 16,
    png: "iVBORw0KGgoAAAANSUhEUgAAAAkAAAAQCAIAAABLKsIUAAAAF0lEQVR4XmP4jxswjMphDQG6hwsDbgAAJTOTe/+VmIQAAAAASUVORK5CYII=",
  },
  {
    ratio: 8 / 20,
    png: "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAUCAIAAAA/ees8AAAAF0lEQVR4XmP4jwMwjEqgh8BQCxIGHAAA3Z/GSGdqz6sAAAAASUVORK5CYII=",
  },
  {
    ratio: 16 / 9,
    png: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAGElEQVR4XmP4TyJgIFH9/1ENxIQYA6kAACerfpColPC1AAAAAElFTkSuQmCC",
  },
];

test("combined scans fit inside each PDF page without stretching", async (t) => {
  const files = scans.map(
    ({ png }, i) =>
      new File([Buffer.from(png, "base64")], `scan-${i}.png`, {
        type: "image/png",
      }),
  );
  const file = await combineImagesToPdf(files, () => {});
  const task = getDocument({ data: await file.arrayBuffer() });
  t.after(() => task.destroy());
  const pdf = await task.promise;
  assert.equal(pdf.numPages, scans.length);

  for (const [i, scan] of scans.entries()) {
    const page = await pdf.getPage(i + 1);
    const { fnArray, argsArray } = await page.getOperatorList();
    assert.ok(fnArray.includes(OPS.paintImageXObject));
    // jsPDF paints a unit square in PDF points measured from the bottom left.
    const [width, , , height, left, bottom] =
      argsArray[fnArray.indexOf(OPS.transform)];
    const [, , pageWidth, pageHeight] = page.view;
    const margin = (10 * 72) / 25.4 - 0.01; // 10 mm with rounding tolerance
    assert.ok(bottom >= margin, `Page ${i + 1} bottom margin is ${bottom} pt`);
    assert.ok(left >= margin && left + width <= pageWidth - margin);
    assert.ok(bottom + height <= pageHeight - margin);
    assert.ok(Math.abs(width / height - scan.ratio) < 0.001);
  }
});
