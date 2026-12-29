import TagBadge from "@/components/Tags/TagBadge";
import { cn } from "@/lib/utils";
import {
  getPatientTags,
  PatientListRead,
  PatientRead,
  PublicPatientRead,
} from "@/types/emr/patient/patient";
import { useTranslation } from "react-i18next";

interface PatientTagsDisplayProps {
  patient: PublicPatientRead | PatientListRead | PatientRead;
  showLabel?: boolean;
  className?: string;
}

export const PatientTagsDisplay = ({
  patient,
  showLabel = true,
  className,
}: PatientTagsDisplayProps) => {
  const { t } = useTranslation();

  const allTags = getPatientTags(patient);

  if (allTags.length === 0) {
    return null;
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-1 text-sm font-medium w-full",
        className,
      )}
    >
      {showLabel && <span className="text-gray-700">{t("patient_tags")}:</span>}
      <div className="flex flex-wrap gap-2 text-sm whitespace-nowrap">
        {allTags.map((tag) => (
          <TagBadge key={tag.id} tag={tag} hierarchyDisplay />
        ))}
      </div>
    </div>
  );
};
