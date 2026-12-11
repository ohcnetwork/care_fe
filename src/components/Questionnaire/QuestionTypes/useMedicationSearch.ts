import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";

import careConfig from "@careConfig";

import { useValueSetPreferences } from "@/components/Questionnaire/useValueSetPreferences";
import { useValueSetSearchResults } from "@/components/Questionnaire/useValueSetSearchResults";

import { Code, CodeConceptMinimal } from "@/types/base/code/code";
import resourceCategoryApi from "@/types/base/resourceCategory/resourceCategoryApi";
import {
  ProductKnowledgeBase,
  ProductKnowledgeStatus,
} from "@/types/inventory/productKnowledge/productKnowledge";
import productKnowledgeApi from "@/types/inventory/productKnowledge/productKnowledgeApi";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";

export const MEDICATION_SYSTEM = "system-medication";

/**
 * Where the list draws from: the inventory's products, the starred ones of
 * either kind, or the generic medicines of the catalog (the value set).
 */
export type MedicationSource = "products" | "starred" | "catalog";

export const MEDICATION_SOURCES: MedicationSource[] = [
  "products",
  "starred",
  "catalog",
];

/** The source a picker opens on, as the deployment configures it. */
export const DEFAULT_MEDICATION_SOURCE: MedicationSource =
  careConfig.medicationValueSetSelectDefaultTab === "valueset"
    ? "catalog"
    : "products";

export interface CategoryStep {
  slug: string;
  title: string;
  /** Whether it has sub-categories, whose products it also lists. */
  hasChildren: boolean;
}

export interface MedicationResultRow {
  key: string;
  title: string;
  detail?: string;
  /** A product of the inventory, or a generic medicine of the catalog. */
  source: "product" | "catalog";
  /** Already in the request. */
  listed: boolean;
  starred: boolean;
  /** Stars or unstars it; `onSuccess` once the server has the change. */
  onToggleStar?: (onSuccess: () => void) => void;
  onPick: () => void;
}

export interface MedicationResultGroup {
  key: string;
  /** Empty for the one list of a category. */
  heading: string;
  rows: MedicationResultRow[];
}

/** The medicine list loads this many at a time. */
const PAGE_SIZE = 50;
/** Before typing, starred and recent show this many each, so the folders
 *  stay near; a search matches all of them, and the Starred pill lists
 *  every starred one. */
const PINNED_LIMIT = 10;

interface ListPage {
  /** In a category: its own products, then its sub-categories'. */
  scope: "category" | "children";
  offset: number;
}

interface UseMedicationSearchOptions {
  enabled: boolean;
  source: MedicationSource;
  search: string;
  /** From the top category to the picked one; empty means every medicine. */
  categories: CategoryStep[];
  /**
   * List every product when no category is picked: for a facility without
   * categories, which has no folders to open instead.
   */
  listAll: boolean;
  facilityId?: string;
  isProductListed: (product: ProductKnowledgeBase) => boolean;
  isCodeListed: (code: Code) => boolean;
  onPickProduct: (product: ProductKnowledgeBase) => void;
  onPickCode: (code: Code) => void;
}

type FavoriteList = "favorites" | "recent";

const asList = (
  data:
    ProductKnowledgeBase[] | { results?: ProductKnowledgeBase[] } | undefined,
) => (Array.isArray(data) ? data : (data?.results ?? []));

/**
 * The medicines of one source.
 *
 * - Products: starred and recently used; the pickers show the categories
 *   as folders after them. A category lists its products (and its
 *   sub-categories'), a page at a time; without categories, every product
 *   is listed so. A search covers every product; when it finds none, the
 *   catalog's matches follow, under a heading that says they are not in
 *   the inventory.
 * - Starred: the starred products, then the starred catalog medicines.
 * - Catalog: the medication value set, starred and recently used first.
 */
