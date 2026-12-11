import { ChevronLeft } from "lucide-react";
import { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { drawerListHeader } from "@/components/ui/popover-list-styles";

interface MobileDrawerHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Shown as a back arrow before the title, e.g. to the previous step. */
  onBack?: () => void;
  backLabel?: string;
  /**
   * A close button at the end, on by default: every drawer of the form can
   * be left without picking, not only by swiping it down.
   */
  showCloseButton?: boolean;
}

export function MobileDrawerHeader({
  title,
  description,
  onBack,
  backLabel,
  showCloseButton = true,
}: MobileDrawerHeaderProps) {
  return (
    <DrawerHeader
      showCloseButton={showCloseButton}
      className={drawerListHeader}
    >
      <div className="flex items-center gap-1">
        {onBack && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            // 8px from the drawer's edge, as the close button at the end.
            className="-ms-2 shrink-0"
            aria-label={backLabel}
            onClick={onBack}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
        )}
        <div className="min-w-0">
          <DrawerTitle>{title}</DrawerTitle>
          {description && (
            <DrawerDescription className="text-pretty">
              {description}
            </DrawerDescription>
          )}
        </div>
      </div>
    </DrawerHeader>
  );
}
