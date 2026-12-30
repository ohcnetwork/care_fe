import { addMonths, endOfMonth, formatDate, isAfter } from "date-fns";
import type { TFunction } from "i18next";
import {
  CalendarClock,
  ChevronDown,
  CircleAlert,
  Minus,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { MonetaryDisplay } from "@/components/ui/monetary-display";
import { popoverListRowHeight } from "@/components/ui/popover-list-styles";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { OptionList } from "@/components/Common/OptionList";
import { PickerHeader } from "@/components/Common/PickerHeader";

import useBreakpoints from "@/hooks/useBreakpoints";

import { getExpirationDateThresholdForDispensing } from "@/pages/Facility/services/inventory/utils";
import { InventoryRead } from "@/types/inventory/product/inventory";
import {
  add,
  isGreaterThan,
  isValidDecimal,
  subtract,
  toString,
} from "@/Utils/decimal";
import { getExpiryStatus } from "@/Utils/inventory";

import {
  AllocationResult,
  DispenseItem,
  DispenseLotChoice,
  allocate,
  basePrice,
  formatQuantity,
  lineTotal,
  summarizeStock,
} from "./dispenseStock";

export interface DispenseRow {
  item: DispenseItem;
  /** Undefined while the stock loads. */
  lots?: InventoryRead[];
  result?: AllocationResult;
}

interface Props {
  rows: DispenseRow[];
  highlightKey: string | null;
  onChange: (key: string, patch: Partial<DispenseItem>) => void;
  onRemove: (key: string) => void;
  /** Desktop: the row whose quantity takes focus once it can be typed in. */
  focusKey?: string | null;
  onFocused?: () => void;
  /** Desktop: Enter in a quantity, done with that row. */
  onQuantityEnter?: () => void;
}

/** The items to dispense: a table from 768px, the touch cards below it. */
export function DispenseItemList(props: Props) {
  const isTable = useDispenseTable();
  return isTable ? <ItemTable {...props} /> : <ItemCards {...props} />;
}

/** Whether the items show as a table: from 768px. Under 1024px it folds
 *  expiry into the lot column and the unit price under the total. */
export function useDispenseTable() {
  return useBreakpoints({ default: false, md: true });
}

function quantityId(key: string) {
  return `dispense-${key}-quantity`;
}

function lotLabel(inventory: InventoryRead, t: TFunction) {
  return inventory.product.batch?.lot_number || t("lot");
}

function expiryLabel(inventory: InventoryRead, t: TFunction) {
  const expiry = inventory.product.expiration_date;
  return expiry
    ? t("dispense_expiry_short", { date: formatDate(expiry, "MM/yy") })
    : undefined;
}

/** "Lot A12 · Exp 08/27", or each lot auto drew from. */
function allocationSummary(row: DispenseRow, t: TFunction) {
  const allocations = row.result?.allocations.length
    ? row.result.allocations
    : rowLots(row).map((inventory) => ({ inventory, quantity: "" }));
  return allocations
    .map(({ inventory, quantity }) =>
      [
        lotLabel(inventory, t),
        allocations.length > 1 ? `× ${formatQuantity(quantity)}` : "",
        expiryLabel(inventory, t),
      ]
        .filter(Boolean)
        .join(" · "),
    )
    .join(", ");
}

function errorMessage(row: DispenseRow, t: TFunction) {
  switch (row.result?.error) {
    case "no_stock":
      return t("out_of_stock_here");
    case "over_stock":
      return t("dispense_only_available", {
        quantity: formatQuantity(row.result.available),
      });
    case "invalid_quantity":
      return t("dispense_enter_quantity");
    default:
      return undefined;
  }
}

/** Adding one to a quantity, or taking one off (never below one). */
const step = (quantity: string, by: 1 | -1) => {
  const current = isValidDecimal(quantity) ? quantity : "0";
  const next = by === 1 ? add(current, 1) : subtract(current, 1);
  return isGreaterThan(next, 0) ? toString(next) : "1";
};

/** "12 tablets": a lot's stock in its base unit. */
function stockLabel(inventory: InventoryRead, t: TFunction) {
  return `${formatQuantity(inventory.net_content)} ${
    inventory.product.product_knowledge.base_unit.display || t("units")
  }`;
}

/** Months past the dispensing cutoff in which a lot counts as short-dated:
 *  it can still go out, but may run out of date before a course ends. */
const SHORT_EXPIRY_MONTHS = 3;

function expiryTone(expiry: string): "expired" | "short" | "valid" {
  if (getExpiryStatus(expiry) === "expired") return "expired";
  const shortUntil = endOfMonth(
    addMonths(getExpirationDateThresholdForDispensing(), SHORT_EXPIRY_MONTHS),
  );
  return isAfter(new Date(expiry), shortUntil) ? "valid" : "short";
}

/**
 * A lot's expiry as a badge. Its colour says how near it is: green when well
 * within date, yellow when short-dated, red when expired, each with words
 * (and an icon), not colour alone.
 */
function ExpiryBadge({
  expiry,
  bare,
  compact,
}: {
  expiry: string;
  /** Just the date, under a column that already says "Expiry". */
  bare?: boolean;
  /** "Exp 02/2027" in its colour and icon, without the words: for the lot
   *  options, whose chosen lot's expiry column already says them. */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const date = formatDate(expiry, "MM/yyyy");
  const tone = expiryTone(expiry);
  if (tone === "valid") {
    return (
      <Badge variant="green" className="tabular-nums">
        {bare ? date : t("dispense_expiry_short", { date })}
      </Badge>
    );
  }
  const Icon = tone === "expired" ? CircleAlert : CalendarClock;
  if (bare) {
    // The date in its colour, why under it: a column only as wide as a date.
    return (
      <span className="flex flex-col items-start gap-0.5">
        <Badge
          variant={tone === "expired" ? "destructive" : "yellow"}
          className="tabular-nums"
        >
          <Icon
            data-icon="inline-start"
            aria-hidden="true"
            className="size-3"
          />
          {date}
        </Badge>
        <span
          className={cn(
            "text-xs font-medium",
            tone === "expired"
              ? "text-red-700 dark:text-red-300"
              : "text-yellow-800 dark:text-yellow-300",
          )}
        >
          {t(tone === "expired" ? "expired" : "dispense_expires_soon")}
        </span>
      </span>
    );
  }
  return (
    <Badge
      variant={tone === "expired" ? "destructive" : "yellow"}
      className="tabular-nums"
    >
      <Icon data-icon="inline-start" aria-hidden="true" className="size-3" />
      {compact ? (
        <>
          {t("dispense_expiry_short", { date })}
          <span className="sr-only">
            {", "}
            {t(tone === "expired" ? "expired" : "dispense_expires_soon")}
          </span>
        </>
      ) : (
        t(
          tone === "expired"
            ? "dispense_lot_expired"
            : "dispense_lot_expiring_soon",
          { date },
        )
      )}
    </Badge>
  );
}

/** A lot option's badges: its stock, expiry and price per unit. */
function LotMeta({ inventory }: { inventory: InventoryRead }) {
  const { t } = useTranslation();
  const expiry = inventory.product.expiration_date;
  const price = basePrice(inventory)?.amount;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant="primary" className="tabular-nums">
        {stockLabel(inventory, t)}
      </Badge>
      {expiry && <ExpiryBadge expiry={expiry} compact />}
      {price != null && (
        <Badge variant="secondary" className="tabular-nums">
          <MonetaryDisplay amount={price} /> {t("dispense_per_unit")}
        </Badge>
      )}
    </span>
  );
}

/** What auto takes the row's quantity from, earliest expiry first; the first
 *  lot alone while the quantity can't be filled. */
function autoAllocations(row: DispenseRow) {
  const lots = row.lots ?? [];
  const { allocations } = allocate(lots, "auto", row.item.quantity);
  return allocations.length
    ? allocations
    : lots.slice(0, 1).map((inventory) => ({ inventory, quantity: "" }));
}

/** The auto option's details: the total stock, the earliest expiry it
 *  reaches, the unit price, and the lots it will use, so it's clear which
 *  stock goes out. */
function AutoLotMeta({ row }: { row: DispenseRow }) {
  const { t } = useTranslation();
  const allocations = autoAllocations(row);
  if (!allocations.length) return null;
  const expiry = allocations[0].inventory.product.expiration_date;
  const price = unitPrice(allocations.map(({ inventory }) => inventory));
  const lots = allocations
    .map(({ inventory, quantity }) =>
      allocations.length > 1 && quantity
        ? `${lotLabel(inventory, t)} × ${formatQuantity(quantity)}`
        : lotLabel(inventory, t),
    )
    .join(", ");
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-1.5">
        <Badge variant="primary" className="tabular-nums">
          {totalStockLabel(row.lots ?? [], t)}
        </Badge>
        {expiry && <ExpiryBadge expiry={expiry} compact />}
        {price != null && (
          <Badge variant="secondary" className="tabular-nums">
            <UnitPrice price={price} />
            {price !== "varies" && ` ${t("dispense_per_unit")}`}
          </Badge>
        )}
      </span>
      <span className="text-sm text-muted-foreground">
        {t("dispense_lot_auto_uses", { lots })}
      </span>
    </span>
  );
}

