import { SYSTEM_QUEUE_ACTIONS, SYSTEM_QUEUE_IDS } from "@repo/contracts";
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
  {
    method: "get",
    path: "/health/jobs",
    tag: "Health",
    summary: "Get background queue counts, active scans, and maintenance settings",
    auth: true,
    role: "admin",
  },
  {
    method: "post",
    path: "/health/jobs/{queueId}/{action}",
    tag: "Health",
    summary: "Run a control action on a background BullMQ queue",
    auth: true,
    role: "admin",
    params: [
      {
        name: "queueId",
        in: "path",
        required: true,
        description: "Target background queue identifier",
        schema: { type: "string", enum: [...SYSTEM_QUEUE_IDS] },
      },
      {
        name: "action",
        in: "path",
        required: true,
        description: "Action to execute on the queue",
        schema: { type: "string", enum: [...SYSTEM_QUEUE_ACTIONS] },
      },
    ],
  },
];
