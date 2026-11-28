import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import { CreateTagSchema, ListTagsQuerySchema, UpdateTagSchema } from "./dto/tag.dto.js";

export const tagOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/tags",
    tag: "Tags",
    summary: "List tags in active Space",
    spaceScoped: true,
    role: "viewer",
    querySchema: ListTagsQuerySchema,
  },
  {
    method: "post",
    path: "/tags",
    tag: "Tags",
    summary: "Create a tag in active Space",
    spaceScoped: true,
    role: "editor",
    status: 201,
    bodySchema: CreateTagSchema,
  },
  {
    method: "patch",
    path: "/tags/{id}",
    tag: "Tags",
    summary: "Update tag name or color",
    spaceScoped: true,
    role: "editor",
    params: [pathParam("id", "Tag ID")],
    bodySchema: UpdateTagSchema,
  },
  {
    method: "delete",
    path: "/tags/{id}",
    tag: "Tags",
    summary: "Delete a tag",
    spaceScoped: true,
    role: "editor",
    params: [pathParam("id", "Tag ID")],
  },
];
