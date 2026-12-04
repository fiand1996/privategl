import type { RouteDoc } from "../../common/openapi/helpers.js";
import { HealthCheckResultSchema } from "../../common/openapi/response-schemas.js";

export const healthOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/health",
    tag: "Health",
    summary: "Check API, SQLite, and Redis health",
    auth: false,
    responseSchema: HealthCheckResultSchema,
  },
  {
    method: "get",
    path: "/health/update",
    tag: "Health",
    summary: "Check GitHub latest release update status",
    auth: true,
    role: "admin",
    params: [
      {
        name: "refresh",
        in: "query",
        required: false,
        description: "Set to true or 1 to bypass the 6-hour in-memory release cache",
        schema: { type: "boolean" },
      },
    ],
  },
];
