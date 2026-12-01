import type { Token } from "markdown-it";

import { richTextMarkdown } from "@/Utils/markdown";

/** Escapes ASCII punctuation, the only characters with meaning in Typst markup. */
const text = (value: string) => value.replace(/[!-/:-@[-`{-~]/g, "\\$&");

/** A Typst string literal. */
const string = (value: string) =>
  `"${value.replace(/[\\"]/g, "\\$&").replace(/\n/g, "\\n")}"`;

const INLINE: Record<string, string> = {
  strong_open: "#strong[",
  em_open: "#emph[",
  s_open: "#strike[",
  mark_open: "#highlight[",
  strong_close: "]",
  em_close: "]",
  s_close: "]",
  mark_close: "]",
  link_close: "]",
  softbreak: "#linebreak()",
  hardbreak: "#linebreak()",
};

function inline(tokens: Token[]): string {
  let out = "";
  let underlines = 0;
  for (const token of tokens) {
    const { type, content } = token;
    if (type in INLINE) {
      out += INLINE[type];
    } else if (type === "text" || type === "image") {
      out += text(content);
    } else if (type === "code_inline") {
      out += `#raw(${string(content)})`;
    } else if (type === "link_open") {
      out += `#link(${string(String(token.attrGet("href") ?? ""))})[`;
    } else if (content === "<u>") {
      out += "#underline[";
      underlines++;
    } else if (content === "</u>" && underlines > 0) {
      out += "]";
      underlines--;
    } else if (content.includes("task-list-item-checkbox")) {
      out += content.includes("checked") ? "\\[x\\]" : "\\[ \\]";
    }
  }
  // An `<u>` the editor never closed.
  return out + "]".repeat(underlines);
}

/** Heading sizes relative to the note's text; smaller levels stay its size. */
const HEADING_SIZES: Record<string, number> = { h1: 1.4, h2: 1.25, h3: 1.1 };

const BLOCK: Record<string, string | ((token: Token) => string)> = {
  paragraph_close: (token) => (token.hidden ? "" : "\n\n"),
  heading_open: (token) =>
    `#text(size: ${HEADING_SIZES[token.tag] ?? 1}em, weight: "semibold")[`,
  heading_close: "]\n\n",
  bullet_list_open: "#list",
  ordered_list_open: (token) => `#enum(start: ${token.attrGet("start") ?? 1})`,
  list_item_open: "[",
  list_item_close: "]",
  bullet_list_close: "",
  ordered_list_close: "",
  blockquote_open: "#quote(block: true)[",
  blockquote_close: "]\n\n",
  hr: "#line(length: 100%)\n\n",
  code_block: (token) => `#raw(block: true, ${string(token.content)})\n\n`,
  fence: (token) => `#raw(block: true, ${string(token.content)})\n\n`,
  td_close: " ",
  th_close: " ",
  tr_close: "#linebreak()",
};

/**
 * Converts rich-text Markdown, as the app shows it, to Typst markup for
 * `rich-text` in prints.
 */
export function markdownToTypst(markdown: string): string {
  return richTextMarkdown
    .parse(markdown, {})
    .map((token) => {
      if (token.type === "inline") return inline(token.children ?? []);
      const rule = BLOCK[token.type];
      return typeof rule === "function" ? rule(token) : (rule ?? "");
    })
    .join("")
    .trim();
}
