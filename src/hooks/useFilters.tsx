import { Button } from "@/components/ui/button";
import { type TFunction } from "i18next";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  type SetQueryParams,
  type SetQueryParamsOptions,
} from "@/lib/router/queryParams";
import {
  type SearchSchema,
  type SearchValues,
} from "@/lib/router/search/fields";
import { cn } from "@/lib/utils";

import GenericFilterBadge from "@/CAREUI/display/FilterBadge";

import PaginationComponent from "@/components/Common/Pagination";
import {
  useIsScopedQueryParams,
  useScopedQueryParams,
} from "@/hooks/useScopedQueryParams";

import FiltersCache from "@/Utils/FiltersCache";
import { QueryParams } from "@/Utils/request/types";
import { humanizeStrings } from "@/Utils/utils";

export type FilterState = Record<string, unknown>;

interface FilterBadgeProps {
  name: string;
  value?: string;
  paramKey: string | string[];
}

/** The filters as the hook handles them inside; pages get typed `qParams`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type UrlQueryParams = Record<string, any>;

/**
 * A custom hook wrapped around `useScopedQueryParams` to ease handling
 * of pagination and filters.
 */
export default function useFilters<S extends SearchSchema>({
  schema,
  limit = 14,
  cache = false,
  cacheBlacklist = [],
  defaultQueryParams = {},
}: {
  /**
   * The search schema of the page (`src/lib/router/search/`). Give the
   * routes that render the page the same schema in `validateSearch`.
   */
  schema: S;
  limit?: number;
  /**
   * Save the filters of the page (per path) and restore them when the page
   * opens without a query string.
   * @default false
   */
  cache?: boolean;
  /** Keys that the cache does not save. Applies only with `cache`. */
  cacheBlacklist?: string[];
  defaultQueryParams?: QueryParams;
}) {
  const { t } = useTranslation();
  const hasPagination = limit > 0;
  const [showFilters, setShowFilters] = useState(false);
  const [parsedParams, _setQueryParams]: [UrlQueryParams, SetQueryParams] =
    useScopedQueryParams(schema);
  // `useScopedQueryParams` parses a new object on every render. Keep one per
  // distinct value, so the callbacks below (deps of caller effects) and the
  // components stay stable between renders that do not change the filters.
  const qParamsKey = JSON.stringify(parsedParams);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const qParams = useMemo(() => parsedParams, [qParamsKey]);
  const cacheBlacklistKey = JSON.stringify(cacheBlacklist);
  const stableCacheBlacklist = useMemo(
    () => cacheBlacklist,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cacheBlacklistKey],
  );
  const scoped = useIsScopedQueryParams();
  const [clearSearch, setClearSearch] = useState<{
    value: boolean;
    params?: string[];
  }>({ value: false });

  const updateCache = useCallback(
    (query: UrlQueryParams) => {
      if (!cache || scoped) return;
      const blacklist = FILTERS_CACHE_BLACKLIST.concat(stableCacheBlacklist);
      FiltersCache.set(query, blacklist);
    },
    [cache, scoped, stableCacheBlacklist],
  );

  const setQueryParams = useCallback(
    (query: UrlQueryParams, options?: SetQueryParamsOptions) => {
      query = FiltersCache.utils.clean(query);
      _setQueryParams(query, { ...options, replace: true });
      updateCache(query);
    },
    [_setQueryParams, updateCache],
  );

  const updateQuery = useCallback(
    (filter: FilterState) => {
      filter = hasPagination ? { page: 1, limit, ...filter } : filter;
      setQueryParams(Object.assign({}, qParams, filter), { overwrite: true });
      setClearSearch({ value: false });
    },
    [hasPagination, limit, qParams, setQueryParams],
  );
  const updatePage = useCallback(
    (page: number) => {
      if (!hasPagination) return;
      setQueryParams(Object.assign({}, qParams, { page }), { overwrite: true });
    },
    [hasPagination, qParams, setQueryParams],
  );
  const removeFilters = useCallback(
    (params?: string[]) => {
      params ??= Object.keys(qParams);
      setQueryParams(removeFromQuery(qParams, params));
      setClearSearch({ value: true, params: params });
    },
    [qParams, setQueryParams],
  );
  const removeFilter = useCallback(
    (param: string) => removeFilters([param]),
    [removeFilters],
  );

  useEffect(() => {
    // Defaults fill the keys that are missing, or invalid for the schema
    // (read as `undefined`).
    const defaults = Object.fromEntries(
      Object.entries(defaultQueryParams).filter(
        ([key]) => qParams[key] === undefined,
      ),
    );

    if (scoped) {
      if (Object.keys(defaults).length > 0)
        setQueryParams({ ...qParams, ...defaults });
      return;
    }
    if (!cache) {
      // Clean-up any existing cache if present for this path.
      FiltersCache.invalidate();

      // Set default query params if they are not present, preserving existing params
      if (Object.keys(defaults).length > 0) {
        setQueryParams({ ...qParams, ...defaults });
      }

      // Skip cache restoration logic for this usage.
      return;
    }

    const qParamKeys = Object.keys(qParams);

    // If we navigate to a path that has query params set on mount,
    // skip restoring the cache, instead update the cache with new filters.
    if (qParamKeys.length) {
      updateCache(qParams);
      return;
    }

    const cached = FiltersCache.get();
    if (!cached) {
      if (Object.keys(defaults).length > 0) {
        setQueryParams({ ...qParams, ...defaults });
      }
      return;
    }

    // Restore cache
    setQueryParams({ ...defaults, ...cached, ...qParams });
  }, []);

  const FilterBadge = useCallback(
    (props: FilterBadgeProps) => (
      <FilterBadgeView
        {...props}
        qParams={qParams}
        removeFilters={removeFilters}
      />
    ),
    [qParams, removeFilters],
  );

  const badgeUtils = useMemo(() => makeBadgeUtils(qParams, t), [qParams, t]);

  const FilterBadges = useCallback(
    (props: {
      badges: (utils: BadgeUtils) => FilterBadgeProps[];
      children?: React.ReactNode;
    }) => (
      <FilterBadgesView
        {...props}
        qParams={qParams}
        badgeUtils={badgeUtils}
        removeFilters={removeFilters}
      />
    ),
    [qParams, badgeUtils, removeFilters],
  );

  const Pagination = useCallback(
    (props: { totalCount: number; noMargin?: boolean }) => (
      <PaginationView
        {...props}
        hasPagination={hasPagination}
        limit={limit}
        page={qParams.page}
        onChange={updatePage}
      />
    ),
    [hasPagination, limit, qParams.page, updatePage],
  );

  return {
    qParams: qParams as SearchValues<S>,
    resultsPerPage: limit,
    /**
     * Updates the query params and resets to page 1.
     * To prevent reset to page 1, pass the `page` property along with the obj.
     */
    updateQuery,
    /** Temp. alias of `updateQuery` until the new Filters slideover. Do not use. */
    applyFilter: updateQuery,
    /** Updates the query params with the specified page. */
    updatePage,
    /**
     * Removes the filter from query param
     * @param param is the key of the filter to be removed.
     */
    removeFilter,
    clearSearch,

    /**
     * Removes multiple filters from query param
     * @param params is the list of keys to be removed.
     */
    removeFilters,
    FilterBadge,
    FilterBadges,
    Pagination,

    advancedFilter: {
      show: showFilters,
      setShow: setShowFilters,
      filter: qParams,
      removeFilters,
      onChange: (filter: FilterState) => {
        updateQuery(filter);
        setShowFilters(false);
      },
      closeFilter: () => setShowFilters(false),
    },
  };
}

