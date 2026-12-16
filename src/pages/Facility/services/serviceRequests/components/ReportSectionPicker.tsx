import careConfig from "@careConfig";
import { ListPlus } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  RichTextEditor,
  type RichTextEditorProps,
} from "@/components/Common/RichTextEditor";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reportSectionMarkdown } from "@/Utils/reportSections";

interface ReportTextEditorProps extends RichTextEditorProps {
  allowSections: boolean;
}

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

interface ReportSectionPickerProps {
  onApply: (markdown: string) => void;
}

function ReportSectionPicker({ onApply }: ReportSectionPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState("");
  const inputId = useId();
  const markdown = reportSectionMarkdown(lines);
  const templates = careConfig.reportSectionTemplates ?? [
    {
      title: t("report_sections.brief"),
      sections: [
        t("report_sections.findings"),
        t("report_sections.impression"),
      ],
    },
    {
      title: t("report_sections.detailed"),
      sections: [
        t("report_sections.history"),
        t("report_sections.technique"),
        t("report_sections.findings"),
        t("report_sections.impression"),
      ],
    },
  ];
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ListPlus className="size-4" aria-hidden="true" />
        {t("report_sections.add")}
      </Button>
      {open && (
        <div className="space-y-2 rounded-md border bg-muted/30 p-3">
          <div className="flex flex-wrap gap-2">
            {templates.map(({ title, sections }) => (
              <Button
                key={title}
                type="button"
                variant="outline"
                size="sm"
                className="h-auto whitespace-normal"
                onClick={() => setLines(sections.join("\n"))}
              >
                {title}
              </Button>
            ))}
          </div>
          <label className="block text-sm font-medium" htmlFor={inputId}>
            {t("report_sections.label")}
          </label>
          <Textarea
            id={inputId}
            value={lines}
            rows={4}
            className="max-h-56"
            aria-invalid={!!lines.trim() && !markdown}
            onChange={(event) => setLines(event.target.value)}
          />
          {!!lines.trim() && !markdown && (
            <p role="alert" className="text-sm text-destructive">
              {t("report_sections.invalid")}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setOpen(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!markdown}
              onClick={() => {
                if (markdown) onApply(markdown);
              }}
            >
              {t("report_sections.insert")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
