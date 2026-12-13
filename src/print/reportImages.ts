import { markdownToRichText } from "@/print/richText";
import type { FileReadMinimal } from "@/types/files/file";
import { reportImageBlocks, reportImageSrc } from "@/Utils/reportImage";

export interface ReportPage {
  fileId: string;
  path: string;
  isPdf: boolean;
}

export function activeReportFile(
  file: Pick<
    FileReadMinimal,
    "file_type" | "associating_id" | "upload_completed" | "is_archived"
  >,
  reportId: string,
) {
  return (
    file.file_type === "diagnostic_report" &&
    file.associating_id === reportId &&
    file.upload_completed &&
    !file.is_archived
  );
}

/** Resolve only raster attachments rendered for this particular report.
 * A Markdown source is an identifier, never a URL or a compiler file path.
 */
export function prepareReportImages(markdown: string, pages: ReportPage[]) {
  const images = new Map(
    pages.filter((p) => !p.isPdf).map((p) => [p.fileId, p.path]),
  );
  const used = new Set<string>();
  let missingImage = false;
  const blocks = new Map(
    reportImageBlocks(markdown).map((block) => [block.start, block]),
  );
  const text = markdownToRichText(markdown, (sources, line) => {
    if (!sources.some((src) => /^care-report-image:/i.test(src))) return null;
    const block = blocks.get(line);
    if (!block || block.images.length !== sources.length) {
      missingImage = true;
      return null;
    }
    const figures = [];
    for (const [index, { layout, caption }] of block.images.entries()) {
      const path = images.get(layout.fileId);
      if (!path || reportImageSrc(layout) !== sources[index]) {
        missingImage = true;
        return null;
      }
      figures.push({ path, caption });
    }
    // Consume both files together. A partial row must block printing.
    for (const figure of figures) used.add(figure.path);
    if (figures.length === 2) return { t: "image-row", images: figures };
    const { width, align } = block.images[0].layout;
    return { t: "image", ...figures[0], width, align };
  });
  const attachments = pages
    .map((p) => p.path)
    .filter((path) => !used.has(path));
  return { text, attachments, missingImage };
}