const removeFromQuery = (query: Record<string, unknown>, params: string[]) => {
  const result = { ...query };
  for (const param of params) {
    delete result[param];
  }
  return result;
};

const FILTERS_CACHE_BLACKLIST = ["page", "limit", "offset"];

function makeBadgeUtils(qParams: UrlQueryParams, t: TFunction) {
  const utils = {
    badge(name: string, paramKey: FilterBadgeProps["paramKey"]) {
      return { name, paramKey };
    },
    ordering(name = "Sort by", paramKey = "ordering") {
      return {
        name,
        paramKey,
        value: qParams[paramKey] && t("SORT_OPTIONS__" + qParams[paramKey]),
      };
    },
    value(name: string, paramKey: FilterBadgeProps["paramKey"], value: string) {
      return { name, value, paramKey };
    },
    phoneNumber(name = "Phone Number", paramKey = "phone_number") {
      return { name, value: qParams[paramKey] as string, paramKey };
    },
    range(name: string, paramKey: string, minKey = "min", maxKey = "max") {
      const paramKeys = [paramKey + "_" + minKey, paramKey + "_" + maxKey];
      const values = [qParams[paramKeys[0]], qParams[paramKeys[1]]];
      if (values[0] === values[1])
        return [{ name, value: values[0], paramKey: paramKeys[0] }];
      return [name + " " + minKey, name + " " + maxKey].map((name, i) => {
        return { name, value: values[i], paramKey: paramKeys[i] };
      });
    },
    dateRange(name = "Date", paramKey = "date") {
      return utils.range(name, paramKey, "after", "before");
    },
    boolean(
      name: string,
      paramKey: string,
      options?: {
        trueLabel?: string;
        falseLabel?: string;
        trueValue?: string;
        falseValue?: string;
      },
    ) {
      const {
        trueLabel = "Yes",
        falseLabel = "No",
        trueValue = "true",
        falseValue = "false",
      } = options || {};

      const value =
        (qParams[paramKey] === trueValue && trueLabel) ||
        (qParams[paramKey] === falseValue && falseLabel) ||
        "";
      return { name, value, paramKey };
    },
  };
  return utils;
}

