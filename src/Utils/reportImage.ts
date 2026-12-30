import type { Token } from "markdown-it";

import type { FileReadMinimal } from "@/types/files/file";

import { richTextMarkdown } from "./markdown";

export interface ReportImageLayout {
  fileId: string;
  width: 25 | 50 | 75 | 100;
  align: "left" | "center" | "right";
}

// Only a stable file identifier and layout belong in clinical text. File bytes
// and temporary storage URLs are resolved by the authorized report view.
const reportImagePattern =
  /^care-report-image:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(25|50|75|100)\/(left|center|right)$/;

export function parseReportImage(
  src: string | null | undefined,
): ReportImageLayout | null {
  const match = src?.match(reportImagePattern);
  if (!match) return null;
  return {
    fileId: match[1],
    width: Number(match[2]) as ReportImageLayout["width"],
    align: match[3] as ReportImageLayout["align"],
  };
}

export function reportImageSrc({ fileId, width, align }: ReportImageLayout) {
  return "care-report-image:" + fileId + "/" + width + "/" + align;
}

export interface ReportImageItem {
  layout: ReportImageLayout;
  caption: string;
}

export function cleanReportImageCaption(caption: string) {
  return caption.replace(/[\r\n\u2028\u2029]+/g, " ");
}

// As with the editor's mdast alt text, keep escaped literals but drop formatting.
export function reportImageCaption(image: Token) {
  return cleanReportImageCaption(
    richTextMarkdown.renderer.renderInlineAsText(
      image.children ?? [],
      richTextMarkdown.options,
      {},
    ),
  );
}

// One standalone paragraph is one row. Two adjacent Markdown images form
// equal columns. Keep each original size and alignment when split back into separate rows.
export function reportImageBlocks(markdown: string | Token[]) {
  if (typeof markdown === "string" && !markdown.includes("care-report-image:"))
    return [];
  const tokens =
    typeof markdown === "string"
      ? richTextMarkdown.parse(markdown, {})
      : markdown;
  return tokens.flatMap((token, index) => {
    const children = token.children;
    if (
      token.type !== "inline" ||
      token.level !== 1 ||
      !token.map ||
      tokens[index - 1]?.type !== "paragraph_open" ||
      !children?.length ||
      children.length > 2
    )
      return [];
    const images: ReportImageItem[] = [];
    for (const image of children) {
      if (image.type !== "image") return [];
      const layout = parseReportImage(String(image.attrGet("src") ?? ""));
      if (!layout) return [];
      images.push({ layout, caption: reportImageCaption(image) });
    }
    return [
      { images, start: token.map[0], end: token.map[1], tokenIndex: index },
    ];
  });
}

export function isReportImage(file: FileReadMinimal, reportId: string) {
  return (
    file.associating_id === reportId &&
    file.file_type === "diagnostic_report" &&
    !file.is_archived &&
    file.upload_completed &&
    /^\.?(png|jpe?g|webp|gif)$/i.test(file.extension)
  );
}
