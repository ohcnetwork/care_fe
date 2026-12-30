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
  /^care-report-image:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/(.*))?$/;
const layoutPattern = /^(25|50|75|100)\/(left|center|right)$/;

export function parseReportImage(
  src: string | null | undefined,
): ReportImageLayout | null {
  const match = src?.match(reportImagePattern);
  const layout = match?.[2]?.match(layoutPattern);
  if (!match || !layout) return null;
  return {
    fileId: match[1],
    width: Number(layout[1]) as ReportImageLayout["width"],
    align: layout[2] as ReportImageLayout["align"],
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

function imageTokens(tokens: Token[]) {
  return tokens
    .flatMap((token) => token.children ?? [])
    .filter((child) => child.type === "image");
}

// A draft can end in an open code fence. Parse each version independently
// so unfinished Markdown cannot hide attachments in the saved report.
export function referencedReportImages(draft: string, saved?: string | null) {
  const ids = new Set<string>();
  for (const text of new Set([draft, saved])) {
    if (!text?.includes("care-report-image:")) continue;
    // An unsupported row or layout still references the underlying file.
    for (const image of imageTokens(richTextMarkdown.parse(text, {}))) {
      const match = String(image.attrGet("src") ?? "").match(
        reportImagePattern,
      );
      if (match) ids.add(match[1]);
    }
  }
  return [...ids];
}

export function belongsToReport(
  file: Pick<FileReadMinimal, "file_type" | "associating_id">,
  reportId: string,
) {
  return (
    file.file_type === "diagnostic_report" && file.associating_id === reportId
  );
}

/** An uploaded, unarchived attachment of this diagnostic report. */
export function activeReportFile(
  file: Pick<
    FileReadMinimal,
    "file_type" | "associating_id" | "upload_completed" | "is_archived"
  >,
  reportId: string,
) {
  return (
    belongsToReport(file, reportId) &&
    file.upload_completed &&
    !file.is_archived
  );
}

export function isReportImage(file: FileReadMinimal, reportId: string) {
  return (
    activeReportFile(file, reportId) &&
    /^\.?(png|jpe?g|webp|gif)$/i.test(file.extension)
  );
}

// An image outside a supported Markdown paragraph is not displayable. Keep
// malformed and missing references out of both approval and preview.
export function inspectReportImages(
  text: string,
  reportId: string,
  files: FileReadMinimal[],
) {
  const tokens = richTextMarkdown.parse(text, {});
  const ids = reportImageBlocks(tokens).flatMap(({ images }) =>
    images.map(({ layout }) => layout.fileId),
  );
  // Every image must belong to a supported row, including images pasted
  // from other editors. Captions, prose and code do not count as images.
  const references = imageTokens(tokens);
  const uniqueIds = [...new Set(ids)];
  const available = new Set(
    files
      .filter((file) => isReportImage(file, reportId))
      .map((file) => file.id),
  );
  const missing =
    ids.length !== references.length ||
    uniqueIds.some((id) => !available.has(id));
  return { ids: uniqueIds, missing };
}
