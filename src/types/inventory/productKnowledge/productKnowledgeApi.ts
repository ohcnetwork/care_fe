import { HttpMethod, PaginatedResponse, Type } from "@/Utils/request/types";
import { TagSetRequest } from "@/types/emr/tagConfig/tagConfig";
import {
  ProductKnowledgeBase,
  ProductKnowledgeCreate,
  ProductKnowledgeUpdate,
} from "@/types/inventory/productKnowledge/productKnowledge";

export default {
  listProductKnowledge: {
    path: "/api/v1/product_knowledge/",
    method: HttpMethod.GET,
    TRes: Type<PaginatedResponse<ProductKnowledgeBase>>(),
    defaultQueryParams: {
      include_instance: true,
    },
  },
  retrieveProductKnowledge: {
    path: "/api/v1/product_knowledge/{slug}/",
    method: HttpMethod.GET,
    TRes: Type<ProductKnowledgeBase>(),
  },
  createProductKnowledge: {
    path: "/api/v1/product_knowledge/",
    method: HttpMethod.POST,
    TRes: Type<ProductKnowledgeBase>(),
    TBody: Type<ProductKnowledgeCreate>(),
  },
  updateProductKnowledge: {
    path: "/api/v1/product_knowledge/{slug}/",
    method: HttpMethod.PUT,
    TRes: Type<ProductKnowledgeBase>(),
    TBody: Type<ProductKnowledgeUpdate>(),
  },
  setTags: {
    path: "/api/v1/product_knowledge/{slug}/set_tags/",
    method: HttpMethod.POST,
    TRes: Type<ProductKnowledgeBase>(),
    TBody: Type<{ tags: TagSetRequest[] }>(),
  },
  removeTags: {
    path: "/api/v1/product_knowledge/{slug}/remove_tags/",
    method: HttpMethod.POST,
    TRes: Type<ProductKnowledgeBase>(),
    TBody: Type<{ tags: TagSetRequest[] }>(),
  },
  addFavorite: {
    path: "/api/v1/product_knowledge/{slug}/add_favorite/",
    method: HttpMethod.POST,
    TRes: Type<ProductKnowledgeBase>(),
  },
  removeFavorite: {
    path: "/api/v1/product_knowledge/{slug}/remove_favorite/",
    method: HttpMethod.POST,
    TRes: Type<ProductKnowledgeBase>(),
  },
  listFavorites: {
    path: "/api/v1/product_knowledge/",
    method: HttpMethod.GET,
    TRes: Type<ProductKnowledgeBase[]>(),
  },
} as const;
