import DOMPurify from "dompurify";
import { useMemo } from "react";

import { cn } from "@/lib/utils";

import {
  ReportImageContext,
  type ReportImages,
} from "@/components/Common/reportImageContext";
import { ReportImageFigure } from "@/components/Common/ReportImageFigure";

import { richTextMarkdown } from "@/Utils/markdown";
import { reportImageBlocks } from "@/Utils/reportImage";

interface ReportConclusionProps {
  sources?: Pick<ReportImages, "sourceIds" | "openSource">;
  reportId: string;
  content: string;
  className?: string;
}

function renderConclusion(content: string, className?: string) {
  // Resolve references across the entire document before separating figures.
  const env = {};
  const tokens = richTextMarkdown.parse(content, env);
  const parts = [];
  let at = 0;
  function addText(end: number) {
    if (at === end) return;
    const html = richTextMarkdown.renderer.render(
      tokens.slice(at, end),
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
  sources,
}: ReportConclusionProps) {
  const { sourceIds, openSource } = sources ?? {};
  const context = useMemo(
    () => ({ reportId, sourceIds, openSource }),
    [reportId, sourceIds, openSource],
  );
  const parts = useMemo(
    () => renderConclusion(content, className),
    [content, className],
  );
  return (
    <ReportImageContext.Provider value={context}>
      {parts}
    </ReportImageContext.Provider>
  );
}
