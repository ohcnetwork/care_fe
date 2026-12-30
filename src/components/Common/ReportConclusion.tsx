import DOMPurify from "dompurify";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { ReportImageContext } from "@/components/Common/reportImageContext";
import { ReportImageFigure } from "@/components/Common/ReportImageFigure";

import { richTextMarkdown } from "@/Utils/markdown";
import { reportImageBlocks, reportImageCaption } from "@/Utils/reportImage";

interface ReportConclusionProps {
  reportId: string;
  content: string;
  className?: string;
}

function renderConclusion(
  content: string,
  unavailable: string,
  className?: string,
) {
  // Resolve references across the entire document before separating figures.
  const env = {};
  const tokens = richTextMarkdown.parse(content, env);
  const parts = [];
  let at = 0;
  function addText(end: number) {
    if (at === end) return;
    const text = tokens.slice(at, end);
    // Retain the labels of legacy or unsupported images without fetching
    // their URLs. The text renderer escapes the caption as plain text.
    for (const token of text) {
      for (const child of token.children ?? []) {
        if (child.type !== "image") continue;
        child.content = [reportImageCaption(child), `[${unavailable}]`]
          .filter(Boolean)
          .join(" ");
        child.type = "text";
      }
    }
    const html = richTextMarkdown.renderer.render(
      text,
      richTextMarkdown.options,
      env,
    );
    // Images may only be displayed by ReportPicture after checking the file.
    parts.push(
      <article
        key={"text-" + at}
        className={cn("prose max-w-none dark:prose-invert", className)}
        dangerouslySetInnerHTML={{
          __html: DOMPurify.sanitize(html, { FORBID_TAGS: ["img"] }),
        }}
      />,
    );
  }
  for (const { images, tokenIndex } of reportImageBlocks(tokens)) {
    // Replace the whole paragraph (open, inline, close) with its figure.
    addText(tokenIndex - 1);
    parts.push(<ReportImageFigure key={tokenIndex} images={images} />);
    at = tokenIndex + 2;
  }
  addText(tokens.length);
  return parts;
}

export function ReportConclusion({
  reportId,
  content,
  className,
}: ReportConclusionProps) {
  const { t } = useTranslation();
  const context = useMemo(() => ({ reportId }), [reportId]);
  const parts = useMemo(
    () => renderConclusion(content, t("report_image_unavailable"), className),
    [content, className, t],
  );
  return (
    <ReportImageContext.Provider value={context}>
      {parts}
    </ReportImageContext.Provider>
  );
}
