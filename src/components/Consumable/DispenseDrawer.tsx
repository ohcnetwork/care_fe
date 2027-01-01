import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import careConfig from "@careConfig";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { MonetaryDisplay } from "@/components/ui/monetary-display";
import { Spinner } from "@/components/ui/spinner";

import { ButtonLink } from "@/components/Common/ButtonLink";
import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";

import useBreakpoints from "@/hooks/useBreakpoints";

import { useShortcutSubContext } from "@/context/ShortcutContext";
import useCurrentFacility from "@/pages/Facility/utils/useCurrentFacility";
import {
  ChargeItemBatchResponse,
  ChargeItemRead,
  extractChargeItemsFromBatchResponse,
} from "@/types/billing/chargeItem/chargeItem";
import {
  DispenseOrderBatchResponse,
  DispenseOrderStatus,
  extractDispenseOrderFromBatchResponse,
} from "@/types/emr/dispenseOrder/dispenseOrder";
import dispenseOrderApi from "@/types/emr/dispenseOrder/dispenseOrderApi";
import {
  MedicationDispenseCreate,
  MedicationDispenseStatus,
} from "@/types/emr/medicationDispense/medicationDispense";
import medicationDispenseApi from "@/types/emr/medicationDispense/medicationDispenseApi";
import { MedicationCategory } from "@/types/emr/medicationRequest/medicationRequest";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";
import { LocationRead } from "@/types/location/location";
import { add, toString } from "@/Utils/decimal";
import { BatchRequestObject, useBatchRequest } from "@/Utils/request/batch";
import mutate from "@/Utils/request/mutate";
import { generateAlternateIdentifier } from "@/Utils/utils";

import { isAddItemShortcut } from "@/components/Common/addItemShortcut";
import {
  DispenseItemList,
  DispenseRow,
  useDispenseTable,
} from "./DispenseItemList";
import { DispenseItemSearch } from "./DispenseItemSearch";
import {
  DispenseLocationChip,
  DispenseLocationList,
  useAutoDispenseLocation,
  useDispenseLocationRecents,
} from "./DispenseLocationPicker";
import {
  DispenseItem,
  allocate,
  dispenseInventoryQuery,
  lineTotal,
} from "./dispenseStock";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  encounterId: string;
  /** Skips choosing a location. Without it, the drawer uses the last one
   *  used (or the user's only one), else asks first. */
  initialLocation?: LocationRead;
  /** With auto-invoicing on, called instead of showing the summary; the
   *  drawer then closes itself. */
  onDispenseComplete?: (chargeItems: ChargeItemRead[]) => void;
  /** The summary's "Create invoice". */
  onCreateInvoice?: (chargeItems: ChargeItemRead[]) => void;
  isCreatingInvoice?: boolean;
}

interface Summary {
  count: number;
  total?: string;
  location: LocationRead;
  dispenseOrderId?: string;
  chargeItems: ChargeItemRead[];
}