type BadgeUtils = ReturnType<typeof makeBadgeUtils>;

function FilterBadgeView({
  name,
  value,
  paramKey,
  qParams,
  removeFilters,
}: FilterBadgeProps & {
  qParams: UrlQueryParams;
  removeFilters: (params?: string[]) => void;
}) {
  if (Array.isArray(paramKey))
    return (
      <GenericFilterBadge
        key={name}
        name={name}
        value={
          value === undefined
            ? humanizeStrings(paramKey.map((k) => qParams[k]).filter(Boolean))
            : value
        }
        onRemove={() => removeFilters(paramKey)}
      />
    );
  return (
    <GenericFilterBadge
      name={name}
      value={value === undefined ? qParams[paramKey] : value}
      onRemove={() => removeFilters([paramKey])}
    />
  );
}

function FilterBadgesView({
  badges,
  children,
  qParams,
  badgeUtils,
  removeFilters,
}: {
  badges: (utils: BadgeUtils) => FilterBadgeProps[];
  children?: React.ReactNode;
  qParams: UrlQueryParams;
  badgeUtils: BadgeUtils;
  removeFilters: (params?: string[]) => void;
}) {
  const compiledBadges = badges(badgeUtils);
  const { t } = useTranslation();

  const activeFilters = compiledBadges.reduce((acc, badge) => {
    const { paramKey } = badge;

    if (Array.isArray(paramKey)) {
      const active = paramKey.filter((key) => qParams[key]);
      if (active) acc.concat(active);
    } else {
      if (qParams[paramKey]) acc.push(paramKey);
    }

    return acc;
  }, [] as string[]);

  const show = activeFilters.length > 0 || children;

  return (
    <div
      className={`col-span-3 flex w-full flex-wrap items-center gap-2 ${show ? "" : "hidden"}`}
    >
      {compiledBadges.map((props) => (
        <FilterBadgeView
          {...props}
          name={t(props.name)}
          key={props.name}
          qParams={qParams}
          removeFilters={removeFilters}
        />
      ))}
      {children}
      {show && (
        <Button
          variant="outline"
          type="button"
          id="clear-all-filters"
          className="h-auto rounded-full border border-secondary-300 bg-white px-2 py-1 text-xs text-secondary-600 hover:text-secondary-800"
          onClick={() => removeFilters()}
        >
          {t("clear_all_filters")}
        </Button>
      )}
    </div>
  );
}

function PaginationView({
  totalCount,
  noMargin,
  hasPagination,
  limit,
  page,
  onChange,
}: {
  totalCount: number;
  noMargin?: boolean;
  hasPagination: boolean;
  limit: number;
  page: number;
  onChange: (page: number) => void;
}) {
  if (!hasPagination) {
    const errorMsg = "Do not render Pagination component, when limit is <= 0";
    return <span className="bg-red-500 text-white">{errorMsg}</span>;
  }
  return (
    <div
      className={cn(
        "flex w-full justify-center",
        totalCount > limit ? "visible" : "invisible",
        !noMargin && "mt-4",
      )}
    >
      <PaginationComponent
        cPage={page}
        defaultPerPage={limit}
        data={{ totalCount }}
        onChange={onChange}
      />
    </div>
  );
}
