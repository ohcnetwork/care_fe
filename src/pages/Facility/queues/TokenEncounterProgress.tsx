import { useIsMutating } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

import { tokenEncounterMutationKey } from "@/pages/Facility/queues/useOpenTokenEncounter";

/**
 * Blocks the page while a token moves in-service and its encounter opens,
 * from the first request until the page it leads to has loaded. Mount it once
 * per page, outside menus that close when an item is picked.
 */
export function TokenEncounterProgress() {
  const { t } = useTranslation();
  const isMutating =
    useIsMutating({ mutationKey: tokenEncounterMutationKey }) > 0;
  const isNavigating = useRouterState({
    select: (state) => state.status === "pending",
  });
  // Once the requests finish, it stays open while the next page loads.
  const [open, setOpen] = useState(false);
  if (isMutating && !open) setOpen(true);
  if (open && !isMutating && !isNavigating) setOpen(false);

  return (
    <Dialog open={open}>
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-xs"
        aria-busy="true"
      >
        <div className="flex items-center gap-3">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          <DialogTitle>{t("opening_encounter")}</DialogTitle>
        </div>
      </DialogContent>
    </Dialog>
  );
}