export default function DispenseDrawer({
  open,
  onOpenChange,
  patientId: _patientId,
  encounterId,
  initialLocation,
  onDispenseComplete,
  onCreateInvoice,
  isCreatingInvoice,
}: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { facilityId } = useCurrentFacility();
  const isMobile = useBreakpoints({ default: true, md: false });

  const [alternateIdentifier, setAlternateIdentifier] = useState(() =>
    generateAlternateIdentifier(encounterId),
  );
  // Each opening gets a new identifier, so it also tells sessions apart: a
  // dispense finishing after a reopen must not touch the new session.
  const sessionRef = useRef(alternateIdentifier);
  useEffect(() => {
    sessionRef.current = alternateIdentifier;
  }, [alternateIdentifier]);
  const [chosenLocation, setChosenLocation] = useState(initialLocation);
  const [items, setItems] = useState<DispenseItem[]>([]);
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  // Desktop: the row whose quantity takes focus once added.
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const clearFocusKey = useCallback(() => setFocusKey(null), []);
  const searchRef = useRef<HTMLInputElement>(null);
  const isTable = useDispenseTable();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [switchWarningOpen, setSwitchWarningOpen] = useState(false);
  const [discardWarningOpen, setDiscardWarningOpen] = useState(false);

  const { recents, remember } = useDispenseLocationRecents(facilityId);
  const auto = useAutoDispenseLocation(
    facilityId,
    recents[0],
    open && !chosenLocation,
  );
  const location = chosenLocation ?? auto.location;

  // Each opening is a new dispense session, so a new dispense order.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setAlternateIdentifier(generateAlternateIdentifier(encounterId));
      setChosenLocation(initialLocation);
      setItems([]);
      setSummary(null);
    }
  }

  useEffect(() => {
    if (!highlightKey) return;
    const timer = setTimeout(() => setHighlightKey(null), 1500);
    return () => clearTimeout(timer);
  }, [highlightKey]);

  const productIds = [
    ...new Set(items.map(({ productKnowledge }) => productKnowledge.id)),
  ];
  const lotQueries = useQueries({
    queries: productIds.map((id) => ({
      ...dispenseInventoryQuery(facilityId, location?.id ?? "", id),
      enabled: !!location,
    })),
  });
  const lotsById = Object.fromEntries(
    productIds.map((id, index) => [id, lotQueries[index]?.data]),
  );

  const rows: DispenseRow[] = items.map((item) => {
    const lots = lotsById[item.productKnowledge.id];
    return {
      item,
      lots,
      result: lots ? allocate(lots, item.lot, item.quantity) : undefined,
    };
  });
  const ready = rows.length > 0 && rows.every((row) => row.result);
  const valid = ready && rows.every((row) => !row.result?.error);
  const lineTotals = rows
    .map((row) => (row.result ? lineTotal(row.result.allocations) : undefined))
    .filter((total) => total !== undefined);
  const total = lineTotals.length ? toString(add(0, ...lineTotals)) : undefined;
  const addedIds = useMemo(
    () => new Set(items.map(({ productKnowledge }) => productKnowledge.id)),
    [items],
  );

  const addItem = (productKnowledge: ProductKnowledgeBase) => {
    const existing = items.find(
      (item) => item.productKnowledge.id === productKnowledge.id,
    );
    if (existing) {
      setHighlightKey(existing.key);
      if (isTable) setFocusKey(existing.key);
      return;
    }
    const key = crypto.randomUUID();
    // The draft keeps its location: a later refetch of the automatic one
    // must not move items already allocated from it.
    if (!chosenLocation && location) setChosenLocation(location);
    setItems((current) => [
      ...current,
      { key, productKnowledge, lot: "auto", quantity: "1" },
    ]);
    setHighlightKey(key);
    if (isTable) setFocusKey(key);
  };

  const selectLocation = (next: LocationRead) => {
    if (next.id !== location?.id) setItems([]);
    setChosenLocation(next);
    setLocationPickerOpen(false);
    remember(next);
  };

  const { mutate: updateDispenseOrder } = useMutation({
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dispenseOrder"] });
    },
    mutationFn: ({
      dispenseOrderId,
      status,
    }: {
      dispenseOrderId: string;
      status: DispenseOrderStatus;
    }) =>
      mutate(dispenseOrderApi.update, {
        pathParams: { facilityId, id: dispenseOrderId },
      })({ status }),
  });

  const { mutate: dispense, isPending } = useBatchRequest({});

  /** Completes a dispense from what was submitted, not the live draft. */
  const completeDispense = (
    response: unknown,
    submitted: {
      session: string;
      location: LocationRead;
      count: number;
      total?: string;
    },
  ) => {
    const { location } = submitted;
    queryClient.invalidateQueries({ queryKey: ["inventory", location.id] });
    queryClient.invalidateQueries({ queryKey: ["medication_dispense"] });

    const chargeItems = extractChargeItemsFromBatchResponse(
      response as ChargeItemBatchResponse,
    );
    const dispenseOrder = extractDispenseOrderFromBatchResponse(
      response as DispenseOrderBatchResponse,
    );
    if (dispenseOrder) {
      updateDispenseOrder({
        dispenseOrderId: dispenseOrder.id,
        status: DispenseOrderStatus.completed,
      });
    }
    remember(location);

    const current = submitted.session === sessionRef.current;
    if (
      careConfig.enableAutoInvoiceAfterDispense &&
      chargeItems.length > 0 &&
      onDispenseComplete
    ) {
      onDispenseComplete(chargeItems);
      if (current) onOpenChange(false);
      return;
    }
    if (!current) return;
    setSummary({
      count: submitted.count,
      total: submitted.total,
      location,
      dispenseOrderId: dispenseOrder?.id,
      chargeItems,
    });
    setItems([]);
  };

  const handleDispense = () => {
    if (!location || !valid) return;
    const requests: BatchRequestObject<MedicationDispenseCreate>[] =
      rows.flatMap(({ item, result }) =>
        (result?.allocations ?? []).map(({ inventory, quantity }) => ({
          api: medicationDispenseApi.create,
          referenceId: `dispense_${item.key}_lot_${inventory.id}`,
          body: {
            status: MedicationDispenseStatus.completed,
            category: MedicationCategory.outpatient,
            when_prepared: new Date(),
            dosage_instruction: [],
            encounter: encounterId,
            location: location.id,
            authorizing_request: null,
            item: inventory.id,
            quantity,
            days_supply: "1",
            fully_dispensed: true,
            create_dispense_order: {
              alternate_identifier: alternateIdentifier,
            },
          },
        })),
      );
    const submitted = {
      session: alternateIdentifier,
      location,
      count: items.length,
      total,
    };
    dispense(requests, {
      onSuccess: (response) => completeDispense(response, submitted),
    });
  };

  // Closing with items in the dispense asks first.
  const handleOpenChange = (next: boolean) => {
    if (!next && items.length > 0 && !isPending) {
      setDiscardWarningOpen(true);
      return;
    }
    onOpenChange(next);
  };

  const handleLocationPickerOpenChange = (next: boolean) => {
    if (next && isPending) return;
    if (next && items.length > 0) {
      setSwitchWarningOpen(true);
      return;
    }
    setLocationPickerOpen(next);
  };

  const itemCount = t("dispense_n_items", { count: items.length });

  const locationChip = location && !summary && (
    <DispenseLocationChip
      facilityId={facilityId}
      location={location}
      recents={recents}
      onSelect={selectLocation}
      open={locationPickerOpen}
      onOpenChange={handleLocationPickerOpenChange}
    />
  );

  return (
    <Drawer open={open} onOpenChange={handleOpenChange}>
      <DrawerContent
        // A full-height work surface on every screen: a dispense is a table
        // of items, so on desktop it takes the room a page would.
        height="full"
        data-base-ui-swipe-ignore={items.length > 0 ? "" : undefined}
        className="p-0"
        // Capture, before a focused lot select reads Shift+A as typing "A".
        onKeyDownCapture={(event) => {
          const search = searchRef.current;
          if (!search || search.disabled || !isAddItemShortcut(event)) return;
          event.preventDefault();
          event.stopPropagation();
          search.focus({ preventScroll: true });
          // The field opens its list on click.
          search.click();
          search.scrollIntoView({ block: "nearest" });
        }}
      >
        <DispenseShortcutScope />
        <DrawerHeader
          showCloseButton
          className={cn(
            "w-full py-3 md:py-3",
            // On desktop the title and close button line up with the content
            // column below (the location list, or the items), not the screen's
            // edges. The rule under the header still spans the drawer.
            !summary && !location
              ? "md:px-[max(1rem,calc((100%_-_42rem)/2_+_0.5rem))]"
              : "md:px-[max(1rem,calc((100%_-_80rem)/2_+_1rem))]",
            // On a phone a search screen follows the title without a rule, as
            // the medication search.
            (!isMobile || !!summary || items.length > 0) && "border-b",
          )}
        >
          {/* The location shares the title's row, so on a phone the results
              keep the room above the keyboard and the location stays in view. */}
          <div className="flex min-w-0 items-center gap-3">
            <DrawerTitle className="shrink-0 text-lg">
              {t("dispense")}
            </DrawerTitle>
            {locationChip}
          </div>
          {!location && !auto.isResolving && (
            <DrawerDescription className="text-left">
              {t("dispense_choose_location")}
            </DrawerDescription>
          )}
        </DrawerHeader>

        {summary ? (
          <DispenseSummary
            summary={summary}
            facilityId={facilityId}
            onCreateInvoice={onCreateInvoice}
            isCreatingInvoice={isCreatingInvoice}
            onDone={() => onOpenChange(false)}
          />
        ) : !location ? (
          auto.isResolving ? (
            <div
              role="status"
              className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"
            >
              <Spinner className="size-4" />
              {t("loading")}
            </div>
          ) : (
            <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
              <DispenseLocationList
                facilityId={facilityId}
                recents={recents}
                onSelect={selectLocation}
                inDrawer
              />
            </div>
          )
        ) : isMobile && items.length === 0 ? (
          // Nothing added yet: the search is the screen, so the first item is one tap.
          <div className="flex min-h-0 w-full flex-1 flex-col">
            <DrawerDescription className="sr-only">
              {t("dispense_empty_hint")}
            </DrawerDescription>
            <DispenseItemSearch
              key={location.id}
              facilityId={facilityId}
              locationId={location.id}
              addedIds={addedIds}
              onAdd={addItem}
              inline
            />
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {/* The drawer spans the screen; the items take up to 80rem of it,
                  room for every column without stretching a row past reading. */}
              <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 p-3 md:p-4">
                {items.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    {t("dispense_empty_hint")}
                  </p>
                )}
                {items.length > 0 && (
                  // The submitted dispense owns the draft until it completes.
                  <div inert={isPending} className="contents">
                    <DispenseItemList
                      rows={rows}
                      highlightKey={highlightKey}
                      focusKey={focusKey}
                      onFocused={clearFocusKey}
                      onQuantityEnter={() =>
                        searchRef.current?.focus({ preventScroll: true })
                      }
                      onChange={(key, patch) =>
                        setItems((current) =>
                          current.map((item) =>
                            item.key === key ? { ...item, ...patch } : item,
                          ),
                        )
                      }
                      onRemove={(key) =>
                        setItems((current) =>
                          current.filter((item) => item.key !== key),
                        )
                      }
                    />
                  </div>
                )}
                {!isMobile && (
                  <DispenseItemSearch
                    key={location.id}
                    facilityId={facilityId}
                    locationId={location.id}
                    addedIds={addedIds}
                    onAdd={addItem}
                    autoOpen={items.length === 0}
                    disabled={isPending}
                    searchRef={searchRef}
                  />
                )}
              </div>
            </div>
            {items.length > 0 && (
              <DrawerFooter className="max-w-none p-3 md:px-0 md:py-4">
                {/* Padded inside the column, as the items above, so the total
                    and the button line up with the table's edges. */}
                <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 md:flex-row md:items-center md:px-4">
                  {isMobile && (
                    <DispenseItemSearch
                      facilityId={facilityId}
                      locationId={location.id}
                      addedIds={addedIds}
                      onAdd={addItem}
                      disabled={isPending}
                    />
                  )}
                  {items.length > 0 && (
                    <>
                      {/* Phone: a receipt line, the count and the total at
                          either end; desktop: inline beside the button. */}
                      <p className="flex items-baseline justify-between gap-1.5 text-sm text-muted-foreground md:me-auto md:justify-start">
                        <span>{itemCount}</span>
                        {total && (
                          <>
                            <span
                              aria-hidden="true"
                              className="hidden md:inline"
                            >
                              ·
                            </span>
                            <span className="text-base font-semibold text-foreground tabular-nums">
                              <MonetaryDisplay amount={total} />
                            </span>
                          </>
                        )}
                      </p>
                      <Button
                        type="button"
                        onClick={handleDispense}
                        disabled={!valid || isPending}
                        className="md:min-w-48"
                      >
                        {isPending && <Spinner className="size-4" />}
                        {t("dispense_items_action", { count: items.length })}
                      </Button>
                    </>
                  )}
                </div>
              </DrawerFooter>
            )}
          </>
        )}

        <ConfirmActionDialog
          open={switchWarningOpen}
          onOpenChange={setSwitchWarningOpen}
          title={t("change_location_confirm")}
          description={
            <Trans
              i18nKey="items_added_current_location_warning"
              components={{ strong: <strong className="font-semibold" /> }}
              values={{ location: location?.name }}
            />
          }
          confirmText={t("discard_and_switch")}
          cancelText={t("stay_here")}
          variant="destructive"
          onConfirm={() => {
            setSwitchWarningOpen(false);
            setItems([]);
            setLocationPickerOpen(true);
          }}
        />
        <ConfirmActionDialog
          open={discardWarningOpen}
          onOpenChange={setDiscardWarningOpen}
          title={t("dispense_discard_title")}
          description={t("dispense_discard_description", {
            count: items.length,
          })}
          confirmText={t("discard")}
          cancelText={t("keep_editing")}
          variant="destructive"
          onConfirm={() => {
            setDiscardWarningOpen(false);
            setItems([]);
            onOpenChange(false);
          }}
        />
      </DrawerContent>
    </Drawer>
  );
}

