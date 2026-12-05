import { Ban, CircleMinus, Ellipsis } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface DiagnosisActionsMenuProps {
  /** The diagnosis is on the server, so it can't be removed, only marked. */
  saved: boolean;
  enteredInError: boolean;
  disabled?: boolean;
  label: string;
  onMarkInError: () => void;
  onRemove: () => void;
}

/**
 * A diagnosis row's ⋯ menu, on the desktop table and on the mobile card:
 * Mark as entered in error for a saved diagnosis, Remove Diagnosis for a
 * new one. A saved diagnosis already marked has nothing left to do here;
 * its Verification field can take the mark back.
 */
export function DiagnosisActionsMenu({
  saved,
  enteredInError,
  disabled,
  label,
  onMarkInError,
  onRemove,
}: DiagnosisActionsMenuProps) {
  const { t } = useTranslation();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled || (saved && enteredInError)}
          aria-label={label}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {saved ? (
          <DropdownMenuItem variant="destructive" onClick={onMarkInError}>
            <Ban aria-hidden="true" />
            {t("mark_as_entered_in_error")}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem variant="destructive" onClick={onRemove}>
            <CircleMinus aria-hidden="true" />
            {t("remove_diagnosis")}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
