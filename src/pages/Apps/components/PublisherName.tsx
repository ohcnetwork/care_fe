import { BadgeCheck } from "lucide-react";
import { useTranslation } from "react-i18next";

import { TooltipComponent } from "@/components/ui/tooltip";

import { cn } from "@/lib/utils";
import { AppStoreOrganisation } from "@/types/appStore/appStore";

/** The publishing organisation, with a check mark when the store verified it. */
export function PublisherName({
  organisation,
  className,
}: {
  organisation: AppStoreOrganisation;
  className?: string;
}) {
  const { t } = useTranslation();

  return (
    <span
      className={cn(
        "flex min-w-0 items-center gap-1 text-sm text-muted-foreground",
        className,
      )}
    >
      <span className="truncate">{organisation.name}</span>
      {organisation.verified && (
        <TooltipComponent content={t("app_store_verified_publisher")}>
          <BadgeCheck
            aria-label={t("app_store_verified_publisher")}
            className="size-4 shrink-0 text-primary"
          />
        </TooltipComponent>
      )}
    </span>
  );
}
