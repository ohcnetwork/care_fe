import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import { SpecimenDefinitionRead } from "@/types/emr/specimenDefinition/specimenDefinition";

import { requirementDetails } from "./specimenCollection";

/** What the specimen definition asks for, as a short list of what is set. */
export function SpecimenRequirements({
  requirement,
}: {
  requirement: SpecimenDefinitionRead;
}) {
  const { t } = useTranslation();
  const rows = requirementDetails(requirement, t);

  if (!rows.length) return null;

  return (
    <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-soft-foreground">{label}</dt>
          <dd className="text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The requirements behind an info button beside the specimen's name. */
export function SpecimenRequirementsInfo({
  requirement,
  specimenId,
}: {
  requirement: SpecimenDefinitionRead;
  specimenId?: string;
}) {
  const { t } = useTranslation();
  const hasRequirements = requirementDetails(requirement, t).length > 0;

  if (!hasRequirements && !specimenId) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          // 20px icon, 44px touch area
          className="relative size-5 text-soft-foreground after:absolute after:-inset-3 after:content-[''] hover:text-foreground"
          aria-label={specimenId ? t("specimen_details") : t("requirements")}
        >
          <Info className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-3 p-4">
        {specimenId && (
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-muted-foreground">
              {t("specimen_id")}
            </h4>
            <p className="font-mono text-sm font-medium break-all text-foreground">
              {specimenId}
            </p>
          </div>
        )}
        {hasRequirements && (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-muted-foreground">
              {t("requirements")}
            </h4>
            <SpecimenRequirements requirement={requirement} />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
