import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import { MomentDetailQuerySchema, QueryMomentsSchema } from "./dto/moment.dto.js";

export const momentOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/moments",
    tag: "Moments",
    summary: "List automatic On This Day, Trip, and Monthly Highlight moments",
    spaceScoped: true,
    role: "viewer",
    querySchema: QueryMomentsSchema,
  },
  {
    method: "get",
    path: "/moments/{key}",
    tag: "Moments",
    summary: "Get paginated media timeline for a specific moment key",
    spaceScoped: true,
    role: "viewer",
    params: [pathParam("key", "Moment key")],
    querySchema: MomentDetailQuerySchema,
  },
  {
    method: "post",
    path: "/moments/{key}/dismiss",
    tag: "Moments",
    summary: "Dismiss a moment for the current user",
    spaceScoped: true,
    role: "viewer",
    params: [pathParam("key", "Moment key")],
  },
  {
    method: "delete",
    path: "/moments/{key}/dismiss",
    tag: "Moments",
    summary: "Restore a previously dismissed moment",
    spaceScoped: true,
    role: "viewer",
    params: [pathParam("key", "Moment key")],
  },
];
