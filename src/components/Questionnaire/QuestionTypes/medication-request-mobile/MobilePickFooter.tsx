import { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { DrawerFooter } from "@/components/ui/drawer";

interface MobilePickFooterProps {
  /** Left of the buttons: what is picked, e.g. "2 selected" or "1 tablet". */
  status?: ReactNode;
  onClear?: () => void;
  clearDisabled?: boolean;
  onDone: () => void;
  doneLabel?: string;
  doneDisabled?: boolean;
}

/** A drawer's footer: what is picked, then Clear, then the confirm button. */
export function MobilePickFooter({
  status,
  onClear,
  clearDisabled,
  onDone,
  doneLabel,
  doneDisabled,
}: MobilePickFooterProps) {
  const { t } = useTranslation();
  return (
    <DrawerFooter className="flex-row items-center gap-2">
      <div
        role="status"
        // In line with the drawer's title and rows, 16px in.
        className="text-muted-foreground min-w-0 flex-1 truncate text-sm"
      >
        {status}
      </div>
      {onClear && (
        <Button
          type="button"
          variant="ghost"
          size="lg"
          disabled={clearDisabled}
          onClick={onClear}
        >
          {t("clear")}
        </Button>
      )}
      <Button type="button" size="lg" disabled={doneDisabled} onClick={onDone}>
        {doneLabel ?? t("done")}
      </Button>
    </DrawerFooter>
  );
}
