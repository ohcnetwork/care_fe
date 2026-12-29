import { useQuery } from "@tanstack/react-query";
import { Hash, X } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterSelect } from "@/components/ui/filter-select";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { TableSkeleton } from "@/components/Common/SkeletonLoading";
import { MultiFilterStyleTagSelector } from "@/components/Tags/MultiFilterStyleTagSelector";
import { TagBadges } from "@/components/Tags/TagBadges";

import { ActionButtons } from "@/pages/Facility/settings/ActionButtons";

import useFilters from "@/hooks/useFilters";
import { productKnowledgeListSearch } from "@/lib/router/search/settings";

import { navigate } from "@/lib/router/navigate";
import { TagConfig, TagResource } from "@/types/emr/tagConfig/tagConfig";
import useTagConfigs from "@/types/emr/tagConfig/useTagConfig";
import {
  PRODUCT_KNOWLEDGE_STATUS_COLORS,
  PRODUCT_KNOWLEDGE_TYPE_COLORS,
  ProductKnowledgeBase,
  ProductKnowledgeStatus,
  ProductKnowledgeType,
} from "@/types/inventory/productKnowledge/productKnowledge";
import productKnowledgeApi from "@/types/inventory/productKnowledge/productKnowledgeApi";
import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";

// Product knowledge card component for mobile view
function ProductKnowledgeCard({
  product,
  facilityId,
}: {
  product: ProductKnowledgeBase;
  facilityId: string;
}) {
  const { t } = useTranslation();

  return (
    <Card className="hover:shadow-md transition-shadow">
      <CardContent className="p-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="flex items-start space-x-3 flex-1 min-w-0 w-full">
            <div className="flex-shrink-0">
              <div className="p-2 rounded-lg bg-gray-100 text-gray-600">
                <CareIcon icon="l-folder" className="h-5 w-5" />
              </div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <Badge
                  variant={PRODUCT_KNOWLEDGE_TYPE_COLORS[product.product_type]}
                  className="text-xs"
                >
                  {t(product.product_type)}
                </Badge>
                <Badge
                  variant={PRODUCT_KNOWLEDGE_STATUS_COLORS[product.status]}
                  className="text-xs"
                >
                  {t(product.status)}
                </Badge>
              </div>
              <h3 className="font-medium text-gray-900 wrap-anywhere text-lg">
                {product.name}
              </h3>
              {product.alternate_identifier && (
                <p className="mt-1 text-sm text-gray-500 wrap-anywhere">
                  {t("product_knowledge_alternate_identifier")}:{" "}
                  {product.alternate_identifier}
                </p>
              )}
              {product.code?.code && (
                <p className="mt-1 text-sm text-gray-500 wrap-anywhere">
                  {product.code.system} | {product.code.code}
                </p>
              )}
              <TagBadges tags={product.tags ?? []} size="xs" className="mt-2" />
            </div>
          </div>
          <div className="flex flex-wrap gap-2 ml-auto shrink-0">
            <ProductKnowledgeActionButtons
              product={product}
              facilityId={facilityId}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// Table row component for desktop view
function ProductKnowledgeTableRow({
  product,
  facilityId,
}: {
  product: ProductKnowledgeBase;
  facilityId: string;
}) {
  const { t } = useTranslation();

  return (
    <TableRow className="hover:bg-gray-50 cursor-pointer">
      <TableCell
        className="font-medium cursor-pointer whitespace-normal"
        onClick={() =>
          navigate({
            to: "/facility/$facilityId/settings/product_knowledge/$slug",
            params: { facilityId, slug: product.slug },
          })
        }
      >
        <div className="flex items-center space-x-3">
          <div className="p-1 rounded bg-gray-100 text-gray-600 shrink-0">
            <CareIcon icon="l-folder" className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="font-medium text-gray-900 wrap-anywhere">
              {product.name}
            </div>
            {product.alternate_identifier && (
              <div className="text-sm text-gray-500 wrap-anywhere">
                {t("product_knowledge_alternate_identifier")}:{" "}
                {product.alternate_identifier}
              </div>
            )}
          </div>
        </div>
      </TableCell>
      <TableCell>
        <Badge
          variant={PRODUCT_KNOWLEDGE_TYPE_COLORS[product.product_type]}
          className="text-xs"
        >
          {t(product.product_type)}
        </Badge>
      </TableCell>
      <TableCell>
        <Badge
          variant={PRODUCT_KNOWLEDGE_STATUS_COLORS[product.status]}
          className="text-xs"
        >
          {t(product.status)}
        </Badge>
      </TableCell>
      <TableCell className="whitespace-normal">
        <TagBadges tags={product.tags ?? []} size="xs" />
      </TableCell>
      <TableCell>
        <div className="flex gap-2">
          <ProductKnowledgeActionButtons
            product={product}
            facilityId={facilityId}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}

interface ProductKnowledgeListProps {
  facilityId: string;
  categorySlug: string;
  setAllowCategoryCreate: (allow: boolean) => void;
}

export function ProductKnowledgeListContent({
  facilityId,
  categorySlug,
  setAllowCategoryCreate,
}: ProductKnowledgeListProps) {
  const { t } = useTranslation();
  const { qParams, updateQuery, Pagination, resultsPerPage } = useFilters({
    schema: productKnowledgeListSearch,
    limit: 15,
    defaultQueryParams: {
      status: "active",
    },
  });

  const tagIds = qParams.tags?.split(",").filter(Boolean) ?? [];
  const tagQueries = useTagConfigs({ ids: tagIds, facilityId });
  const selectedTags = tagQueries
    .map((tagQuery) => tagQuery.data)
    .filter((tag): tag is TagConfig => !!tag);
  const isTagNotFound = (index: number) => {
    const error = tagQueries[index]?.error;
    return error instanceof HTTPError && error.status === 404;
  };
  // Tags without details yet stay in the filter: they are still loading, or
  // their lookup failed for a reason that may pass.
  const unresolvedTagIds = tagIds.filter(
    (_, index) => !tagQueries[index]?.data && !isTagNotFound(index),
  );
  const failedTagKey = tagIds
    .filter((_, index) => isTagNotFound(index))
    .join(",");

  // A tag that does not exist cannot be shown or deselected in the selector,
  // so remove it from the filter.
  useEffect(() => {
    if (!failedTagKey) return;
    const failedIds = failedTagKey.split(",");
    updateQuery({
      tags:
        (qParams.tags ?? "")
          .split(",")
          .filter((id) => id && !failedIds.includes(id))
          .join(",") || undefined,
    });
  }, [failedTagKey, qParams.tags, updateQuery]);

  // Fetch product knowledge for current category
  const { data: productsResponse, isLoading: isLoadingProducts } = useQuery({
    queryKey: ["productKnowledge", facilityId, categorySlug, qParams],
    queryFn: query.debounced(productKnowledgeApi.listProductKnowledge, {
      queryParams: {
        facility: facilityId,
        category: categorySlug,
        limit: resultsPerPage,
        offset: ((qParams.page || 1) - 1) * resultsPerPage,
        alternate_names: qParams.search,
        product_type: qParams.product_type,
        status: qParams.status,
        tags: qParams.tags,
      },
    }),
  });

  const products = productsResponse?.results || [];

  useEffect(() => {
    if (!qParams.search && qParams.page === 1) {
      setAllowCategoryCreate(!productsResponse?.count);
    }
  }, [
    productsResponse?.count,
    setAllowCategoryCreate,
    qParams.search,
    qParams.page,
  ]);

  return (
    <div>
      {/* Header with filters and view toggle */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-4 mb-6 justify-between">
        {/* Search */}
        <div className="relative min-w-42 flex-1 lg:max-w-xs">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
            <CareIcon icon="l-search" className="size-5" />
          </span>
          <Input
            placeholder={t("search_products")}
            value={qParams.search || ""}
            onChange={(e) =>
              updateQuery({ search: e.target.value || undefined })
            }
            className="w-full pl-10"
          />
        </div>

        <div className="flex flex-row gap-4 flex-wrap overflow-x-auto">
          {/* Status Filter */}
          <FilterSelect
            value={qParams.status || ""}
            onValueChange={(value) => updateQuery({ status: value })}
            options={Object.values(ProductKnowledgeStatus)}
            label={t("status")}
            onClear={() => updateQuery({ status: undefined })}
            className="w-full sm:w-auto"
          />

          {/* Product Type Filter */}
          <FilterSelect
            value={qParams.product_type || ""}
            onValueChange={(value) => updateQuery({ product_type: value })}
            options={Object.values(ProductKnowledgeType)}
            label={t("product_type")}
            onClear={() => updateQuery({ product_type: undefined })}
            className="w-full sm:w-auto"
          />

          {/* Tags Filter */}
          <MultiFilterStyleTagSelector
            selected={selectedTags}
            onChange={(tags) => {
              updateQuery({
                tags:
                  [...unresolvedTagIds, ...tags.map((tag) => tag.id)].join(
                    ",",
                  ) || undefined,
              });
            }}
            resource={TagResource.PRODUCT_KNOWLEDGE}
            facilityId={facilityId}
            align="end"
            trigger={
              <Button variant="outline" className="w-full sm:w-auto">
                <Hash className="size-4" />
                {t("tags_proper")}
                {selectedTags.length + unresolvedTagIds.length > 0 && (
                  <Badge variant="secondary" size="xs" counter>
                    {selectedTags.length + unresolvedTagIds.length}
                  </Badge>
                )}
              </Button>
            }
          />
          {tagIds.length > 0 && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("clear_tag_filter")}
              onClick={() => updateQuery({ tags: undefined })}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Results count */}
      {productsResponse && productsResponse.count > 0 && (
        <div className="mb-4 text-sm text-gray-600">
          {t("showing")} {products.length} {t("of")} {productsResponse.count}{" "}
          {t("products")}
        </div>
      )}

      {/* Content */}
      {isLoadingProducts ? (
        <TableSkeleton count={5} />
      ) : products.length === 0 ? (
        <EmptyState
          icon={
            <CareIcon icon="l-folder-open" className="text-primary size-6" />
          }
          title={t("no_product_knowledge_found")}
          description={t("no_products_in_category")}
        />
      ) : (
        <>
          {/* Desktop Table View */}
          <div className="hidden lg:block">
            <div className="rounded-md overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[35%]">{t("name")}</TableHead>
                    <TableHead className="w-[15%]">
                      {t("product_type")}
                    </TableHead>
                    <TableHead className="w-[15%]">{t("status")}</TableHead>
                    <TableHead className="w-[20%]">
                      {t("tags_proper")}
                    </TableHead>
                    <TableHead className="w-[5%]">{t("actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {products.map((product) => (
                    <ProductKnowledgeTableRow
                      key={product.id}
                      product={product}
                      facilityId={facilityId}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Mobile Card View */}
          <div className="lg:hidden">
            <div className="grid grid-cols-1 gap-3">
              {products.map((product) => (
                <ProductKnowledgeCard
                  key={product.id}
                  product={product}
                  facilityId={facilityId}
                />
              ))}
            </div>
          </div>

          {/* Pagination */}
          {productsResponse && productsResponse.count > resultsPerPage && (
            <div className="mt-6 flex justify-center">
              <Pagination totalCount={productsResponse.count} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ProductKnowledgeActionButtons({
  product,
  facilityId,
}: {
  product: ProductKnowledgeBase;
  facilityId: string;
}) {
  return (
    <ActionButtons
      editPath={`/facility/${facilityId}/settings/product_knowledge/${product.slug}/edit`}
      viewPath={`/facility/${facilityId}/settings/product_knowledge/${product.slug}`}
    />
  );
}
