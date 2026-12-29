import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import TagAssignmentSheet from "@/components/Tags/TagAssignmentSheet";
import { TagBadges } from "@/components/Tags/TagBadges";

import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";

interface ProductKnowledgeTagsProps {
  product: ProductKnowledgeBase;
  facilityId: string;
}

/** The tags of a product knowledge, with the control to change them. */
export function ProductKnowledgeTags({
  product,
  facilityId,
}: ProductKnowledgeTagsProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const tags = product.tags ?? [];

  return (
    <div>
      <p className="text-sm text-gray-500">{t("tags_proper")}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <TagBadges tags={tags} size="sm" />
        <TagAssignmentSheet
          entityType="product_knowledge"
          entityId={product.slug}
          pathParamKey="slug"
          facilityId={product.is_instance_level ? undefined : facilityId}
          currentTags={tags}
          onUpdate={() => {
            queryClient.invalidateQueries({ queryKey: ["productKnowledge"] });
          }}
          trigger={
            <Button variant="outline" size="xs">
              {tags.length > 0 ? <Pencil /> : <Plus />}
              {tags.length > 0 ? t("manage_tags") : t("add_tags")}
            </Button>
          }
        />
      </div>
    </div>
  );
}
