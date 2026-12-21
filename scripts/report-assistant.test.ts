import { createInstance } from "i18next";
import { JSDOM } from "jsdom";
import assert from "node:assert/strict";
import { test } from "node:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import en from "../public/locale/en.json" with { type: "json" };
import {
  insertSuggestions,
  plainReportText,
} from "../src/pages/Facility/services/serviceRequests/components/plainReportText";
import { StudyReview } from "../src/pages/Facility/services/serviceRequests/components/ReportAssistant";
import type { ReportAssistant, ReportSuggestion } from "../src/pluginTypes";
import { prepareReportImages } from "../src/print/reportImages";
import { reportImageBlocks } from "../src/Utils/reportImage";

const fileId = "00000000-0000-0000-0000-000000000001";
const labels = {
  section: "Findings",
  heading: "CareAI suggestions for review",
  figure: (n: number) => "CareAI · Figure " + n,
};
const suggestions = [
  { fileId, findings: ["Check focus.", "Impression: text only."] },
];
test("a model cannot create a heading, Markdown image, link or MDX", () => {
  assert.equal(
    plainReportText("![test](url) [link](url) <img> {1}"),
    "\\!\\[test\\](url) \\[link\\](url) \\<img\\> \\{1\\}",
  );
  assert.equal(plainReportText("1. test\n# Title"), "1\\. test \\# Title");
  assert.throws(() =>
    insertSuggestions(
      "",
      [{ fileId: "bad)(file", findings: ["test"] }],
      labels,
    ),
  );
});
test("findings go before the impression, preserving existing edits and figures", () => {
  const original =
    "## Findings:\n\n**My text**\n\n![Prior](care-report-image:" +
    fileId.replace(/1$/, "2") +
    "/50/left)\n\n## Impression\n\nEdited while waiting.";
  const result = insertSuggestions(original, suggestions, labels);
  assert.ok(result.includes("**My text**\n\n![Prior]"));
  assert.ok(
    result.includes(
      "Check focus.\n\nImpression: text only.\n\n![CareAI · Figure 1](care-report-image:" +
        fileId +
        "/75/center)\n\n## Impression\n\nEdited while waiting.",
    ),
  );
  assert.equal(result.split("## Findings").length, 2);
  assert.equal(insertSuggestions(result, suggestions, labels), result);
  assert.equal(insertSuggestions(original, [], labels), original);
});
test("a blank report gains editable findings and linked images, never a made-up impression", () => {
  const result = insertSuggestions("", suggestions, labels);
  assert.ok(
    result.startsWith("## Findings\n\n**CareAI suggestions for review**"),
  );
  assert.ok(!result.includes("## Impression"));
});

type KeyImage = NonNullable<ReportSuggestion["keyImage"]>;
const series = {
  technique: "Technique",
  acquisition: ({ total, spacingMm }: KeyImage) =>
    `${total} slices at ${spacingMm} mm spacing.`,
  images: "Key images",
  caption: ({ number, offsetMm }: KeyImage) =>
    `Slice ${number} · ${offsetMm} mm`,
};
const seriesLabels = { ...labels, series };
const figures = [12, 13, 14, 15].map((number, index) => ({
  fileId: fileId.replace(/1$/, String(index + 1)),
  findings: number === 13 ? ["Review this focus."] : [],
  keyImage: { number, total: 30, offsetMm: (number - 13) * 2, spacingMm: 2 },
}));
const pages = figures.map(({ fileId, keyImage }) => ({
  fileId,
  path: `/images/${keyImage.number}.png`,
  isPdf: false,
}));

test("four key images print as two ordered pairs with a single finding", () => {
  const result = insertSuggestions("", figures, seriesLabels);
  assert.ok(
    result.startsWith(
      "## Technique\n\n30 slices at 2 mm spacing.\n\n## Findings",
    ),
  );
  assert.equal(result.split("Review this focus.").length, 2);
  assert.ok(result.includes("Review this focus.\n\n## Key images\n\n"));
  const printed = prepareReportImages(result, [...pages].reverse());
  assert.equal(printed.missingImage, false);
  assert.deepEqual(printed.attachments, []);
  const rows = printed.text.flatMap((node) =>
    typeof node !== "string" && node.t === "image-row" ? [node.images] : [],
  );
  assert.deepEqual(rows, [
    [
      { path: "/images/12.png", caption: "Slice 12 · -2 mm" },
      { path: "/images/13.png", caption: "Slice 13 · 0 mm" },
    ],
    [
      { path: "/images/14.png", caption: "Slice 14 · 2 mm" },
      { path: "/images/15.png", caption: "Slice 15 · 4 mm" },
    ],
  ]);
});

test("key images preserve clinician prose and cannot be reinserted after a heading edit", () => {
  const before =
    "## Technique\n\nExisting technique.\n\n## Findings\n\n**Unchanged** prose.";
  const after = "## Impression\n\nFirst sentence.\nSecond sentence.";
  const result = insertSuggestions(
    before + "\n\n" + after,
    figures,
    seriesLabels,
  );
  assert.ok(result.startsWith(before + "\n\n**" + labels.heading));
  assert.ok(result.endsWith("\n\n" + after));
  assert.ok(!result.includes("## Key images"));
  assert.equal(insertSuggestions(result, figures, seriesLabels), result);
  const edited = result.replace(labels.heading, "Reviewed");
  assert.equal(insertSuggestions(edited, figures, seriesLabels), edited);
});

