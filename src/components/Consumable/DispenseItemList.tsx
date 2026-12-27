import { formatDate } from "date-fns";
import type { TFunction } from "i18next";
import { ChevronRight, Minus, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerFooter } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { MonetaryDisplay } from "@/components/ui/monetary-display";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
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

import { InventoryRead } from "@/types/inventory/product/inventory";
import {
  add,
  isGreaterThan,
  isValidDecimal,
  subtract,
  toString,
} from "@/Utils/decimal";

import {
  AllocationResult,
  DispenseItem,
  DispenseLotChoice,
  formatQuantity,
  lineTotal,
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
}

/** The items to dispense: a table on desktop, cards on mobile. */
export function DispenseItemList(props: Props) {
  const isMobile = useBreakpoints({ default: true, md: false });
  return isMobile ? <ItemCards {...props} /> : <ItemTable {...props} />;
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
  return (row.result?.allocations ?? [])
    .map(({ inventory, quantity }) =>
      [
        lotLabel(inventory, t),
        row.result!.allocations.length > 1
          ? `× ${formatQuantity(quantity)}`
          : "",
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

function ItemTable({ rows, highlightKey, onChange, onRemove }: Props) {
  const { t } = useTranslation();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("item")}</TableHead>
          <TableHead className="w-72">{t("lot")}</TableHead>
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
          return (
            <TableRow
              key={item.key}
              className={cn(
                "align-top",
                item.key === highlightKey
                  ? "bg-primary-100 dark:bg-primary-400/15"
                  : "transition-colors duration-1000 motion-reduce:transition-none",
              )}
            >
              <TableCell className="py-3 whitespace-normal">
                <p className="font-medium">{item.productKnowledge.name}</p>
                {error && (
                  <p id={errorId} className="mt-1 text-sm text-destructive">
                    {error}
                  </p>
                )}
              </TableCell>
              <TableCell className="py-2 whitespace-normal">
                {lots === undefined ? (
                  <Skeleton className="h-9 w-full" />
                ) : lots.length > 0 ? (
                  <>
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
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">
                          {t("dispense_lot_auto")}
                        </SelectItem>
                        {lots.map((inventory) => (
                          <SelectItem key={inventory.id} value={inventory.id}>
                            {[
                              lotLabel(inventory, t),
                              expiryLabel(inventory, t),
                              t("dispense_available_quantity", {
                                quantity: formatQuantity(inventory.net_content),
                              }),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {item.lot === "auto" && allocationSummary(row, t) && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {allocationSummary(row, t)}
                      </p>
                    )}
                  </>
                ) : (
                  <span className="text-sm text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className="py-2">
                <Input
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
                  className="w-24"
                />
              </TableCell>
              <TableCell className="py-3 text-right tabular-nums">
                {total ? <MonetaryDisplay amount={total} /> : "—"}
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

type Picker = { key: string; kind: "lot" | "quantity" } | null;

function ItemCards({ rows, highlightKey, onChange, onRemove }: Props) {
  const { t } = useTranslation();
  const [picker, setPicker] = useState<Picker>(null);
  const pickerRow = rows.find(({ item }) => item.key === picker?.key);

  return (
    <>
      <ul className="flex flex-col gap-2">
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
                "rounded-lg border bg-background p-3",
                error && "border-destructive",
                item.key === highlightKey
                  ? "bg-primary-100 dark:bg-primary-400/15"
                  : "transition-colors duration-1000 motion-reduce:transition-none",
              )}
            >
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 pt-2 text-base font-medium">
                  {item.productKnowledge.name}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="-me-2 shrink-0"
                  aria-label={t("remove_item", {
                    name: item.productKnowledge.name,
                  })}
                  onClick={() => onRemove(item.key)}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>

              {lots === undefined ? (
                <Skeleton className="mt-1 h-5 w-40" />
              ) : (
                hasStock && (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    className="-mx-1 flex min-h-11 w-[calc(100%+0.5rem)] items-center gap-1 rounded-md px-1 text-left text-sm text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted"
                    onClick={() => setPicker({ key: item.key, kind: "lot" })}
                  >
                    <span className="sr-only">{t("lot")}: </span>
                    <span className="min-w-0 flex-1">
                      {item.lot === "auto" && (
                        <span className="font-medium text-foreground">
                          {t("auto")}
                          {allocationSummary(row, t) && " · "}
                        </span>
                      )}
                      {allocationSummary(row, t)}
                    </span>
                    <ChevronRight aria-hidden="true" className="size-4" />
                  </button>
                )
              )}

              {error && (
                <p id={errorId} className="mt-1 text-sm text-destructive">
                  {error}
                </p>
              )}

              {hasStock && (
                <div className="mt-2 flex items-center gap-2">
                  <div
                    role="group"
                    aria-label={`${t("quantity")}: ${item.productKnowledge.name}`}
                    className="flex items-center"
                  >
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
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
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      aria-haspopup="dialog"
                      aria-invalid={!!error || undefined}
                      aria-describedby={error ? errorId : undefined}
                      aria-label={`${t("quantity")}: ${item.quantity}`}
                      className="min-w-14 text-base tabular-nums"
                      onClick={() =>
                        setPicker({ key: item.key, kind: "quantity" })
                      }
                    >
                      {item.quantity || "—"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={t("increase_quantity")}
                      onClick={() =>
                        onChange(item.key, { quantity: step(item.quantity, 1) })
                      }
                    >
                      <Plus aria-hidden="true" />
                    </Button>
                  </div>
                  <span className="ms-auto text-base font-medium tabular-nums">
                    {total ? <MonetaryDisplay amount={total} /> : null}
                  </span>
                </div>
              )}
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

      <Drawer
        open={picker?.kind === "quantity" && !!pickerRow}
        onOpenChange={(open) => !open && setPicker(null)}
      >
        <DrawerContent>
          {pickerRow && (
            <QuantityPicker
              row={pickerRow}
              onDone={(quantity) => {
                onChange(pickerRow.item.key, { quantity });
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
      description: t("dispense_lot_auto_description"),
    },
    ...(row.lots ?? []).map((inventory) => ({
      value: inventory.id,
      label: lotLabel(inventory, t),
      description: [
        expiryLabel(inventory, t),
        t("dispense_available_quantity", {
          quantity: formatQuantity(inventory.net_content),
        }),
      ]
        .filter(Boolean)
        .join(" · "),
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

function QuantityPicker({
  row,
  onDone,
}: {
  row: DispenseRow;
  onDone: (quantity: string) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(row.item.quantity);
  const lot =
    row.item.lot === "auto"
      ? t("auto")
      : row.lots?.find(({ id }) => id === row.item.lot)?.product.batch
          ?.lot_number;
  const description = [
    row.item.productKnowledge.name,
    lot,
    row.result &&
      t("dispense_available_quantity", {
        quantity: formatQuantity(row.result.available),
      }),
  ]
    .filter(Boolean)
    .join(" · ");
  const over =
    !!row.result &&
    isValidDecimal(draft) &&
    isGreaterThan(draft, row.result.available);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onDone(draft);
      }}
    >
      <PickerHeader title={t("quantity")} description={description} />
      <div className="px-4 pb-2">
        <Input
          data-autofocus
          type="number"
          inputMode="numeric"
          enterKeyHint="done"
          min={1}
          value={draft}
          aria-label={t("quantity")}
          aria-invalid={over || undefined}
          aria-describedby={over ? "dispense-quantity-error" : undefined}
          onChange={(event) => setDraft(event.target.value)}
        />
        {over && (
          <p
            id="dispense-quantity-error"
            className="mt-1 text-sm text-destructive"
          >
            {t("dispense_only_available", {
              quantity: formatQuantity(row.result!.available),
            })}
          </p>
        )}
      </div>
      <DrawerFooter>
        <Button type="submit">{t("done")}</Button>
      </DrawerFooter>
    </form>
  );
}
