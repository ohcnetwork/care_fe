import { Search as SearchIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";

import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { Code, isOtherCode } from "@/types/base/code/code";

interface FindCodeButtonProps {
  system: string;
  /** Shown only while this is a typed-in term. */
  code: Code;
  onSelect: (code: Code) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Searches the value set again, starting from the typed-in term, so the
 * clinician can swap it for a coded one.
 */
export function FindCodeButton({
  system,
  code,
  onSelect,
  disabled,
  className,
}: FindCodeButtonProps) {
  const { t } = useTranslation();
  if (!isOtherCode(code)) return null;
  return (
    <ValueSetSelect
      system={system}
      initialSearch={code.display}
      onSelect={onSelect}
      placeholder={t("search")}
      title={t("find_code")}
      trigger={
        <Button
          type="button"
          variant="link"
          size="xs"
          disabled={disabled}
          className={cn("h-auto shrink-0 p-0 text-xs font-normal", className)}
        >
          <SearchIcon className="size-3" />
          {t("find_code")}
        </Button>
      }
    />
  );
}
