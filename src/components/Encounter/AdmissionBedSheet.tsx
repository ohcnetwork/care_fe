import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import { useLocationNavigation } from "@/components/Location/hooks/useLocationNavigation";
import { LocationNavigation } from "@/components/Location/LocationNavigation";

import { LocationRead } from "@/types/location/location";

interface Props {
  facilityId: string;
  value: LocationRead | null;
  onChange: (bed: LocationRead | null) => void;
  trigger: React.ReactNode;
}

/** Picks a free bed for the admission. The caller saves it. */
export function AdmissionBedSheet({
  facilityId,
  value,
  onChange,
  trigger,
}: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const navigation = useLocationNavigation({
    facilityId,
    open,
    tab: "assign",
  });

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent size="xl" className="overflow-hidden">
        <SheetHeader>
          <SheetTitle>{t("select_bed")}</SheetTitle>
          <SheetDescription>{t("admission_bed_description")}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <LocationNavigation
            locations={navigation.allLocations}
            beds={navigation.allBeds}
            selectedLocation={navigation.selectedLocation}
            locationHistory={navigation.locationHistory}
            selectedBed={value}
            showAvailableOnly={navigation.showAvailableOnly}
            searchTerm={navigation.searchTerm}
            isLoadingLocations={navigation.isLoadingLocations}
            isLoadingBeds={navigation.isLoadingBeds}
            hasMore={
              navigation.selectedLocation
                ? navigation.hasMoreBeds
                : navigation.hasMoreLocations
            }
            onLocationClick={navigation.handleLocationClick}
            onBedSelect={onChange}
            // Only a bed still held by a discharged encounter reaches here: it
            // cannot be occupied by a new admission yet.
            onCheckBedStatus={() => toast.error(t("bed_occupied"))}
            onSearchChange={navigation.setSearchTerm}
            onSearch={navigation.handleSearch}
            onShowAvailableChange={(available) => {
              navigation.setShowAvailableOnly(available);
              navigation.setBedsPage(1);
              navigation.setAllBeds([]);
            }}
            onLoadMore={navigation.handleLoadMore}
            onGoBack={navigation.goBack}
            onClearSelection={() => onChange(null)}
          />
        </SheetBody>
        <SheetFooter>
          <SheetClose asChild>
            <Button type="button">{t("done")}</Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