export function useMedicationSearch({
  enabled,
  source,
  search,
  categories,
  listAll,
  facilityId,
  isProductListed,
  isCodeListed,
  onPickProduct,
  onPickCode,
}: UseMedicationSearchOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const trimmed = search.trim();
  const lower = trimmed.toLowerCase();
  // Codes have no category: only products are narrowed by one.
  const category = source === "products" ? categories.at(-1) : undefined;
  const productsOn = enabled && source === "products";

  // ─── Products: the facility's and the deployment's ─────────────────────
  // The API's include_children matches the products of a category's
  // sub-categories only, not those filed in the category itself: a category
  // with sub-categories takes both requests.
  const productsQueryOptions = (scope: "category" | "children") => ({
    queryKey: [
      "productKnowledge",
      "medication-search",
      facilityId,
      category?.slug,
      scope,
      trimmed,
    ],
    queryFn: query.debounced(productKnowledgeApi.listProductKnowledge, {
      queryParams: {
        facility: facilityId,
        limit: 100,
        offset: 0,
        status: ProductKnowledgeStatus.active,
        include_instance: true,
        alternate_names: trimmed,
        ...(category && { category: category.slug }),
        ...(scope === "children" && { include_children: true }),
      },
    }),
  });
  // ─── Nothing typed: the list, a page at a time ─────────────────────────
  // A category's products: its own, then its sub-categories'; or, without
  // categories, every product.
  const listQuery = useInfiniteQuery({
    queryKey: [
      "productKnowledge",
      "medication-list",
      facilityId,
      category?.slug,
    ],
    initialPageParam: { scope: "category", offset: 0 } as ListPage,
    queryFn: async ({ pageParam, signal }) => ({
      ...(await query(productKnowledgeApi.listProductKnowledge, {
        queryParams: {
          facility: facilityId,
          status: ProductKnowledgeStatus.active,
          limit: PAGE_SIZE,
          offset: pageParam.offset,
          ...(category
            ? {
                category: category.slug,
                ...(pageParam.scope === "children" && {
                  include_children: true,
                }),
              }
            : { include_instance: true }),
        },
      })({ signal })),
      ...pageParam,
    }),
    getNextPageParam: (last): ListPage | undefined => {
      const next = last.offset + last.results.length;
      if (last.results.length && next < last.count) {
        return { scope: last.scope, offset: next };
      }
      if (last.scope === "category" && category?.hasChildren) {
        return { scope: "children", offset: 0 };
      }
      return undefined;
    },
    enabled: productsOn && !trimmed && (!!category || listAll),
  });
  // Kept while typing (cached), to match below.
  const listed = dedupe(
    listQuery.data?.pages.flatMap((page) => page.results) ?? [],
  );

  // ─── A search ───────────────────────────────────────────────────────────
  const productsQuery = useQuery({
    ...productsQueryOptions("category"),
    enabled: productsOn && !!trimmed,
  });
  const childProductsQuery = useQuery({
    ...productsQueryOptions("children"),
    enabled: productsOn && !!trimmed && !!category?.hasChildren,
  });
  // Starred and recent products. A product's list is kept per its own
  // facility, so the deployment's products are listed without one.
  const productList = (list: FavoriteList, withFacility: boolean) => ({
    queryKey: [
      "productKnowledge",
      "favorite-list",
      list,
      withFacility ? facilityId : null,
    ],
    queryFn: query(productKnowledgeApi.listFavorites, {
      queryParams: {
        favorite_list: list,
        ...(withFacility && { facility: facilityId }),
        // The whole list: the API pages it, 14 unless asked. It keeps 50 a
        // list (MAX_FAVORITES_PER_LIST); 200 is its most a page.
        limit: 200,
      },
      silent: true,
    }),
    enabled: enabled && (!withFacility || !!facilityId),
  });
  const starredHere = useQuery(productList("favorites", true));
  const starredShared = useQuery(productList("favorites", false));
  const recentHere = useQuery(productList("recent", true));
  const recentShared = useQuery(productList("recent", false));
  const starredProducts = [
    ...asList(starredHere.data),
    ...asList(starredShared.data),
  ];
  const recentProducts = [
    ...asList(recentHere.data),
    ...asList(recentShared.data),
  ];

  const productListMutation = useMutation({
    mutationFn: ({
      product,
      list,
      remove,
    }: {
      product: ProductKnowledgeBase;
      list: FavoriteList;
      remove?: boolean;
    }) =>
      mutate(
        remove
          ? productKnowledgeApi.removeFavorite
          : productKnowledgeApi.addFavorite,
        {
          pathParams: { slug: product.slug },
          queryParams: { facility: facilityId },
          silent: list === "recent",
        },
      )({ favorite_list: list }),
    onSuccess: (_, { list }) =>
      queryClient.invalidateQueries({
        queryKey: ["productKnowledge", "favorite-list", list],
      }),
  });

  // ─── The medication value set: codes have no category ──────────────────
  // Searched while typing in Products too, for its fallback.
  const codeSystem = enabled && !category ? MEDICATION_SYSTEM : "";
  const { searchQuery, valuesetId } = useValueSetSearchResults({
    system: codeSystem,
    facilityId,
    count: 10,
    search: trimmed,
    searchPostFix: " clinical drug",
  });
  const {
    favouritesQuery,
    recentsQuery,
    addFavouriteMutation,
    removeFavouriteMutation,
    addRecentMutation,
    canMutatePreferences,
  } = useValueSetPreferences({
    system: codeSystem,
    facilityId,
    valuesetId,
  });
  const starredCodes = codeSystem ? (favouritesQuery.data ?? []) : [];
  const recentCodes = codeSystem ? (recentsQuery.data ?? []) : [];

  // ─── Rows ────────────────────────────────────────────────────────────────
  const productMatches = (product: ProductKnowledgeBase) =>
    !lower ||
    product.name.toLowerCase().includes(lower) ||
    product.names?.some((entry) => entry.name.toLowerCase().includes(lower));
  const codeMatches = (option: CodeConceptMinimal) =>
    !lower ||
    !!option.display?.toLowerCase().includes(lower) ||
    option.code.toLowerCase().includes(lower);

  const productRow = (product: ProductKnowledgeBase): MedicationResultRow => {
    const starred = starredProducts.some((entry) => entry.id === product.id);
    return {
      key: `product:${product.id}`,
      title: product.name,
      detail: product.category?.title,
      source: "product",
      listed: isProductListed(product),
      starred,
      onToggleStar: (onSuccess) =>
        productListMutation.mutate(
          { product, list: "favorites", remove: starred },
          { onSuccess },
        ),
      onPick: () => {
        productListMutation.mutate({ product, list: "recent" });
        onPickProduct(product);
      },
    };
  };

  const codeRow = (option: CodeConceptMinimal): MedicationResultRow => {
    const code: Code = {
      code: option.code,
      display: option.display ?? "",
      system: option.system ?? "",
    };
    const starred = starredCodes.some((entry) => entry.code === option.code);
    return {
      key: `code:${option.code}`,
      title: option.display ?? option.code,
      source: "catalog",
      listed: isCodeListed(code),
      starred,
      onToggleStar: canMutatePreferences
        ? (onSuccess) =>
            (starred ? removeFavouriteMutation : addFavouriteMutation).mutate(
              option,
              { onSuccess },
            )
        : undefined,
      onPick: () => {
        if (canMutatePreferences) addRecentMutation.mutate(option);
        onPickCode(code);
      },
    };
  };

  const searchQueries = category?.hasChildren
    ? [productsQuery, childProductsQuery]
    : [productsQuery];
  const productQueries = trimmed ? searchQueries : [listQuery];
  const searchedProducts = searchQueries.flatMap(
    (entry) => entry.data?.results ?? [],
  );
  // The server's search scores the query against all of a product's names
  // at once, so a short query can miss a long name ("pan" misses
  // "Pantoprazole 40 mg injection"). The list loaded before typing is
  // matched here too, by plain "contains", to catch those: the server's
  // matches first, best first; then the ones only found here.
  const products = trimmed
    ? [
        ...searchedProducts,
        ...listed.filter(
          (product) =>
            productMatches(product) &&
            !searchedProducts.some((entry) => entry.id === product.id),
        ),
      ]
    : listed;
  const productsFetching = productQueries.some((entry) => entry.isFetching);
  const codesOn = !!codeSystem && !!trimmed;
  const codes = codesOn ? (searchQuery.data?.results ?? []) : [];
  const fromCatalog = t("from_catalog");

  // Products: a search that found none falls back to the catalog.
  const catalogFallback =
    source === "products" &&
    !category &&
    !!trimmed &&
    productsQuery.isSuccess &&
    !productsFetching &&
    !products.length;

  const groupsBySource: Record<MedicationSource, MedicationResultGroup[]> = {
    products: category
      ? // In a category, its medicines only: the header already names it.
        [
          {
            key: "all",
            heading: "",
            rows: products.map((product) => ({
              ...productRow(product),
              // The header names the category: a row names a sub-category.
              detail:
                product.category?.slug === category.slug
                  ? undefined
                  : product.category?.title,
            })),
          },
        ]
      : [
          {
            key: "starred",
            heading: t("your_starred_list"),
            rows: starredProducts.filter(productMatches).map(productRow),
          },
          {
            key: "recent",
            heading: t("recently_used_items"),
            rows: recentProducts.filter(productMatches).map(productRow),
          },
          {
            key: "all",
            heading: trimmed ? t("products") : t("all_medications"),
            rows: products.map(productRow),
          },
          {
            key: "catalog",
            heading: t("no_products_from_catalog"),
            rows: catalogFallback ? codes.map(codeRow) : [],
          },
        ],
    starred: [
      {
        key: "starred-products",
        heading: t("products"),
        rows: starredProducts.filter(productMatches).map(productRow),
      },
      {
        key: "starred-catalog",
        heading: fromCatalog,
        rows: starredCodes.filter(codeMatches).map(codeRow),
      },
    ],
    catalog: [
      {
        key: "starred",
        heading: t("your_starred_list"),
        rows: starredCodes.filter(codeMatches).map(codeRow),
      },
      {
        key: "recent",
        heading: t("recently_used_items"),
        rows: recentCodes.filter(codeMatches).map(codeRow),
      },
      { key: "catalog", heading: fromCatalog, rows: codes.map(codeRow) },
    ],
  };

  // A medicine shows once, in the first group that has it.
  const seen = new Set<string>();
  const groups = groupsBySource[source]
    .map((group) => {
      const limit =
        !trimmed &&
        source !== "starred" &&
        (group.key === "starred" || group.key === "recent")
          ? PINNED_LIMIT
          : Infinity;
      const rows: MedicationResultRow[] = [];
      for (const row of group.rows) {
        if (rows.length >= limit) break;
        if (seen.has(row.key)) continue;
        seen.add(row.key);
        rows.push(row);
      }
      return { ...group, rows };
    })
    .filter((group) => group.rows.length > 0);

  const resultCount = groups.reduce((sum, group) => sum + group.rows.length, 0);
  const sourceQueries = {
    products: [
      ...productQueries,
      starredHere,
      starredShared,
      recentHere,
      recentShared,
      // The catalog's matches count once they are the fallback.
      ...(catalogFallback ? [searchQuery] : []),
    ],
    starred: [starredHere, starredShared, favouritesQuery],
    catalog: [favouritesQuery, recentsQuery, ...(codesOn ? [searchQuery] : [])],
  }[source];
  const fetching = sourceQueries.some((entry) => entry.isFetching);
  const loading = fetching && !resultCount;
  const failed =
    !fetching && !resultCount && sourceQueries.some((entry) => entry.isError);

  /** Products found for a search: offer the catalog's matches too. */
  const canSearchCatalog =
    source === "products" && !!trimmed && !catalogFallback && !!products.length;

  return {
    groups,
    resultCount,
    loading,
    failed,
    canSearchCatalog,
    /** A search in Products found none: show the categories to browse. */
    productsNotFound: catalogFallback,
    /** A search is still looking through the products (shown with what
     *  starred and recent already matched). */
    productsSearching: productsOn && !!trimmed && productsFetching,
    /** A search is still looking through the catalog: its own source, or
     *  the fallback once no product matched. */
    catalogSearching:
      searchQuery.isFetching &&
      (source === "catalog" ? codesOn : catalogFallback),
    /** The list's next page, for when its end comes into view. */
    morePages: {
      hasMore:
        productsOn &&
        !trimmed &&
        (!!category || listAll) &&
        listQuery.hasNextPage,
      loadingMore: listQuery.isFetchingNextPage,
      /** The next page failed: it loads again only when asked, so a failing
       *  server isn't asked again and again while the list's end shows. */
      failed: listQuery.isFetchNextPageError,
      loadMore: () => {
        if (!listQuery.isFetchingNextPage) listQuery.fetchNextPage();
      },
    },
  };
}

