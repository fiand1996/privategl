import { queryParam, type RouteDoc } from "../../common/openapi/helpers.js";
import { ReindexMlSchema, SearchByRegionSchema } from "./dto/ml.dto.js";

export const mlOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/ml/status",
    tag: "Machine Learning",
    summary: "Get global ML service health, loaded models, queue state, and Space indexing stats",
    spaceScoped: true,
    role: "viewer",
    params: [queryParam("refresh", { type: "string", enum: ["1", "true"] }, "Bypass cached health check")],
  },
  {
    method: "post",
    path: "/ml/index",
    tag: "Machine Learning",
    summary: "Queue pending media items in active Space for enabled ML pipelines",
    spaceScoped: true,
    role: "editor",
  },
  {
    method: "post",
    path: "/ml/reindex",
    tag: "Machine Learning",
    summary: "Force reset and re-queue selected ML modules across Space or mediaIds",
    spaceScoped: true,
    role: "editor",
    bodySchema: ReindexMlSchema,
  },
  {
    method: "post",
    path: "/ml/cluster-faces",
    tag: "Machine Learning",
    summary: "Run unassigned face clustering across active Space",
    spaceScoped: true,
    role: "editor",
  },
  {
    method: "post",
    path: "/ml/pause",
    tag: "Machine Learning",
    summary: "Pause global ml-processing-queue",
    role: "admin",
  },
  {
    method: "post",
    path: "/ml/resume",
    tag: "Machine Learning",
    summary: "Resume global ml-processing-queue",
    role: "admin",
  },
  {
    method: "post",
    path: "/ml/unload",
    tag: "Machine Learning",
    summary: "Unload ML models from remote/local VRAM",
    role: "admin",
  },
  {
    method: "post",
    path: "/ml/search-region",
    tag: "Machine Learning",
    summary: "Search visually similar media using a normalized crop box from an image",
    spaceScoped: true,
    role: "viewer",
    bodySchema: SearchByRegionSchema,
  },
];
