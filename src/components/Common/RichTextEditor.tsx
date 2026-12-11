import { lazy, Suspense } from "react";

import { Textarea } from "@/components/ui/textarea";

const loadRichTextEditorContent = () =>
  import("@/components/Common/RichTextEditorContent");

const RichTextEditorContent = lazy(loadRichTextEditorContent);

/**
 * Starts loading the editor before it is shown, so that a field opened on
 * demand takes typing at once instead of showing the plain-text fallback.
 */
export function preloadRichTextEditor() {
  void loadRichTextEditorContent();
}

export interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  /** Put the cursor in the editor once it has loaded. */
  autoFocus?: boolean;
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
