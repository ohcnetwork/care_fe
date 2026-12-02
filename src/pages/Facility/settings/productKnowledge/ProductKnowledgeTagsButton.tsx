import { useQueryClient } from "@tanstack/react-query";
import { Hash } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import TagAssignmentSheet from "@/components/Tags/TagAssignmentSheet";

import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";

interface ProductKnowledgeTagsButtonProps {
  product: ProductKnowledgeBase;
  facilityId: string;
}

export function ProductKnowledgeTagsButton({
  product,
  facilityId,
}: ProductKnowledgeTagsButtonProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const tags = product.tags ?? [];

  return (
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
        <Button variant="outline">
          <Hash className="mr-2 size-4" />
          {tags.length > 0 ? t("manage_tags") : t("add_tags")}
        </Button>
      }
    />
  );
}
