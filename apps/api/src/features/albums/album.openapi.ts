import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import {
  AlbumRecordSchema,
  AlbumsListResponseSchema,
} from "../../common/openapi/response-schemas.js";
import {
  CreateVirtualAlbumSchema,
  QueryAlbumsSchema,
  UpdateVirtualAlbumSchema,
} from "./dto/album.dto.js";

export const albumOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/albums",
    tag: "Albums",
    summary: "List directory or virtual/smart albums",
    spaceScoped: true,
    role: "viewer",
    querySchema: QueryAlbumsSchema,
    responseSchema: AlbumsListResponseSchema,
  },
  {
    method: "post",
    path: "/albums",
    tag: "Albums",
    summary: "Create a virtual or smart album",
    spaceScoped: true,
    role: "editor",
    status: 201,
    bodySchema: CreateVirtualAlbumSchema,
    responseSchema: AlbumRecordSchema,
  },
  {
    method: "get",
    path: "/albums/{id}",
    tag: "Albums",
    summary: "Get album details",
    spaceScoped: true,
    role: "viewer",
    params: [pathParam("id", "Album ID")],
    responseSchema: AlbumRecordSchema,
  },
  {
    method: "get",
    path: "/albums/{id}/download-zip",
    tag: "Albums",
    summary: "Download all media in an album as a ZIP archive",
    spaceScoped: true,
    role: "viewer",
    params: [pathParam("id", "Album ID")],
    responseContentType: "application/zip",
    responseDescription: "Streamed ZIP archive",
  },
  {
    method: "patch",
    path: "/albums/{id}",
    tag: "Albums",
    summary: "Update virtual album metadata, members, or smart rule",
    spaceScoped: true,
    role: "editor",
    params: [pathParam("id", "Album ID")],
    bodySchema: UpdateVirtualAlbumSchema,
  },
  {
    method: "delete",
    path: "/albums/{id}",
    tag: "Albums",
    summary: "Delete a virtual album (files remain untouched)",
    spaceScoped: true,
    role: "editor",
    params: [pathParam("id", "Album ID")],
  },
];
