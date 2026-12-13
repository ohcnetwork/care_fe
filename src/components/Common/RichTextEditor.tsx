import { lazy, Suspense } from "react";

import type { ReportImages } from "@/components/Common/reportImageContext";
import { Textarea } from "@/components/ui/textarea";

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
      <RichTextEditorContent {...props} />
    </Suspense>
  );
}
