import { $createHeadingNode } from "@lexical/rich-text";
import {
  $copyNode,
  $createParagraphNode,
  $getRoot,
  $isLineBreakNode,
  $isParagraphNode,
  $isTextNode,
  HISTORY_PUSH_TAG,
  type LexicalEditor,
  type ParagraphNode,
  SKIP_DOM_SELECTION_TAG,
} from "lexical";

import type { ReportAssistant } from "@/pluginTypes";

interface Line {
  start: number;
  end: number;
  heading: boolean;
}

// Only take paragraph boundaries from the response. All text and formatting
// come from the original editor nodes, never from parsing generated Markdown.
function proposedBreaks(source: string, proposal: string) {
  const words = source.match(/\S+/g) ?? [];
  const tokens = proposal.match(/\s*\S+/g) ?? [];
  if (
    tokens.length !== words.length ||
    tokens.some((token, index) => token.trimStart() !== words[index])
  ) {
    throw new Error("Report wording changed");
  }
  const breaks = new Set<number>();
  tokens.forEach((token, index) => {
    if (/[\r\n]/.test(token)) breaks.add(index);
  });
  return breaks;
}

function paragraphLines(
  text: string,
  words: RegExpMatchArray[],
  offset: number,
  breaks: Set<number>,
) {
  const lines: Line[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const start = word.index!;
    const previous = lines.at(-1);
    if (
      previous &&
      !previous.heading &&
      !breaks.has(offset + i) &&
      !/[\r\n]/.test(text.slice(previous.end, start)) &&
      !/^(impression|conclusion):$/i.test(word[0])
    ) {
      previous.end = start + word[0].length;
      continue;
    }
    // Promote only explicit section labels, keeping the colon and case.
    if (/^clinical[ \t]+history:(?=\s|$)/i.test(text.slice(start))) i++;
    const end = words[i].index! + words[i][0].length;
    const heading =
      /^(findings|impression|conclusion|comparison|technique|clinical\s+history):$/i.test(
        text.slice(start, end),
      );
    lines.push({ start, end, heading });
  }
  return lines;
}

function $formatParagraph(paragraph: ParagraphNode, lines: Line[]) {
  if (!lines.length || (lines.length === 1 && !lines[0].heading)) return false;
  const children = paragraph.getChildren();
  // Keep links and other structured content intact. Text runs can safely be
  // split while retaining emphasis, highlights, and other inline formatting.
  if (
    children.some(
      (node) =>
        !$isLineBreakNode(node) && !($isTextNode(node) && node.isSimpleText()),
    )
  )
    return false;

  const blocks = lines.map(({ heading }) =>
    heading ? $createHeadingNode("h2") : $createParagraphNode(),
  );
  let offset = 0;
  let index = 0;
  for (const node of children) {
    const text = node.getTextContent();
    const end = offset + text.length;
    while (index < lines.length && lines[index].start < end) {
      const line = lines[index];
      if ($isTextNode(node)) {
        const from = Math.max(line.start - offset, 0);
        const to = Math.min(line.end, end) - offset;
        blocks[index].append(
          $copyNode(node).setTextContent(text.slice(from, to)),
        );
      }
      if (line.end > end) break;
      index++;
    }
    offset = end;
  }
  for (const block of blocks) paragraph.insertBefore(block);
  paragraph.remove();
  return true;
}

export async function enhanceReport(
  editor: LexicalEditor,
  draft: NonNullable<ReportAssistant["draft"]>,
  signal: AbortSignal,
) {
  if (!editor.isEditable() || editor.isComposing()) return;
  // Lexical's text excludes image captions, attachment IDs and link URLs.
  const source = editor.read(() =>
    $getRoot()
      .getTextContent()
      .trim()
      .replace(/[^\S\n]/g, " "),
  );
  if (!source) return;
  if (Array.from(source).length > 6000) return "limit";
  const original = editor.getEditorState();
  const proposal = await draft(source, signal);
  signal.throwIfAborted();

  // Flush pending changes and compare the full document, including any
  // attachment or style edits, while allowing the caret to move freely.
  const current = editor.read(() => editor.getEditorState());
  if (
    !editor.isEditable() ||
    editor.isComposing() ||
    (original !== current &&
      JSON.stringify(original.toJSON()) !== JSON.stringify(current.toJSON()))
  )
    return "changed";

  const breaks = proposedBreaks(source, proposal);
  const root = editor.getRootElement();
  const focused = root && root === root.ownerDocument.activeElement;
  let formatted = false;
  editor.update(
    () => {
      let offset = 0;
      for (const node of $getRoot().getChildren()) {
        const text = node.getTextContent();
        const words = [...text.matchAll(/\S+/g)];
        if ($isParagraphNode(node)) {
          const lines = paragraphLines(text, words, offset, breaks);
          if ($formatParagraph(node, lines)) formatted = true;
        }
        offset += words.length;
      }
    },
    {
      discrete: true,
      // Keep the native caret in sync after replacing a paragraph, without
      // stealing focus if the clinician has moved to a different control.
      tag: focused
        ? HISTORY_PUSH_TAG
        : [HISTORY_PUSH_TAG, SKIP_DOM_SELECTION_TAG],
    },
  );
  if (!formatted) return "unchanged";
}
