import type { RouteDoc } from "../../common/openapi/helpers.js";

export const healthOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/health",
    tag: "Health",
    summary: "Check API, SQLite, and Redis health",
    auth: false,
  },
];
