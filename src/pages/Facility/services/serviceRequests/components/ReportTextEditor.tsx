import { useRef } from "react";

import {
  RichTextEditor,
  type RichTextEditorProps,
} from "@/components/Common/RichTextEditor";

import { ReportSectionPicker } from "./ReportSectionPicker";

interface ReportTextEditorProps extends RichTextEditorProps {
  allowSections: boolean;
}

/** The report's text editor. While the text is empty, it offers section headings. */
export function ReportTextEditor({
  allowSections,
  ...props
}: ReportTextEditorProps) {
  const focusAfterInsertRef = useRef(false);
  return (
    <>
      {allowSections && !props.disabled && !props.value.trim() && (
        <ReportSectionPicker
          onApply={(markdown) => {
            focusAfterInsertRef.current = true;
            props.onChange(markdown);
          }}
        />
      )}
      <RichTextEditor {...props} focusAfterInsertRef={focusAfterInsertRef} />
    </>
  );
}
