import careConfig from "@careConfig";
import { ListPlus } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { reportSectionMarkdown } from "@/Utils/reportSections";

interface ReportSectionPickerProps {
  onApply: (markdown: string) => void;
}

export function ReportSectionPicker({ onApply }: ReportSectionPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState("");
  const inputId = useId();
  const errorId = useId();
  const markdown = reportSectionMarkdown(lines);
  const invalid = !!lines.trim() && !markdown;
  const templates = careConfig.reportSectionTemplates ?? [
    {
      title: t("report_sections_brief"),
      sections: [
        t("report_sections_findings"),
        t("report_sections_impression"),
      ],
    },
    {
      title: t("report_sections_detailed"),
      sections: [
        t("report_sections_history"),
        t("report_sections_technique"),
        t("report_sections_findings"),
        t("report_sections_impression"),
      ],
    },
  ];
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="space-y-2">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="outline">
          <ListPlus data-icon="inline-start" />
          {t("report_sections_add")}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-2 rounded-md border bg-soft-background p-3">
        <div className="flex flex-wrap gap-2">
          {templates.map(({ title, sections }) => (
            <Button
              key={title}
              type="button"
              variant="outline"
              size="sm"
              className="h-auto min-h-9 whitespace-normal py-1.5 max-md:min-h-11"
              onClick={() => setLines(sections.join("\n"))}
            >
              {title}
            </Button>
          ))}
        </div>
        <Label htmlFor={inputId}>{t("report_sections_label")}</Label>
        <Textarea
          id={inputId}
          value={lines}
          rows={4}
          className="max-h-56"
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          onChange={(event) => setLines(event.target.value)}
        />
        {invalid && (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {t("report_sections_invalid")}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
          >
            {t("cancel")}
          </Button>
          <Button
            type="button"
            disabled={!markdown}
            onClick={() => {
              if (markdown) onApply(markdown);
            }}
          >
            {t("report_sections_insert")}
          </Button>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