test("a key image caption cannot end an image or inject Markdown, HTML or MDX", () => {
  const attack = "Slice](other) ![extra](bad)\n## Heading <img> {unsafe}";
  const result = insertSuggestions("", figures.slice(0, 1), {
    ...labels,
    series: { ...series, caption: () => attack },
  });
  assert.ok(
    result.includes(
      String.raw`Slice\](other) \!\[extra\](bad) \#\# Heading \<img\> \{unsafe\}`,
    ),
  );
  assert.deepEqual(
    reportImageBlocks(result).flatMap((row) => row.images),
    [
      {
        caption: attack.replace("\n", " "),
        layout: { fileId, width: 50, align: "center" },
      },
    ],
  );
});

test("an odd number of key images leaves one independent centered figure", () => {
  const result = insertSuggestions("", figures.slice(0, 3), seriesLabels);
  const rows = reportImageBlocks(result);
  assert.deepEqual(
    rows.map((row) => row.images.length),
    [2, 1],
  );
  assert.deepEqual(
    rows.flatMap((row) => row.images.map((image) => image.layout)),
    figures
      .slice(0, 3)
      .map(({ fileId }) => ({ fileId, width: 50, align: "center" })),
  );
  assert.equal(
    prepareReportImages(result, pages.slice(0, 3)).missingImage,
    false,
  );
});

test("local CT review shows indeterminate activity until the volume is processed, while previews keep counts", async (context) => {
  const { window } = new JSDOM("<main></main>");
  const globals = {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  Object.assign(globalThis, globals);
  const container = window.document.querySelector("main")!;
  const root = createRoot(container);
  context.after(async () => {
    await act(() => root.unmount());
    window.close();
    for (const key of Object.keys(globals))
      Reflect.deleteProperty(globalThis, key);
  });
  const i18n = createInstance();
  await i18n.init({ lng: "en", resources: { en: { translation: en } } });
  const assistant: ReportAssistant = {
    id: "case",
    model: "detector",
    provider: "CT detector",
    total: 128,
    reviewed: 0,
    requested: false,
    acknowledge: () => {},
    draft: async (text) => text,
    analyze: () => new Promise(() => {}),
  };
  const render = (volume?: boolean, reviewed = 0) =>
    act(() =>
      root.render(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(StudyReview, {
            assistant: { ...assistant, volume, reviewed },
            reportId: "report",
            text: "",
            edit: () => {},
          }),
        ),
      ),
    );
  const click = () => act(() => container.querySelector("button")!.click());
  const status = () => container.querySelector('[role="status"]')?.textContent;
  const bar = () => container.querySelector('[role="progressbar"]');

  await render(true);
  assert.match(
    container.textContent,
    /Process 128 CT slices locally with CT detector/,
  );
  await click();
  assert.equal(status(), "Analyzing 128 CT slices locally…");
  assert.equal(bar(), null);
  await render(true, 128);
  assert.equal(status(), "Adding source images…");
  assert.equal(bar()?.getAttribute("aria-valuenow"), "128");
  await click();
  await render();
  assert.match(container.textContent, /CT detector will review 128 previews/);
  await click();
  assert.equal(status(), "CareAI · 0 of 128 images");
  assert.equal(bar()?.getAttribute("aria-valuenow"), "0");
});

test("a combined draft adds one plain impression, preserving existing conclusions and evidence", () => {
  const input = figures.map((figure) =>
    figure.findings.length
      ? { ...figure, impression: "Possible focus.\n## Link [x](test)" }
      : figure,
  );
  const localLabels = {
    ...labels,
    series: { ...series, impression: "Impression" },
  };
  const draft = insertSuggestions("", input, localLabels);
  assert.equal(draft.split("## Impression").length, 2);
  assert.ok(
    draft.includes(
      "## Impression\n\nPossible focus. \\#\\# Link \\[x\\](test)\n\n## Key images",
    ),
  );
  assert.equal(reportImageBlocks(draft).length, 2);
  assert.equal(insertSuggestions(draft, input, localLabels), draft);
  for (const title of ["IMPRESSION", "Conclusion:", "Impression :"]) {
    const authored =
      "## Findings\n\nMy finding.\n\n## " + title + "\n\nClinician assessment.";
    const revised = insertSuggestions(authored, input, localLabels);
    assert.ok(revised.endsWith("## " + title + "\n\nClinician assessment."));
    assert.ok(!revised.includes("Possible focus"));
    assert.equal(reportImageBlocks(revised).length, 2);
  }
});

test("paired field views carry plain captions without invented slice geometry", () => {
  const views = figures.slice(0, 2).map(({ fileId }, i) => ({
    fileId,
    findings: i ? [] : ["Selected field."],
    illustration: {
      technique: "H&E image.",
      caption: i ? "Outlines" : "Source",
    },
  }));
  const result = insertSuggestions("", views, seriesLabels);
  assert.ok(result.startsWith("## Technique\n\nH\\&E image.\n\n## Findings"));
  assert.ok(result.includes("/50/center)![Outlines](care-report-image:"));
  assert.ok(!result.includes("## Impression"));
  const existing = insertSuggestions(
    "## Findings\n\nReview in progress.",
    views,
    seriesLabels,
  );
  assert.ok(existing.includes("Review in progress."));
  assert.ok(!existing.includes("## Technique"));
  assert.equal(insertSuggestions(result, views, seriesLabels), result);
  const malicious = structuredClone(views);
  malicious[0].illustration.caption = "x](https://test.invalid)\n## heading";
  const escaped = insertSuggestions("", malicious, seriesLabels);
  assert.ok(!escaped.includes("x](https"));
  assert.ok(!escaped.includes("\n## heading"));
});
