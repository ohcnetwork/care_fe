import { queryOptions } from "@tanstack/react-query";

import { getExpirationDateThresholdForDispensing } from "@/pages/Facility/services/inventory/utils";
import { MonetaryComponentType } from "@/types/base/monetaryComponent/monetaryComponent";
import { InventoryRead } from "@/types/inventory/product/inventory";
import inventoryApi from "@/types/inventory/product/inventoryApi";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";
import {
  add,
  decimal,
  isGreaterThan,
  isLessThan,
  isPositive,
  isValidDecimal,
  min,
  multiply,
  round,
  subtract,
  toString,
} from "@/Utils/decimal";
import { isLotAllowedForDispensing } from "@/Utils/inventory";
import query from "@/Utils/request/query";
import { PaginatedResponse } from "@/Utils/request/types";

/** "auto" draws from the earliest-expiring lots first (FEFO). */
export type DispenseLotChoice = "auto" | string;

export interface DispenseItem {
  key: string;
  productKnowledge: ProductKnowledgeBase;
  lot: DispenseLotChoice;
  quantity: string;
}

/**
 * The lots of a product at a location that can be dispensed, earliest expiry
 * first. Its key starts with ["inventory", locationId], which a dispense
 * invalidates.
 */
export const dispenseInventoryQuery = (
  facilityId: string,
  locationId: string,
  productKnowledgeId: string,
) =>
  queryOptions({
    queryKey: ["inventory", locationId, "dispense", productKnowledgeId],
    queryFn: query(inventoryApi.list, {
      pathParams: { facilityId, locationId },
      queryParams: {
        limit: 100,
        product_knowledge: productKnowledgeId,
        status: "active",
        net_content_gt: 0,
        ordering: "product__expiration_date,created_date",
        product_expiration_date_after:
          getExpirationDateThresholdForDispensing().toISOString(),
      },
    }),
    select: (response: PaginatedResponse<InventoryRead>) =>
      response.results.filter(isLotAllowedForDispensing),
  });

export interface StockSummary {
  available: string;
  /** The earliest expiry among the lots, if any lot has one. */
  expiry?: string;
}

export function summarizeStock(lots: InventoryRead[]): StockSummary {
  return {
    available: toString(add(0, ...lots.map((lot) => lot.net_content))),
    expiry: lots.find((lot) => lot.product.expiration_date)?.product
      .expiration_date,
  };
}

export interface Allocation {
  inventory: InventoryRead;
  quantity: string;
}

export type DispenseItemError = "no_stock" | "over_stock" | "invalid_quantity";

export interface AllocationResult {
  allocations: Allocation[];
  /** What the chosen lot (or all lots, on auto) holds. */
  available: string;
  error?: DispenseItemError;
}

/** Splits an item's quantity across its lots: all from the chosen lot, or
 *  earliest expiry first on auto. */
export function allocate(
  lots: InventoryRead[],
  lot: DispenseLotChoice,
  quantity: string,
): AllocationResult {
  const pool =
    lot === "auto" ? lots : lots.filter((inventory) => inventory.id === lot);
  const available = summarizeStock(pool).available;

  if (pool.length === 0)
    return { allocations: [], available, error: "no_stock" };
  // At least one, as the quantity fields' min={1}.
  if (
    !isValidDecimal(quantity) ||
    !isPositive(quantity) ||
    isLessThan(quantity, 1)
  ) {
    return { allocations: [], available, error: "invalid_quantity" };
  }
  if (isGreaterThan(quantity, available)) {
    return { allocations: [], available, error: "over_stock" };
  }

  const allocations: Allocation[] = [];
  let remaining = decimal(quantity);
  for (const inventory of pool) {
    if (!isPositive(remaining)) break;
    const take = min(remaining, inventory.net_content);
    allocations.push({ inventory, quantity: toString(take) });
    remaining = subtract(remaining, take);
  }
  return { allocations, available };
}

/** A lot's base unit price, if its charge item definition has one. */
export function basePrice(inventory: InventoryRead) {
  return inventory.product.charge_item_definition?.price_components.find(
    (component) =>
      component.monetary_component_type === MonetaryComponentType.base,
  );
}

/** The base price of every allocation, summed; undefined when none has one. */
export function lineTotal(allocations: Allocation[]): string | undefined {
  const priced = allocations
    .map(({ inventory, quantity }) => {
      const amount = basePrice(inventory)?.amount;
      return amount == null ? undefined : multiply(amount, quantity);
    })
    .filter((amount) => amount !== undefined);
  return priced.length ? toString(add(0, ...priced)) : undefined;
}

/** A quantity to show: rounded, without trailing zeros ("1", "2.5"). */
export function formatQuantity(value: string) {
  return toString(round(value));
}
