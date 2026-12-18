import { isBefore, startOfMinute } from "date-fns";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";

import { EncounterRead } from "@/types/emr/encounter/encounter";
import {
  LocationAssociationRead,
  LocationAssociationStatus,
} from "@/types/location/association";
import { LocationRead } from "@/types/location/location";
import { BatchRequestObject } from "@/Utils/request/batch";
import { formatDateTime } from "@/Utils/utils";

import { useLocationAssignment } from "@/components/Location/hooks/useLocationAssignment";
import { useLocationDialogs } from "@/components/Location/hooks/useLocationDialogs";
import { useLocationMutations } from "@/components/Location/hooks/useLocationMutations";
import { useLocationNavigation } from "@/components/Location/hooks/useLocationNavigation";
import { LocationHistory as LocationHistoryComponent } from "@/components/Location/LocationHistory";
import {
  completeCurrentLocationAssociation,
  createDeleteLocationAssociationRequest,
  createLocationAssociationRequest,
  createLocationAssociationUpdateRequest,
  createLocationHistoryFromBed,
  createLocationUpdateOperationalStatusRequest,
  getCurrentLocations,
} from "@/components/Location/utils/locationHelpers";
import { LocationAssignmentView } from "@/components/Location/views/LocationAssignmentView";
import { LocationModifyView } from "@/components/Location/views/LocationModifyView";

interface LocationSheetProps {
  history: LocationAssociationRead[];
  facilityId: string;
  encounter: EncounterRead;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTab?: "assign" | "history";
  readOnly?: boolean;
}