/** "157 tablets": what a set of lots holds together. */
function totalStockLabel(lots: InventoryRead[], t: TFunction) {
  return `${formatQuantity(summarizeStock(lots).available)} ${
    lots[0]?.product.product_knowledge.base_unit.display || t("units")
  }`;
}

/** A batch number, in a fixed-width face that keeps 0 and O, 1 and I apart. */
function LotName({ name }: { name: string }) {
  return (
    <span className="min-w-0 font-mono font-medium tracking-tight break-all">
      {name}
    </span>
  );
}

/** Whether the row's lot resolves to the one lot here: auto, with one lot,
 *  draws only from it. A chosen lot that's gone resolves to none, so the
 *  picker stays to choose its replacement. */
function isSoleLot(lots: InventoryRead[], lot: DispenseLotChoice) {
  if (lots.length !== 1) return false;
  const resolved = lot === "auto" ? lots[0].id : lot;
  return resolved === lots[0].id;
}

/** The lots a row draws from: the chosen lot, or on auto those allocated
 *  (the first to expire while nothing is allocated). */
function rowLots(row: DispenseRow): InventoryRead[] {
  if (row.item.lot !== "auto") {
    const chosen = row.lots?.find(({ id }) => id === row.item.lot);
    return chosen ? [chosen] : [];
  }
  const allocated = row.result?.allocations.map(({ inventory }) => inventory);
  return allocated?.length ? allocated : (row.lots?.slice(0, 1) ?? []);
}

