import type { ReportSuggestion } from "@/pluginTypes";
import { reportImageSrc } from "@/Utils/reportImage";

// A model may supply text, never Markdown links, headings, images or MDX.
export function plainReportText(text: string) {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[\\!#$&*<>[\]^_{}|~\x60]/g, "\\$&")
    .replace(/^([-+=])|^(\d+)([.)])(?=\s)/, (_, bullet, number, punctuation) =>
      bullet ? "\\" + bullet : number + "\\" + punctuation,
    );
}

type KeyImage = NonNullable<ReportSuggestion["keyImage"]>;
interface Labels {
  section: string;
  heading: string;
  figure: (n: number) => string;
  series?: {
    technique: string;
    impression?: string;
    acquisition: (key: KeyImage) => string;
    images: string;
    caption: (key: KeyImage) => string;
  };
}

export function insertSuggestions(
  text: string,
  suggestions: ReportSuggestion[],
  labels: Labels,
) {
  if (
    !suggestions.length ||
    text.includes(labels.heading) ||
    suggestions.some(({ fileId }) =>
      text.includes("care-report-image:" + fileId + "/"),
    )
  )
    return text;
  const sections = text.split("\n");
  const start = sections.findIndex(
    (line) =>
      /^#{1,6}\s/.test(line) &&
      line
        .replace(/^#{1,6}\s+/, "")
        .trim()
        .replace(/:$/, "")
        .toLowerCase() === labels.section.toLowerCase(),
  );
  const end = sections.findIndex(
    (line, i) =>
      i > start &&
      (start === -1
        ? /^#{1,6}\s+(impression|conclusion)\s*:?$/i
        : /^#{1,6}\s/
      ).test(line),
  );
  const at = end < 0 ? sections.length : end;
  const before = sections.slice(0, at).join("\n").trimEnd();
  const after = sections.slice(at).join("\n").trimStart();
  const series = labels.series;
  const first = suggestions[0].keyImage;
  const field = suggestions[0].illustration;
  const views =
    field?.technique.trim() &&
    suggestions.every(
      (s) =>
        !s.keyImage &&
        s.illustration?.technique === field.technique &&
        s.illustration.caption.trim(),
    );
  const technique =
    series && first && suggestions.every((s) => s.keyImage)
      ? plainReportText(series.acquisition(first))
      : field && views
        ? plainReportText(field.technique)
        : undefined;
  const illustrated = !!series && !!technique;
  const figures = suggestions.map(({ fileId, keyImage, illustration }, i) => {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(fileId))
      throw new Error("Invalid report file ID");
    const src = reportImageSrc({
      fileId,
      width: illustrated ? 50 : 75,
      align: "center",
    });
    const caption =
      illustrated && keyImage
        ? plainReportText(series.caption(keyImage))
        : illustrated && illustration
          ? plainReportText(illustration.caption)
          : labels.figure(i + 1);
    return "![" + caption + "](" + src + ")";
  });
  // CARE already represents two inline images in one paragraph as a pair.
  // Keep source files independent so either figure can still be opened or split.
  // A new impression can accompany a verified target. Preserve any section
  // the clinician added, including edits made while the model was running.
  const impression = suggestions.find(
    (s) => s.findings.length && s.impression,
  )?.impression;
  const heading = series?.impression;
  const hasImpression = sections.some((line) => {
    const name = line.match(/^#{1,6}\s+(.+?)\s*:?\s*$/)?.[1]?.toLowerCase();
    return (
      !!name &&
      (name === heading?.toLowerCase() ||
        name === "impression" ||
        name === "conclusion")
    );
  });
  const additions = illustrated
    ? [
        ...suggestions.flatMap((s) => s.findings.map(plainReportText)),
        ...(impression?.trim() && heading && !hasImpression
          ? ["## " + heading, plainReportText(impression)]
          : []),
        ...(!text.trim() ? ["## " + series.images] : []),
        ...figures.flatMap((figure, i) =>
          i % 2 ? [] : [figure + (figures[i + 1] ?? "")],
        ),
      ]
    : suggestions.flatMap(({ findings }, i) => [
        ...findings.map(plainReportText),
        figures[i],
      ]);
  return [
    before,
    ...(illustrated && !text.trim()
      ? ["## " + series.technique, technique]
      : []),
    start === -1 ? "## " + labels.section : "",
    "**" + labels.heading + "**",
    ...additions,
    after,
  ]
    .filter(Boolean)
    .join("\n\n");
}