/** Each product once, in the order first seen. */
function dedupe(products: ProductKnowledgeBase[]) {
  const seen = new Set<string>();
  return products.filter(
    (product) => !seen.has(product.id) && !!seen.add(product.id),
  );
}

/** One level of the facility's product categories (the same cache everywhere). */
export function productCategoriesOptions(
  facilityId: string | undefined,
  parent: string | undefined,
  enabled: boolean,
) {
  return {
    queryKey: [
      "resourceCategories",
      facilityId,
      "product_knowledge",
      parent,
      "",
    ],
    queryFn: query(resourceCategoryApi.list, {
      pathParams: { facilityId: facilityId ?? "" },
      queryParams: {
        resource_type: "product_knowledge",
        parent: parent ?? "",
        // A level whole: the API sends 14 unless asked (200 at most).
        limit: 200,
      },
    }),
    enabled: enabled && !!facilityId,
  };
}

/** The facility's product categories whose title contains the search, at any
 *  level, so a search can offer them as filters. */
export function productCategorySearchOptions(
  facilityId: string | undefined,
  search: string,
  enabled: boolean,
) {
  return {
    queryKey: [
      "resourceCategories",
      facilityId,
      "product_knowledge",
      "search",
      search,
    ],
    queryFn: query.debounced(resourceCategoryApi.list, {
      pathParams: { facilityId: facilityId ?? "" },
      queryParams: {
        resource_type: "product_knowledge",
        title: search,
        limit: 10,
      },
    }),
    enabled: enabled && !!facilityId && !!search,
  };
}

/**
 * Calls `onVisible` while the element is in view (or near it) and `active`:
 * the end of a list, to load its next page. A page that leaves it in view
 * loads the next one.
 */
export function useWhenVisible(onVisible: () => void, active: boolean) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: "0px 0px 200px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  const run = useEffectEvent(onVisible);
  useEffect(() => {
    if (visible && active) run();
  }, [visible, active]);
  return setElement;
}