export function LocationSheet({
  history,
  facilityId,
  encounter,
  open,
  onOpenChange,
  defaultTab = "assign",
  readOnly = false,
}: LocationSheetProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"assign" | "history">(defaultTab);
  const activeTab = readOnly ? "history" : tab;

  useEffect(() => {
    if (open) setTab(readOnly ? "history" : defaultTab);
  }, [open, readOnly, defaultTab, encounter.id]);

  // Custom hooks
  const navigation = useLocationNavigation({
    facilityId,
    open,
    tab: activeTab,
  });
  const assignment = useLocationAssignment();
  const dialogs = useLocationDialogs();
  const mutations = useLocationMutations(encounter.id);
  const canMutate = () => {
    if (!readOnly) return true;
    toast.error(t("permission_denied"));
    return false;
  };

  // Derived state
  const { currentLocation, reservedLocations, plannedLocations } = useMemo(
    () => getCurrentLocations(encounter),
    [encounter],
  );

  const encounterStart = encounter.period.start
    ? new Date(encounter.period.start)
    : undefined;

  const selectedBedLocation = navigation.selectedBed
    ? createLocationHistoryFromBed(
        navigation.selectedBed,
        assignment.sheetState.timeConfig,
      )
    : undefined;

  // Reset handlers
  const resetAll = () => {
    navigation.goBack();
    assignment.resetToInitial();
  };

  const handleOpenChange = (open: boolean) => {
    onOpenChange(open);
    if (!open) {
      resetAll();
    }
  };

  // Bed status check handler
  const handleCheckBedStatus = (selectedBed: LocationRead) => {
    if (!selectedBed.current_encounter) return;

    if (selectedBed.current_encounter.status === "discharged") {
      dialogs.openDischargeDialog(selectedBed);
    } else {
      dialogs.openOccupiedDialog();
    }
  };

  // Discharge dialog handler
  const handleDischargeConfirm = () => {
    if (dialogs.selectedDischargedBed) {
      navigation.setSelectedBed(dialogs.selectedDischargedBed);
      assignment.setSheetState((prev) => ({
        ...prev,
        timeConfig: {
          start: new Date(),
          end: new Date(),
          status: "planned",
        },
      }));
    }
    dialogs.closeDischargeDialog();
  };

  // Assignment action handlers
  const handleMove = () => {
    assignment.browseBeds("move");
  };

  const handleAddBed = () => {
    assignment.browseBeds("assign");
  };

  const handleCompleteBedStay = (location: LocationAssociationRead) => {
    assignment.startCompletingStay(
      location.id,
      new Date(location.start_datetime),
      new Date(),
    );
  };

  const handleUpdateTime = (location: LocationAssociationRead) => {
    assignment.startEditingTime(
      location.id,
      new Date(location.start_datetime),
      location.end_datetime ? new Date(location.end_datetime) : undefined,
      location.status,
    );
  };

  const handleAssignNowPlanned = (location: LocationAssociationRead) => {
    assignment.promotePlanned(location.id, "active");
  };

  const handleAssignNowReserved = (location: LocationAssociationRead) => {
    assignment.promoteReserved(location.id, new Date(location.start_datetime));
  };

  const handleCancelBed = (
    status: LocationAssociationStatus,
    locationToCancel: LocationAssociationRead,
  ) => {
    dialogs.openDeleteDialog(
      locationToCancel.location.id,
      locationToCancel.id,
      status,
    );
  };

  const handleConfirmDelete = async () => {
    if (!canMutate()) return;
    if (!dialogs.locationToDelete) return;

    const requests: BatchRequestObject[] = [];

    // Find the location being deleted from history
    const locationBeingDeleted = history.find(
      (loc) => loc.id === dialogs.locationToDelete?.associationId,
    );

    // Mark the deleted location as unoccupied
    if (locationBeingDeleted) {
      requests.push(
        createLocationUpdateOperationalStatusRequest(
          locationBeingDeleted.location,
          facilityId,
          "U",
        ),
      );
    }

    // Delete the location association
    requests.push(
      createDeleteLocationAssociationRequest(
        dialogs.locationToDelete.locationId,
        dialogs.locationToDelete.associationId,
        facilityId,
      ),
    );

    // Execute all requests in batch
    await mutations.executeBatch.mutateAsync(requests);

    dialogs.closeDeleteDialog();
  };

  const rejectIfBeforeEncounterStart = (start: Date) => {
    // The picker works in whole minutes, so ignore the encounter's seconds.
    if (
      !encounterStart ||
      !isBefore(startOfMinute(start), startOfMinute(encounterStart))
    )
      return false;
    toast.error(
      t("date_range_before_min", {
        date: formatDateTime(encounterStart),
      }),
    );
    return true;
  };

  // Confirm time for new/move assignment
  const handleConfirmTime = async (
    existingLocation?: LocationAssociationRead,
  ) => {
    if (!canMutate()) return;
    const action = assignment.sheetState.action;
    if (
      (action === "assign" || action === "move") &&
      rejectIfBeforeEncounterStart(assignment.sheetState.timeConfig.start)
    )
      return;
    const requests: BatchRequestObject[] = [];
    const selectedBed = navigation.selectedBed;

    // Handle current location for move/promote actions
    if (currentLocation && (action === "move" || action === "promote")) {
      // Complete current location if keepBedActive is unchecked
      if (!assignment.keepBedActive) {
        requests.push(
          completeCurrentLocationAssociation(
            currentLocation,
            facilityId,
            encounter.id,
            new Date(),
          ),
        );
        requests.push(
          createLocationUpdateOperationalStatusRequest(
            currentLocation.location,
            facilityId,
            "U",
          ),
        );
      } else {
        requests.push(
          createLocationAssociationUpdateRequest(
            currentLocation,
            {
              start: new Date(currentLocation.start_datetime),
              end: undefined,
              status: "reserved",
            },
            facilityId,
            encounter.id,
          ),
        );
      }
    }

    if (action === "assign" || action === "move") {
      // Create new location association
      if (selectedBed) {
        requests.push(
          createLocationAssociationRequest(
            selectedBed.id,
            assignment.sheetState.timeConfig,
            facilityId,
            encounter.id,
          ),
        );
        requests.push(
          createLocationUpdateOperationalStatusRequest(
            selectedBed as LocationRead,
            facilityId,
            "O",
          ),
        );
      }
    } else if (action === "promote" && existingLocation) {
      // Update planned/reserved location to active
      const isReservedPromotion = existingLocation.status === "reserved";
      requests.push(
        createLocationAssociationUpdateRequest(
          existingLocation,
          {
            start: isReservedPromotion
              ? new Date(existingLocation.start_datetime)
              : new Date(),
            status: "active",
          },
          facilityId,
          encounter.id,
        ),
      );
      requests.push(
        createLocationUpdateOperationalStatusRequest(
          existingLocation.location,
          facilityId,
          "O",
        ),
      );
    }

    if (requests.length > 0) {
      await mutations.executeBatch.mutateAsync(requests);
      resetAll();
    }
  };

  // Confirm edit for existing location
  const handleConfirmEdit = async (location: LocationAssociationRead) => {
    if (!canMutate()) return;
    // Completing a stay keeps the stored start, which the user cannot edit.
    if (
      assignment.sheetState.action !== "complete" &&
      rejectIfBeforeEncounterStart(assignment.editingState.timeConfig.start)
    )
      return;
    const requests: BatchRequestObject[] = [];

    const isUpdatingActiveLocation =
      currentLocation && currentLocation.id === location.id;

    // Complete current location if changing to a different location or changing status
    if (
      assignment.editingState.timeConfig.status === "active" &&
      currentLocation &&
      !isUpdatingActiveLocation
    ) {
      if (!assignment.keepBedActive) {
        requests.push(
          completeCurrentLocationAssociation(
            currentLocation,
            facilityId,
            encounter.id,
            new Date(),
          ),
        );
        requests.push(
          createLocationUpdateOperationalStatusRequest(
            currentLocation.location,
            facilityId,
            "U",
          ),
        );
      } else {
        requests.push(
          createLocationAssociationUpdateRequest(
            currentLocation,
            { ...assignment.editingState.timeConfig, status: "reserved" },
            facilityId,
            encounter.id,
          ),
        );
      }
    }

    // Update the selected location
    requests.push(
      createLocationAssociationUpdateRequest(
        location,
        assignment.editingState.timeConfig,
        facilityId,
        encounter.id,
      ),
    );

    // If completing an active location, also complete all reserved locations
    if (assignment.editingState.timeConfig.status === "completed") {
      if (location.status === "active") {
        requests.push(
          createLocationUpdateOperationalStatusRequest(
            location.location,
            facilityId,
            "U",
          ),
        );

        reservedLocations.forEach((reservedLocation) => {
          if (reservedLocation.status === "reserved") {
            requests.push(
              completeCurrentLocationAssociation(
                reservedLocation,
                facilityId,
                encounter.id,
                new Date(),
              ),
            );
            requests.push(
              createLocationUpdateOperationalStatusRequest(
                reservedLocation.location,
                facilityId,
                "U",
              ),
            );
          }
        });
      } else if (location.status === "reserved") {
        requests.push(
          createLocationUpdateOperationalStatusRequest(
            location.location,
            facilityId,
            "U",
          ),
        );
      }
    }

    if (requests.length > 0) {
      await mutations.executeBatch.mutateAsync(requests);
      resetAll();
    }
  };

  // Navigation handlers
  const handleAddReserved = () => {
    assignment.confirmBedSelection("reserved", !!currentLocation);
  };

  const handleScheduleForLater = () => {
    assignment.confirmBedSelection("planned", !!currentLocation);
  };

  const handleAssignNow = () => {
    assignment.confirmBedSelection("active", !!currentLocation);
  };

  const getDeleteDialogDescription = () => {
    if (dialogs.locationToDelete?.status === "active") {
      return t("are_you_sure_mark_as_error_active_bed");
    } else if (dialogs.locationToDelete?.status === "reserved") {
      return t("are_you_sure_cancel_reserved_bed");
    }
    return t("are_you_sure_cancel_planned_bed");
  };

  // Create handler objects
  const assignmentHandlers = {
    sheetState: assignment.sheetState,
    setSheetState: assignment.setSheetState,
    isPending: mutations.isPending,
    minStartTime: encounterStart,
    editingState: assignment.editingState,
    setEditingState: assignment.setEditingState,
    keepBedActive: assignment.keepBedActive,
    onKeepBedActiveChange: assignment.setKeepBedActive,
    onMove: handleMove,
    onAddBed: handleAddBed,
    onComplete: handleCompleteBedStay,
    onUpdateTime: handleUpdateTime,
    onCancelBed: handleCancelBed,
    onCancelEdit: assignment.resetEditingState,
    onConfirmEdit: handleConfirmEdit,
    onConfirmTime: handleConfirmTime,
    onAssignNowPlanned: handleAssignNowPlanned,
    onAssignNowReserved: handleAssignNowReserved,
    resetScreen: resetAll,
  };

  const navigationHandlers = {
    onLocationClick: navigation.handleLocationClick,
    onBedSelect: navigation.setSelectedBed,
    onCheckBedStatus: handleCheckBedStatus,
    onSearchChange: navigation.setSearchTerm,
    onSearch: navigation.handleSearch,
    onShowAvailableChange: (value: boolean) => {
      navigation.setShowAvailableOnly(value);
      navigation.setBedsPage(1);
      navigation.setAllBeds([]);
    },
    onLoadMore: navigation.handleLoadMore,
    onClearSelection: navigation.clearBedSelection,
    onGoBack: navigation.goBack,
    onScheduleForLater: handleScheduleForLater,
    onAddReservedBed: handleAddReserved,
    onAssignNow: handleAssignNow,
    showAvailableOnly: navigation.showAvailableOnly,
    searchTerm: navigation.searchTerm,
    isLoadingLocations: navigation.isLoadingLocations,
    isLoadingBeds: navigation.isLoadingBeds,
    hasMore: navigation.selectedLocation
      ? navigation.hasMoreBeds
      : navigation.hasMoreLocations,
  };

  // Render the appropriate screen
  const renderScreen = () => {
    switch (assignment.sheetState.screen) {
      case "modify":
        return (
          <LocationModifyView
            currentLocation={currentLocation}
            plannedLocations={plannedLocations}
            reservedLocations={reservedLocations}
            selectedBedLocation={selectedBedLocation}
            assignmentHandlers={assignmentHandlers}
          />
        );

      case "overview":
      case "assign":
      default:
        return (
          <LocationAssignmentView
            allLocations={navigation.allLocations}
            allBeds={navigation.allBeds}
            selectedLocation={navigation.selectedLocation}
            locationHistory={navigation.locationHistory}
            selectedBed={navigation.selectedBed}
            currentLocation={currentLocation}
            plannedLocations={plannedLocations}
            reservedLocations={reservedLocations}
            isPending={mutations.isPending}
            assignmentHandlers={assignmentHandlers}
            navigationHandlers={navigationHandlers}
          />
        );
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent size="xl" className="overflow-hidden">
          <SheetHeader>
            <SheetTitle>{t("update_location")}</SheetTitle>
          </SheetHeader>

          <SheetBody>
            <Tabs
              value={activeTab}
              onValueChange={(value) => setTab(value as "assign" | "history")}
            >
              <div className="max-w-full overflow-x-auto">
                <TabsList variant="line">
                  {!readOnly && (
                    <TabsTrigger value="assign">
                      {t("assign_location")}
                    </TabsTrigger>
                  )}
                  <TabsTrigger value="history">
                    {t("location_history")}
                  </TabsTrigger>
                </TabsList>
              </div>

              {!readOnly && (
                <TabsContent value="assign" className="mt-2">
                  {renderScreen()}
                </TabsContent>
              )}

              <TabsContent value="history" className="mt-2">
                <LocationHistoryComponent history={history} />
              </TabsContent>
            </Tabs>
          </SheetBody>
        </SheetContent>
      </Sheet>

      {/* Discharge Dialog */}
      <ConfirmActionDialog
        open={dialogs.showDischargeDialog && !readOnly}
        onOpenChange={(open) => {
          if (!open) {
            dialogs.closeDischargeDialog();
          }
        }}
        title={t("confirm_selection")}
        description={t("bed_available_soon_discharged_message")}
        onConfirm={handleDischargeConfirm}
        confirmText={t("proceed")}
      />

      {/* Delete Dialog */}
      <ConfirmActionDialog
        open={dialogs.showDeleteDialog && !readOnly}
        onOpenChange={(open) => {
          if (!open) {
            dialogs.closeDeleteDialog();
          }
        }}
        title={t("confirm")}
        description={getDeleteDialogDescription()}
        onConfirm={handleConfirmDelete}
        confirmText={t("confirm")}
        variant="destructive"
      />

      {/* Occupied Dialog */}
      <ConfirmActionDialog
        open={dialogs.showOccupiedDialog && !readOnly}
        onOpenChange={(open) => {
          if (!open) {
            dialogs.closeOccupiedDialog();
          }
        }}
        title={t("bed_occupied")}
        description={t("bed_unavailable_message")}
        onConfirm={dialogs.closeOccupiedDialog}
        confirmText={t("close")}
        hideCancel
      />
    </>
  );
}