/** Takes over the page's shortcuts only while the drawer is open: the
 *  drawer stays mounted when closed. */
function DispenseShortcutScope() {
  useShortcutSubContext("patient:search:-global", { ignoreInputFields: true });
  return null;
}

// A location's pharmacy pages, where a dispense order opens, are blocked when
// it uses no inventory (src/routes/_app/facility.$facilityId.locations.$locationId.tsx).
// Stock can still be dispensed from it, so this only decides the link.
function hasPharmacyPages(location: LocationRead) {
  return (location.inventory_usage ?? "none") !== "none";
}

function DispenseSummary({
  summary,
  facilityId,
  onCreateInvoice,
  isCreatingInvoice,
  onDone,
}: {
  summary: Summary;
  facilityId: string;
  onCreateInvoice?: (chargeItems: ChargeItemRead[]) => void;
  isCreatingInvoice?: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const isMobile = useBreakpoints({ default: true, md: false });
  const actions = (
    <div className="mx-auto flex w-full max-w-md flex-col gap-2 md:flex-row-reverse">
      <Button type="button" onClick={onDone} className="md:flex-1">
        {t("done")}
      </Button>
      {onCreateInvoice && summary.chargeItems.length > 0 && (
        <Button
          type="button"
          variant="outline"
          disabled={isCreatingInvoice}
          onClick={() => onCreateInvoice(summary.chargeItems)}
          className="md:flex-1"
        >
          {isCreatingInvoice && <Spinner className="size-4" />}
          {t("create_invoice")}
        </Button>
      )}
      {summary.dispenseOrderId && hasPharmacyPages(summary.location) && (
        <ButtonLink
          variant="outline"
          to="/facility/$facilityId/locations/$locationId/medication_dispense/order/$dispenseOrderId"
          params={{
            facilityId,
            locationId: summary.location.id,
            dispenseOrderId: summary.dispenseOrderId,
          }}
          className="md:flex-1"
        >
          {t("view_order")}
        </ButtonLink>
      )}
    </div>
  );
  return (
    <>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
        <div role="status" className="flex flex-col items-center gap-2">
          <CircleCheck aria-hidden="true" className="size-10 text-primary" />
          <p className="text-lg font-semibold">
            {t("items_dispensed_successfully")}
          </p>
          <p className="text-sm text-muted-foreground">
            {[
              t("dispense_n_items", { count: summary.count }),
              summary.location.name,
            ].join(" · ")}
            {summary.total && (
              <>
                {" · "}
                <MonetaryDisplay amount={summary.total} />
              </>
            )}
          </p>
        </div>
        {/* Desktop: the next steps sit right under the result. Mobile keeps
            them in the footer, within thumb reach. */}
        {!isMobile && actions}
      </div>
      {isMobile && (
        <DrawerFooter className="max-w-none p-3">{actions}</DrawerFooter>
      )}
    </>
  );
}
