import { activeEditor$, readOnly$ } from "@mdxeditor/editor";
import { useCellValues } from "@mdxeditor/gurx";
import { useContext, useEffect, useRef } from "react";

import { ReportImageContext } from "@/components/Common/reportImageContext";
import { $insertReportImage } from "@/components/Common/ReportImagePlugin";

import { isReportImage } from "@/Utils/reportImage";

// The small and wide toolbars coexist in the DOM, so insert exactly once.
export function useIncomingReportImage() {
  const [editor, readOnly] = useCellValues(activeEditor$, readOnly$);
  const context = useContext(ReportImageContext);
  const inserted = useRef<string | null>(null);
  useEffect(() => {
    const incoming = context?.incoming;
    if (
      readOnly ||
      !editor?.isEditable() ||
      !incoming ||
      incoming.reportId !== context?.reportId ||
      inserted.current === incoming.id ||
      !context.files?.some(
        (file) =>
          file.id === incoming.id && isReportImage(file, incoming.reportId),
      )
    )
      return;
    inserted.current = incoming.id;
    editor.update(
      () =>
        $insertReportImage(incoming.id, incoming.caption, {
          heading: incoming.heading,
        }),
      {
        discrete: true,
      },
    );
    context.acknowledge?.();
  }, [context, editor, readOnly]);
}
