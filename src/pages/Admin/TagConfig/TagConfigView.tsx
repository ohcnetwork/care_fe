import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import CareIcon, { IconName } from "@/CAREUI/icons/CareIcon";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import TagConfigForm from "./TagConfigForm";
import TagConfigTable from "./components/TagConfigTable";

import Page from "@/components/Common/Page";
import { FormSkeleton } from "@/components/Common/SkeletonLoading";
import TagColorDot from "@/components/Tags/TagColorDot";
import { formatExpiryOffset } from "@/components/Tags/tagExpiry";

import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import {
  TAG_STATUS_COLORS,
  TagConfig,
  TagStatus,
} from "@/types/emr/tagConfig/tagConfig";
import tagConfigApi from "@/types/emr/tagConfig/tagConfigApi";

import BackButton from "@/components/Common/BackButton";
import { navigate } from "@/lib/router/navigate";

interface TagConfigViewProps {
  tagId: string;
  facilityId?: string;
}

export default function TagConfigView({
  tagId,
  facilityId,
}: TagConfigViewProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [childTagToEdit, setChildTagToEdit] = useState<TagConfig | null>(null);
  const [isChildEditOpen, setIsChildEditOpen] = useState(false);
  const activeChildEditIdRef = useRef<string | null>(null);

  // Fetch tag details
  const { data: tagConfig, isLoading } = useQuery({
    queryKey: ["tagConfig", tagId, facilityId],
    queryFn: query(tagConfigApi.retrieve, {
      pathParams: { external_id: tagId },
      queryParams: facilityId ? { facility: facilityId } : undefined,
    }),
  });

  // Fetch child tags
  const { data: childrenResponse, isLoading: isLoadingChildren } = useQuery({
    queryKey: ["tagConfig", "children", tagId, facilityId],
    queryFn: query(tagConfigApi.list, {
      queryParams: {
        parent: tagId,
        limit: 100,
        facility: facilityId,
      },
    }),
    enabled: !!tagConfig,
  });

  const children = childrenResponse?.results || [];

  // Archive mutation for child tags
  const archiveMutation = useMutation({
    mutationFn: async (child: TagConfig) => {
      // First fetch the child to get its current data
      const queryFn = query(tagConfigApi.retrieve, {
        pathParams: { external_id: child.id! },
      });
      const childData = await queryFn({ signal: new AbortController().signal });

      // Then update with archived status
      return mutate(tagConfigApi.update, {
        pathParams: { external_id: child.id! },
      })({
        display: childData.display,
        category: childData.category,
        description: childData.description || "",
        priority: childData.priority,
        status: TagStatus.ARCHIVED,
        resource: childData.resource,
        facility_organization: childData.facility_organization?.id ?? null,
        organization: childData.organization?.id ?? null,
        parent:
          childData.parent &&
          typeof childData.parent === "object" &&
          childData.parent.id
            ? childData.parent.id
            : null,
      });
    },
    onSuccess: () => {
      toast.success(t("child_tag_archived_successfully"));
      queryClient.invalidateQueries({
        queryKey: ["tagConfig", "children", tagId, facilityId],
      });
    },
  });

  const handleEditSuccess = () => {
    queryClient.invalidateQueries({
      queryKey: ["tagConfig", tagId, facilityId],
    });
  };

  const handleAddChildSuccess = () => {
    queryClient.invalidateQueries({
      queryKey: ["tagConfig", "children", tagId, facilityId],
    });
  };
  const handleEditChild = (child: TagConfig) => {
    activeChildEditIdRef.current = child.id ?? null;
    setChildTagToEdit(child);
    setIsChildEditOpen(true);
  };

  const handleEditChildSuccess = (childId: string) => {
    queryClient.invalidateQueries({
      queryKey: ["tagConfig", "children", tagId, facilityId],
    });

    if (activeChildEditIdRef.current === childId) {
      activeChildEditIdRef.current = null;
      setIsChildEditOpen(false);
      setChildTagToEdit(null);
    }
  };

  const handleViewChild = (configId: string) => {
    if (facilityId) {
      navigate({
        to: "/facility/$facilityId/settings/tag_config/$tagId",
        params: { facilityId, tagId: configId },
      });
    } else {
      navigate({ to: "/admin/tag_config/$id", params: { id: configId } });
    }
  };

  const handleArchiveChild = (child: TagConfig) => {
    archiveMutation.mutate(child);
  };

  const describeExpiry = () => {
    const { autoset_expiry, expiry_offset, modification_allowed } =
      tagConfig?.expiry_metadata ?? {};
    if (autoset_expiry && expiry_offset) {
      const duration = formatExpiryOffset(expiry_offset, t);
      return modification_allowed
        ? t("tag_expiry_after_duration_changeable", { duration })
        : t("tag_expiry_after_duration", { duration });
    }
    return modification_allowed
      ? t("tag_expiry_set_when_applied")
      : t("tag_expiry_none");
  };

  if (isLoading) {
    return (
      <Page title={t("tag_config_details")} hideTitleOnPage>
        <FormSkeleton rows={5} />
      </Page>
    );
  }

  if (!tagConfig) {
    return (
      <Page title={t("tag_config_details")} hideTitleOnPage>
        <EmptyState
          icon={<CareIcon icon="l-tag-alt" className="text-primary size-6" />}
          title={t("tag_config_not_found")}
          description={t("tag_config_not_found_description")}
        />
      </Page>
    );
  }

  return (
    <Page title={tagConfig.display} hideTitleOnPage>
      <div className="container mx-auto space-y-6">
        <BackButton variant="outline" size="sm" className="shrink-0">
          <CareIcon icon="l-arrow-left" className="size-5" />
          {t("back")}
        </BackButton>
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div>
              <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
                <TagColorDot
                  tag={tagConfig}
                  fallbackColorClass="bg-gray-200"
                  className="size-4"
                />
                {tagConfig.display}
              </h1>
            </div>
          </div>
          <TagConfigForm
            title={t("edit_tag_config")}
            configId={tagId}
            onSuccess={handleEditSuccess}
            facilityId={facilityId}
            trigger={
              <Button>
                <CareIcon icon="l-edit" className="size-4 mr-2" />
                {t("edit_tag")}
              </Button>
            }
          />
        </div>

        {/* Tag Details Card */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CareIcon icon="l-tag-alt" className="size-5" />
              {t("tag_details")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="text-sm font-medium text-gray-600">
                  {t("category")}
                </label>
                <div className="mt-1 capitalize">
                  <Badge variant="secondary">{t(tagConfig.category)}</Badge>
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-600">
                  {t("resource")}
                </label>
                <div className="mt-1">
                  <Badge variant="outline">{t(tagConfig.resource)}</Badge>
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-600">
                  {t("status")}
                </label>
                <div className="mt-1">
                  <Badge variant={TAG_STATUS_COLORS[tagConfig.status]}>
                    {t(tagConfig.status)}
                  </Badge>
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-600">
                  {t("priority")}
                </label>
                <div className="mt-1 text-sm">{tagConfig.priority}</div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-600">
                  {t("system_generated")}
                </label>
                <div className="mt-1 text-sm">
                  {tagConfig.system_generated ? t("yes") : t("no")}
                </div>
              </div>
              {!tagConfig.parent && (
                <div>
                  <label className="text-sm font-medium text-gray-600">
                    {t("has_children")}
                  </label>
                  <div className="mt-1 text-sm">
                    {tagConfig.has_children ? t("yes") : t("no")}
                  </div>
                </div>
              )}
              <div>
                <p className="text-sm font-medium text-gray-600">
                  {t("expiry")}
                </p>
                <div className="mt-1 text-sm">{describeExpiry()}</div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-600">
                  {t("managing_organization")}
                </label>
                <div className="mt-1 text-sm">
                  {tagConfig.facility_organization
                    ? tagConfig.facility_organization.name
                    : tagConfig.organization
                      ? tagConfig.organization.name
                      : t("none")}
                </div>
              </div>
            </div>
            {tagConfig.description && (
              <div>
                <label className="text-sm font-medium text-gray-600">
                  {t("description")}
                </label>
                <div className="mt-1 text-sm text-gray-900 whitespace-pre-wrap">
                  {tagConfig.description}
                </div>
              </div>
            )}
            {tagConfig.parent && tagConfig.parent.id && (
              <div>
                <label className="text-sm font-medium text-gray-600">
                  {t("parent_tag")}
                </label>
                <div className="mt-1">
                  <Button
                    variant="link"
                    className="p-0 h-auto"
                    onClick={() =>
                      handleViewChild(
                        tagConfig.parent ? tagConfig.parent.id : tagConfig.id,
                      )
                    }
                  >
                    {tagConfig.parent.display}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Child Tags Section */}
        {!tagConfig.parent && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <CareIcon icon="l-sitemap" className="size-5" />
                  {t("child_tags")}
                </CardTitle>
                <TagConfigForm
                  title={t("add_child_tag")}
                  parentId={tagId}
                  onSuccess={handleAddChildSuccess}
                  facilityId={facilityId}
                  trigger={
                    <Button variant="outline" size="sm">
                      <CareIcon icon="l-plus" className="size-4 mr-2" />
                      {t("add_child_tag")}
                    </Button>
                  }
                />
              </div>
            </CardHeader>
            <CardContent>
              <TagConfigForm
                key={childTagToEdit?.id ?? "no-child-selected"}
                title={t("edit_tag_config")}
                configId={childTagToEdit?.id}
                facilityId={facilityId}
                open={isChildEditOpen}
                onOpenChange={(open) => {
                  setIsChildEditOpen(open);
                  if (!open) {
                    activeChildEditIdRef.current = null;
                    setChildTagToEdit(null);
                  }
                }}
                onSuccess={() => handleEditChildSuccess(childTagToEdit!.id!)}
                trigger={<Button type="button" className="hidden" />}
              />

              <TagConfigTable
                configs={children}
                isLoading={isLoadingChildren}
                onView={handleViewChild}
                onEdit={handleEditChild}
                onArchive={handleArchiveChild}
                showChildrenColumn={false}
                showArchiveAction={true}
                emptyStateTitle={t("no_child_tags_found")}
                emptyStateDescription={t("no_child_tags_found_description")}
                emptyStateIcon={"l-sitemap" as IconName}
              />
            </CardContent>
          </Card>
        )}
      </div>
    </Page>
  );
}
