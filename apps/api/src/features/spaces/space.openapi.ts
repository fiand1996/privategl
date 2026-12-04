import { z } from "zod";
import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import { SpaceRecordSchema } from "../../common/openapi/response-schemas.js";
import { CreateSpaceSchema, UpdateSpaceSchema } from "./dto/space.dto.js";

export const spaceOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/spaces",
    tag: "Spaces",
    summary: "List Spaces accessible by current user",
    responseSchema: z.array(SpaceRecordSchema),
  },
  {
    method: "post",
    path: "/spaces",
    tag: "Spaces",
    summary: "Create a new Space with optional ML preset",
    status: 201,
    bodySchema: CreateSpaceSchema,
    responseSchema: SpaceRecordSchema,
  },
  {
    method: "patch",
    path: "/spaces/{id}",
    tag: "Spaces",
    summary: "Update Space metadata or ML config",
    params: [pathParam("id", "Space ID")],
    bodySchema: UpdateSpaceSchema,
    responseSchema: SpaceRecordSchema,
  },
  {
    method: "delete",
    path: "/spaces/{id}",
    tag: "Spaces",
    summary: "Delete a Space (never deletes original files on disk)",
    params: [pathParam("id", "Space ID")],
  },
];
