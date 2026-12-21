import { HeadingNode } from "@lexical/rich-text";
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
} from "lexical";
import assert from "node:assert/strict";
import { test } from "node:test";

import { enhanceReport } from "../src/components/Common/enhanceReport";

function withText(text: string) {
  const editor = createEditor({ nodes: [HeadingNode] });
  editor.update(
    () =>
      $getRoot().append($createParagraphNode().append($createTextNode(text))),
    { discrete: true },
  );
  return editor;
}

test("Enhance only accepts whitespace changes, never new Markdown or changed measurements", async () => {
  const editor = withText("Findings: marker 3.2 mm.");
  const original = editor.getEditorState().toJSON();
  for (const response of [
    "Findings: marker 3.3 mm.",
    "Findings: marker 3.2 mm. ![x](care-report-image:example)",
    "Findings: marker 3.2 mm",
    "",
  ]) {
    await assert.rejects(
      enhanceReport(editor, async () => response, new AbortController().signal),
      /wording changed/,
    );
    assert.deepEqual(editor.getEditorState().toJSON(), original);
  }
});

test("Enhance never sends empty or oversized reports and never truncates", async () => {
  for (const original of ["", " ".repeat(20), "a".repeat(6001)]) {
    const editor = withText(original);
    await enhanceReport(
      editor,
      async () => assert.fail("unexpected request"),
      new AbortController().signal,
    );
    assert.equal(
      editor.read(() => $getRoot().getTextContent()),
      original,
    );
  }
});

test("changes in emphasis invalidate a pending Enhance request even if text is unchanged", async () => {
  const editor = withText("Findings: 2 mm.");
  const result = await enhanceReport(
    editor,
    async (text) => {
      editor.update(() => $getRoot().getAllTextNodes()[0].toggleFormat("bold"));
      return text;
    },
    new AbortController().signal,
  );
  assert.equal(result, "changed");
  editor.read(() => {
    assert.equal($getRoot().getFirstChild()?.getType(), "paragraph");
    assert.equal($getRoot().getAllTextNodes()[0].hasFormat("bold"), true);
  });
});

test("aborting discards even a late, successful proposal", async () => {
  const editor = withText("Findings: marker 3.2 mm.");
  const controller = new AbortController();
  const original = editor.getEditorState().toJSON();
  await assert.rejects(
    enhanceReport(
      editor,
      async (text) => {
        controller.abort();
        return text;
      },
      controller.signal,
    ),
    { name: "AbortError" },
  );
  assert.deepEqual(editor.getEditorState().toJSON(), original);
});

test("Enhance retains wording, inline emphasis and existing paragraph boundaries", async () => {
  const editor = withText("Clinical history: Marker 1. Marker 2.");
  editor.update(
    () => {
      const root = $getRoot();
      root.getAllTextNodes()[0].toggleFormat("bold");
      root.append(
        $createParagraphNode().append(
          $createTextNode("Impression: Uncertain."),
        ),
      );
    },
    { discrete: true },
  );
  const result = await enhanceReport(
    editor,
    async (source) => {
      assert.equal(
        source,
        "Clinical history: Marker 1. Marker 2.\n\nImpression: Uncertain.",
      );
      return "Clinical history: Marker 1.\nMarker 2. Impression: Uncertain.";
    },
    new AbortController().signal,
  );
  assert.equal(result, undefined);
  editor.read(() => {
    const blocks = $getRoot().getChildren();
    assert.deepEqual(
      blocks.map((block) => [block.getType(), block.getTextContent()]),
      [
        ["heading", "Clinical history:"],
        ["paragraph", "Marker 1."],
        ["paragraph", "Marker 2."],
        ["heading", "Impression:"],
        ["paragraph", "Uncertain."],
      ],
    );
    assert.deepEqual(
      $getRoot()
        .getAllTextNodes()
        .map((node) => node.hasFormat("bold")),
      [true, true, true, false, false],
    );
  });
  assert.equal(
    await enhanceReport(
      editor,
      async (text) => text,
      new AbortController().signal,
    ),
    "unchanged",
  );
});

test("a hard break keeps words separate even inside a potential label", async () => {
  const editor = withText("Clinical");
  editor.update(
    () => {
      $getRoot()
        .getAllTextNodes()[0]
        .getParentOrThrow()
        .append($createLineBreakNode(), $createTextNode("history: marker"));
    },
    { discrete: true },
  );
  await enhanceReport(
    editor,
    async () => "Clinical history: marker",
    new AbortController().signal,
  );
  assert.equal(
    editor.read(() => $getRoot().getTextContent()),
    "Clinical\n\nhistory: marker",
  );
});