/** The base price the lots drawn share; "varies" when auto draws from lots
 *  priced differently, so no one figure is passed off as the unit price. */
function unitPrice(lots: InventoryRead[]): string | "varies" | undefined {
  const [first, ...rest] = lots.map(
    (inventory) => basePrice(inventory)?.amount ?? undefined,
  );
  const same = (amount: string | undefined) =>
    amount === undefined || first === undefined
      ? amount === first
      : !isGreaterThan(amount, first) && !isGreaterThan(first, amount);
  return rest.every(same) ? first : "varies";
}

function UnitPrice({ price }: { price: string | "varies" | undefined }) {
  const { t } = useTranslation();
  if (price === "varies") return <>{t("dispense_price_varies")}</>;
  return price != null ? <MonetaryDisplay amount={price} /> : <>—</>;
}

/** The lot select's trigger: the lot in use, and how much it holds. */
function LotTriggerContent({ row }: { row: DispenseRow }) {
  const { t } = useTranslation();
  const lots = rowLots(row);
  const name =
    lots.length > 1
      ? t("dispense_n_lots", { count: lots.length })
      : lots[0] && lotLabel(lots[0], t);
  // contain-inline-size: a long batch number truncates here instead of
  // widening the table's Lot column.
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 contain-inline-size">
      <span className="truncate" title={name}>
        {row.item.lot === "auto" && (
          <span className="text-muted-foreground">{t("auto")} · </span>
        )}
        <span className="font-medium">{name}</span>
      </span>
      {row.result && (
        <Badge variant="primary" className="ms-auto shrink-0">
          {t("dispense_available_quantity", {
            quantity: formatQuantity(row.result.available),
          })}
        </Badge>
      )}
    </span>
  );
}

