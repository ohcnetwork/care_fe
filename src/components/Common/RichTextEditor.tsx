import { lazy, Suspense } from "react";

import { Textarea } from "@/components/ui/textarea";

import type { ReportImages } from "@/components/Common/reportImageContext";

import type { ReportAssistant } from "@/pluginTypes";

const RichTextEditorContent = lazy(
  () => import("@/components/Common/RichTextEditorContent"),
);

export interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  reportImages?: ReportImages;
  reportAssistant?: Pick<ReportAssistant, "id" | "provider" | "draft">;
}

export function RichTextEditor(props: RichTextEditorProps) {
  return (
    <Suspense
      fallback={
        <Textarea
          aria-label={props.label}
          aria-busy="true"
          value={props.value}
          placeholder={props.placeholder}
          // About the toolbar and the note's starting height.
          className="min-h-32"
          disabled
        />
      }
    >
      {/* MDXEditor registers nodes and visitors at mount. Reinitialize from
          the latest value when report support arrives or the report changes. */}
      <RichTextEditorContent key={props.reportImages?.reportId} {...props} />
    </Suspense>
  );
}
