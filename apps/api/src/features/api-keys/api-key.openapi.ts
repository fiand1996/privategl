import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import { CreateApiKeySchema } from "./dto/api-key.dto.js";

export const apiKeyOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/api-keys",
    tag: "API Keys",
    summary: "List API keys belonging to current user",
  },
  {
    method: "post",
    path: "/api-keys",
    tag: "API Keys",
    summary: "Create a new API key",
    status: 201,
    bodySchema: CreateApiKeySchema,
  },
  {
    method: "delete",
    path: "/api-keys/{id}",
    tag: "API Keys",
    summary: "Revoke / delete an API key",
    params: [pathParam("id", "API key ID")],
  },
];
