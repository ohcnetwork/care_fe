import { useTranslation } from "react-i18next";

import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import FacilityOrganizationTreeSelect from "@/pages/Facility/settings/organizations/components/FacilityOrganizationTreeSelect";
import { FacilityOrganizationRead } from "@/types/facilityOrganization/facilityOrganization";

interface Props {
  facilityId: string;
  value: FacilityOrganizationRead[];
  onChange: (organizations: FacilityOrganizationRead[]) => void;
  trigger: React.ReactNode;
}

/** Picks the departments of the admission. The caller saves them. */
export function AdmissionDepartmentsSheet({
  facilityId,
  value,
  onChange,
  trigger,
}: Props) {
  const { t } = useTranslation();

  return (
    <Sheet>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent size="md" className="overflow-hidden">
        <SheetHeader>
          <SheetTitle>{t("departments_and_teams")}</SheetTitle>
          <SheetDescription>
            {t("admission_departments_description")}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          {/* The picker lists the selected departments, with remove buttons. */}
          <FacilityOrganizationTreeSelect
            facilityId={facilityId}
            value={value.map(({ id }) => id)}
            knownOrganizations={value}
            onChange={(_, organizations) => onChange(organizations ?? [])}
            favoriteList="encounter_departments"
            // The admission form applied the preferred departments already;
            // a selection the user clears stays cleared.
            noDefaultSelection
          />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
