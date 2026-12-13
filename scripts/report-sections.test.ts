import assert from "node:assert/strict";
import test from "node:test";

import {
  reportSectionMarkdown,
  reportTemplatesSchema,
} from "../src/Utils/reportSections";

test("report templates produce only ordered editable headings", () => {
  assert.equal(
    reportSectionMarkdown("  Findings \n\n Impression\r\nनिष्कर्ष\n"),
    "## Findings\n\n## Impression\n\n## निष्कर्ष",
  );
  assert.equal(reportSectionMarkdown(""), undefined);
  assert.equal(reportSectionMarkdown("Findings\n findings "), undefined);
  assert.equal(reportSectionMarkdown("A".repeat(81)), undefined);
  assert.equal(
    reportSectionMarkdown(
      Array.from({ length: 13 }, (_, i) => String(i)).join("\n"),
    ),
    undefined,
  );
});

test("configured headings reject markup and attachment references", () => {
  const template = {
    title: "Examination",
    sections: ["History", "Findings", "Plan"],
  };
  assert.deepEqual(reportTemplatesSchema.parse([template]), [template]);
  assert.equal(
    reportTemplatesSchema.safeParse([template, template]).success,
    false,
  );
  assert.equal(reportTemplatesSchema.safeParse([]).success, true);
  for (const label of [
    "# Notes",
    "Findings\nPlan",
    "Care-report-image:123",
    "![study](file)",
    "<script>",
    "A [link](https://example.org)",
  ]) {
    assert.equal(
      reportTemplatesSchema.safeParse([{ ...template, sections: [label] }])
        .success,
      false,
      label,
    );
  }
});
