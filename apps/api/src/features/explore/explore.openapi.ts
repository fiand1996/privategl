import type { RouteDoc } from "../../common/openapi/helpers.js";
import { ExploreSummaryResponseSchema } from "../../common/openapi/response-schemas.js";
import { ExploreListQuerySchema } from "./dto/explore.dto.js";

export const exploreOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/explore/summary",
    tag: "Explore",
    summary: "Get Explore summary (topics, gear, places, people, tags, duplicate stats)",
    spaceScoped: true,
    role: "viewer",
    responseSchema: ExploreSummaryResponseSchema,
  },
  {
    method: "get",
    path: "/explore/places",
    tag: "Explore",
    summary: "List geocoded cities/places in active Space",
    spaceScoped: true,
    role: "viewer",
    querySchema: ExploreListQuerySchema,
  },
  {
    method: "get",
    path: "/explore/duplicates",
    tag: "Explore",
    summary: "List exact SHA-256 duplicate media groups",
    spaceScoped: true,
    role: "viewer",
    responseSchema: ExploreSummaryResponseSchema,
  },
  {
    method: "get",
    path: "/explore/near-duplicates",
    tag: "Explore",
    summary: "List visual near-duplicates (ML) and rapid camera burst groups",
    spaceScoped: true,
    role: "viewer",
    responseSchema: ExploreSummaryResponseSchema,
  },
  {
    method: "post",
    path: "/explore/duplicates/backfill-hashes",
    tag: "Explore",
    summary: "Compute missing SHA-256 hashes for existing media items",
    spaceScoped: true,
    role: "editor",
  },
  {
    method: "post",
    path: "/explore/places/backfill",
    tag: "Explore",
    summary: "Reverse-geocode geotagged media items missing city/country metadata",
    spaceScoped: true,
    role: "editor",
  },
];
