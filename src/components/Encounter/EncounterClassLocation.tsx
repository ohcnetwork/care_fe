import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";

import {
  ENCOUNTER_CLASS_ICONS,
  ENCOUNTER_CLASSES_COLORS,
  type EncounterRead,
} from "@/types/emr/encounter/encounter";
import { getLocationPath } from "@/types/location/utils";

interface EncounterClassLocationProps {
  encounter: Pick<EncounterRead, "encounter_class" | "current_location">;
  /** Badges shown beside the class. */
  children?: ReactNode;
}

export function EncounterClassLocation({
  encounter,
  children,
}: EncounterClassLocationProps) {
  const { t } = useTranslation();
  const ClassIcon = ENCOUNTER_CLASS_ICONS[encounter.encounter_class];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-1">
        <Badge
          size="sm"
          variant={ENCOUNTER_CLASSES_COLORS[encounter.encounter_class]}
        >
          <ClassIcon className="size-3" />
          {t(`encounter_class__${encounter.encounter_class}`)}
        </Badge>
        {children}
      </div>
      {encounter.current_location && (
        <div className="bg-gray-100 py-1 px-3">
          <span className="text-gray-800">
            {getLocationPath(encounter.current_location)}
          </span>
        </div>
      )}
    </div>
  );
}
