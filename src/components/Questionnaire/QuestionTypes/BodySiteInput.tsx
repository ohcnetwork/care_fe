import { X } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { Code } from "@/types/base/code/code";

export function BodySiteInput({
  value,
  onChange,
  disabled,
}: {
  value?: Code | null;
  onChange: (value: Code | null) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();

  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{t("body_site")}</Label>
      <div className="flex items-center gap-1">
        <ValueSetSelect
          id={id}
          type="button"
          system="system-body-site"
          value={value}
          onSelect={onChange}
          placeholder={t("select_body_site")}
          disabled={disabled}
        />
        {value && !disabled && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("clear_body_site")}
            onClick={() => onChange(null)}
          >
            <X />
          </Button>
        )}
      </div>
    </div>
  );
}
