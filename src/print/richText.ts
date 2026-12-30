import type { Token } from "markdown-it";

import { richTextMarkdown } from "@/Utils/markdown";

/**
 * Rich text for prints, drawn by `rich-text` in `care.typ`. User text stays in
 * strings, so the print shows it as plain text and never runs it as code.
 */
export type PrintRichNode =
  | string
  | { t: "br" | "parbreak" | "hr" }
  | { t: "code"; text: string; block: boolean }
  | PrintRichImage
  | PrintRichImageRow
  | PrintRichContainer;

export interface PrintRichImage {
  t: "image";
  path: string;
  caption: string;
  width: 25 | 50 | 75 | 100;
  align: "left" | "center" | "right";
}

interface PrintRichImageRow {
  t: "image-row";
  images: Pick<PrintRichImage, "path" | "caption">[];
}

type PrintRichContainer =
  | {
      t: "strong" | "emph" | "strike" | "mark" | "u" | "quote" | "item";
      c: PrintRichNode[];
    }
  | { t: "h"; size: number; c: PrintRichNode[] }
  | { t: "link"; href: string; c: PrintRichNode[] }
  | { t: "list"; c: PrintRichNode[] }
  | { t: "enum"; start: number; c: PrintRichNode[] };

export type PrintRichText = PrintRichNode[];

/** Heading sizes relative to the note's text; smaller levels stay its size. */
const HEADING_SIZES: Record<string, number> = { h1: 1.4, h2: 1.25, h3: 1.1 };

/** Containers opened by `<type>_open` and closed by `<type>_close` tokens. */
const CONTAINERS: Record<string, (token: Token) => PrintRichContainer> = {
  strong: () => ({ t: "strong", c: [] }),
  em: () => ({ t: "emph", c: [] }),
  s: () => ({ t: "strike", c: [] }),
  mark: () => ({ t: "mark", c: [] }),
  link: (token) => ({
    t: "link",
    href: String(token.attrGet("href") ?? ""),
    c: [],
  }),
  heading: (token) => ({
    t: "h",
    size: HEADING_SIZES[token.tag] ?? 1,
    c: [],
  }),
  bullet_list: () => ({ t: "list", c: [] }),
  ordered_list: (token) => ({
    t: "enum",
    start: Number(token.attrGet("start") ?? 1),
    c: [],
  }),
  list_item: () => ({ t: "item", c: [] }),
  blockquote: () => ({ t: "quote", c: [] }),
};

/** Containers followed by a paragraph break. */
const BLOCKS: readonly string[] = ["h", "quote"];

/** Converts rich-text Markdown, as the app shows it, for `rich-text` in prints. */
export function markdownToRichText(
  markdown: string,
  resolveImages?: (
    sources: string[],
    line: number,
  ) => PrintRichImage | PrintRichImageRow | null,
): PrintRichText {
  const root: PrintRichNode[] = [];
  const open: PrintRichContainer[] = [];
  const add = (node: PrintRichNode) =>
    (open.length ? open[open.length - 1].c : root).push(node);
  const close = (t: PrintRichContainer["t"]) => {
    let index = open.length - 1;
    while (index >= 0 && open[index].t !== t) index--;
    // A close tag the user typed without an open tag.
    if (index < 0) return;
    open.length = index;
    if (BLOCKS.includes(t)) add({ t: "parbreak" });
  };
  const push = (node: PrintRichContainer) => {
    add(node);
    open.push(node);
  };

  const convert = (token: Token) => {
    const { type, content } = token;
    if (type === "inline") {
      // A single paragraph may represent a complete image row. Resolve it
      // once so neither half is printed separately or duplicated.
      if (resolveImages && token.children) {
        const sources = token.children
          .filter((child) => child.type === "image")
          .map((child) => String(child.attrGet("src") ?? ""));
        if (sources.length) {
          const image = resolveImages(sources, token.map?.[0] ?? -1);
          if (image) {
            add(image);
            return;
          }
        }
      }
      const depth = open.length;
      token.children?.forEach(convert);
      // Inline tags the user never closed end with their line.
      open.length = depth;
      return;
    }
    const container = type.replace(/_(open|close)$/, "");
    if (type.endsWith("_open") && container in CONTAINERS) {
      push(CONTAINERS[container](token));
    } else if (type.endsWith("_close") && container in CONTAINERS) {
      close(CONTAINERS[container](token).t);
    } else if (type === "text" || type === "image") {
      add(content);
    } else if (type === "code_inline") {
      add({ t: "code", text: content, block: false });
    } else if (type === "code_block" || type === "fence") {
      add({ t: "code", text: content, block: true });
      add({ t: "parbreak" });
    } else if (type === "softbreak" || type === "hardbreak") {
      add({ t: "br" });
    } else if (type === "paragraph_close" && !token.hidden) {
      add({ t: "parbreak" });
    } else if (type === "hr") {
      add({ t: "hr" });
      add({ t: "parbreak" });
    } else if (type === "tr_open") {
      add("| ");
    } else if (type === "td_close" || type === "th_close") {
      // Empty cells keep their place, as in the Markdown.
      add(" | ");
    } else if (type === "tr_close") {
      add({ t: "br" });
    } else if (content === "<u>") {
      push({ t: "u", c: [] });
    } else if (content === "</u>") {
      close("u");
    } else if (content.includes("task-list-item-checkbox")) {
      add(content.includes("checked") ? "[x]" : "[ ]");
    }
  };
  richTextMarkdown.parse(markdown, {}).forEach(convert);
  return root;
}