function ItemTable({
  rows,
  highlightKey,
  onChange,
  onRemove,
  focusKey,
  onFocused,
  onQuantityEnter,
}: Props) {
  const { t } = useTranslation();
  // A new row's quantity is disabled until its lots load, so it takes focus
  // then: pick, type the quantity, Enter, search again. Not if the user has
  // moved on, typing the next search or using another control.
  const focusRow = rows.find(({ item }) => item.key === focusKey);
  const focusLots = focusRow?.lots;
  useEffect(() => {
    if (!focusKey || focusLots === undefined) return;
    onFocused?.();
    const input = document.getElementById(quantityId(focusKey));
    const active = document.activeElement;
    const free =
      !active ||
      active === document.body ||
      (active instanceof HTMLInputElement && active.value === "");
    if (focusLots.length && free && input instanceof HTMLInputElement) {
      input.focus();
      input.select();
    }
  }, [focusKey, focusLots, onFocused]);
  return (
    <Table>
      <TableHeader>
        <TableRow className="divide-x">
          <TableHead>{t("item")}</TableHead>
          <TableHead className="w-60 lg:w-72">{t("lot")}</TableHead>
          <TableHead className="hidden w-32 lg:table-cell">
            {t("expiry")}
          </TableHead>
          <TableHead className="w-28">{t("quantity")}</TableHead>
          <TableHead className="w-32 text-right">{t("total")}</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">{t("actions")}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const { item, lots, result } = row;
          const error = errorMessage(row, t);
          const errorId = `dispense-${item.key}-error`;
          const total = result ? lineTotal(result.allocations) : undefined;
          const drawn = rowLots(row);
          const price = unitPrice(drawn);
          const expiries = drawn.filter(
            (inventory) => inventory.product.expiration_date,
          );
          return (
            <TableRow
              key={item.key}
              className={cn(
                "divide-x align-top",
                item.key === highlightKey
                  ? "bg-primary-100 dark:bg-primary-400/15"
                  : "transition-colors duration-1000 motion-reduce:transition-none",
              )}
            >
              <TableCell className="py-3 whitespace-normal">
                <p className="text-base font-medium">
                  {item.productKnowledge.name}
                </p>
                {error && (
                  <p id={errorId} className="mt-1 text-sm text-destructive">
                    {error}
                  </p>
                )}
              </TableCell>
              <TableCell className="py-2 whitespace-normal">
                {lots === undefined ? (
                  <Skeleton className="h-9 w-full" />
                ) : isSoleLot(lots, item.lot) ? (
                  // One lot: nothing to choose, so it's stated, not a select.
                  // Long batch numbers wrap rather than widen the column or
                  // lose characters: they're matched against the pack.
                  <div className="flex min-h-9 items-center gap-2 text-sm">
                    <span className="sr-only">{t("lot")}: </span>
                    <span className="min-w-0 font-medium break-all">
                      {lotLabel(lots[0], t)}
                    </span>
                    <Badge variant="primary" className="shrink-0">
                      {t("dispense_available_quantity", {
                        quantity: formatQuantity(lots[0].net_content),
                      })}
                    </Badge>
                  </div>
                ) : lots.length > 0 ? (
                  <Select
                    value={item.lot}
                    onValueChange={(lot) =>
                      onChange(item.key, { lot: lot as DispenseLotChoice })
                    }
                  >
                    <SelectTrigger
                      aria-label={`${t("lot")}: ${item.productKnowledge.name}`}
                      className="w-full"
                    >
                      <LotTriggerContent row={row} />
                    </SelectTrigger>
                    <SelectContent className="max-w-md min-w-80">
                      <SelectGroup>
                        <SelectItem
                          value="auto"
                          textValue={t("dispense_lot_auto")}
                          description={<AutoLotMeta row={row} />}
                          className={popoverListRowHeight}
                        >
                          <span className="font-medium">
                            {t("dispense_lot_auto")}
                          </span>
                        </SelectItem>
                        {lots.map((inventory) => (
                          <SelectItem
                            key={inventory.id}
                            value={inventory.id}
                            textValue={lotLabel(inventory, t)}
                            description={<LotMeta inventory={inventory} />}
                            className={popoverListRowHeight}
                          >
                            <LotName name={lotLabel(inventory, t)} />
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                ) : (
                  <Badge variant="destructive">{t("out_of_stock_here")}</Badge>
                )}
                {/* Under 1024px the expiry column folds in here. */}
                {expiries.length > 0 && (
                  <span className="mt-1.5 flex flex-wrap gap-1 lg:hidden">
                    {expiries.map((inventory) => (
                      <ExpiryBadge
                        key={inventory.id}
                        expiry={inventory.product.expiration_date!}
                      />
                    ))}
                  </span>
                )}
              </TableCell>
              <TableCell className="hidden py-3 lg:table-cell">
                {drawn.length ? (
                  <span className="flex flex-col items-start gap-1">
                    {drawn.map(
                      (inventory) =>
                        inventory.product.expiration_date && (
                          <ExpiryBadge
                            key={inventory.id}
                            expiry={inventory.product.expiration_date}
                            bare
                          />
                        ),
                    )}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className="py-2">
                <Input
                  id={quantityId(item.key)}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={item.quantity}
                  disabled={!lots?.length}
                  aria-label={`${t("quantity")}: ${item.productKnowledge.name}`}
                  aria-invalid={!!error || undefined}
                  aria-describedby={error ? errorId : undefined}
                  onChange={(event) =>
                    onChange(item.key, { quantity: event.target.value })
                  }
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || !onQuantityEnter) return;
                    event.preventDefault();
                    onQuantityEnter();
                  }}
                  className="w-24"
                />
              </TableCell>
              <TableCell className="py-3 text-right text-base font-medium whitespace-normal tabular-nums">
                {total ? (
                  <MonetaryDisplay amount={total} />
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
                {/* The unit price, under the total it makes. */}
                {price != null && (
                  <p className="mt-0.5 text-xs font-normal text-muted-foreground">
                    <UnitPrice price={price} />
                    {price !== "varies" && ` ${t("dispense_per_unit")}`}
                  </p>
                )}
              </TableCell>
              <TableCell className="py-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("remove_item", {
                    name: item.productKnowledge.name,
                  })}
                  onClick={() => onRemove(item.key)}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

type Picker = { key: string; kind: "lot" } | null;

function ItemCards({ rows, highlightKey, onChange, onRemove }: Props) {
  const { t } = useTranslation();
  const [picker, setPicker] = useState<Picker>(null);
  const pickerRow = rows.find(({ item }) => item.key === picker?.key);

  return (
    <>
      <ul className="flex min-w-0 flex-col gap-2">
        {rows.map((row) => {
          const { item, lots, result } = row;
          const error = errorMessage(row, t);
          const errorId = `dispense-${item.key}-error`;
          const total = result ? lineTotal(result.allocations) : undefined;
          const hasStock = !!lots?.length;
          return (
            <li
              key={item.key}
              className={cn(
                // Lot numbers can be long unbroken codes; they wrap anywhere
                // so the card never grows wider than the screen.
                "min-w-0 rounded-lg border bg-soft-background p-3 wrap-anywhere",
                error && "border-destructive",
                item.key === highlightKey
                  ? "bg-primary-100 dark:bg-primary-400/15"
                  : "transition-colors duration-1000 motion-reduce:transition-none",
              )}
            >
              <div className="flex items-baseline gap-3">
                <p className="min-w-0 flex-1 text-base font-medium">
                  {item.productKnowledge.name}
                </p>
                {total ? (
                  <span className="shrink-0 text-base font-medium tabular-nums">
                    <MonetaryDisplay amount={total} />
                  </span>
                ) : null}
              </div>

              {lots === undefined ? (
                <Skeleton className="my-2.5 h-5 w-40" />
              ) : isSoleLot(lots, item.lot) ? (
                // One lot here: the same field, read-only, saying why it can't change.
                <p className="my-2 flex min-h-11 items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm">
                  <span className="shrink-0 text-muted-foreground">
                    {t("lot")}
                    <span className="sr-only">: </span>
                  </span>
                  <span className="min-w-0 flex-1 text-muted-foreground">
                    {allocationSummary(row, t)}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {t("dispense_only_lot")}
                  </span>
                </p>
              ) : (
                hasStock && (
                  // Several lots: a select-style field that opens the lot picker.
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={`${t("lot")}: ${item.productKnowledge.name}`}
                    className="my-2 flex min-h-11 w-full items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-left text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted"
                    onClick={() => setPicker({ key: item.key, kind: "lot" })}
                  >
                    <span className="shrink-0 text-muted-foreground">
                      {t("lot")}
                    </span>
                    <span className="min-w-0 flex-1">
                      {item.lot === "auto" && (
                        <span className="font-medium">
                          {t("auto")}
                          {allocationSummary(row, t) && " · "}
                        </span>
                      )}
                      <span className="text-muted-foreground">
                        {allocationSummary(row, t)}
                      </span>
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                  </button>
                )
              )}

              {error && (
                <p id={errorId} className="mb-1 text-sm text-destructive">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-between gap-2">
                {hasStock ? (
                  // One control with one border: step by one, or type the count.
                  <InputGroup
                    aria-label={`${t("quantity")}: ${item.productKnowledge.name}`}
                    className="w-auto shadow-none [--input-group-height:--spacing(11)] md:[--input-group-height:--spacing(11)]"
                  >
                    <InputGroupButton
                      size="icon-sm"
                      className="size-11 rounded-e-none md:size-11"
                      aria-label={t("decrease_quantity")}
                      disabled={
                        isValidDecimal(item.quantity) &&
                        !isGreaterThan(item.quantity, 1)
                      }
                      onClick={() =>
                        onChange(item.key, {
                          quantity: step(item.quantity, -1),
                        })
                      }
                    >
                      <Minus aria-hidden="true" />
                    </InputGroupButton>
                    <InputGroupInput
                      type="number"
                      inputMode="numeric"
                      enterKeyHint="done"
                      min={1}
                      value={item.quantity}
                      aria-label={t("quantity")}
                      aria-invalid={!!error || undefined}
                      aria-describedby={error ? errorId : undefined}
                      onChange={(event) =>
                        onChange(item.key, { quantity: event.target.value })
                      }
                      onFocus={(event) => event.target.select()}
                      className="h-full w-14 flex-none border-x border-input px-1 text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                    <InputGroupButton
                      size="icon-sm"
                      className="size-11 rounded-s-none md:size-11"
                      aria-label={t("increase_quantity")}
                      onClick={() =>
                        onChange(item.key, { quantity: step(item.quantity, 1) })
                      }
                    >
                      <Plus aria-hidden="true" />
                    </InputGroupButton>
                  </InputGroup>
                ) : (
                  <span />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-lg"
                  className="-me-2 text-muted-foreground"
                  aria-label={t("remove_item", {
                    name: item.productKnowledge.name,
                  })}
                  onClick={() => onRemove(item.key)}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <Drawer
        open={picker?.kind === "lot" && !!pickerRow}
        onOpenChange={(open) => !open && setPicker(null)}
      >
        <DrawerContent>
          {pickerRow && (
            <LotPicker
              row={pickerRow}
              onPick={(lot) => {
                onChange(pickerRow.item.key, { lot });
                setPicker(null);
              }}
            />
          )}
        </DrawerContent>
      </Drawer>
    </>
  );
}

function LotPicker({
  row,
  onPick,
}: {
  row: DispenseRow;
  onPick: (lot: DispenseLotChoice) => void;
}) {
  const { t } = useTranslation();
  const options = [
    {
      value: "auto",
      label: t("dispense_lot_auto"),
      description: <AutoLotMeta row={row} />,
    },
    ...(row.lots ?? []).map((inventory) => ({
      value: inventory.id,
      label: lotLabel(inventory, t),
      description: <LotMeta inventory={inventory} />,
    })),
  ];
  return (
    <>
      <PickerHeader
        title={t("lot")}
        description={row.item.productKnowledge.name}
      />
      <div className="overflow-y-auto px-2 pb-4">
        <OptionList value={row.item.lot} options={options} onPick={onPick} />
      </div>
    </>
  );
}
