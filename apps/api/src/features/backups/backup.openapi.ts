import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import { CreateBackupSchema } from "./dto/backup.dto.js";

export const backupOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/backups",
    tag: "Backups",
    summary: "List saved SQLite database backups on server",
    role: "admin",
  },
  {
    method: "post",
    path: "/backups",
    tag: "Backups",
    summary: "Create a consistent online SQLite backup snapshot (.db)",
    role: "admin",
    status: 201,
    bodySchema: CreateBackupSchema,
  },
  {
    method: "get",
    path: "/backups/{filename}/download",
    tag: "Backups",
    summary: "Download a saved SQLite backup file (.db)",
    role: "admin",
    params: [pathParam("filename", "Backup filename ending in .db")],
    responseContentType: "application/vnd.sqlite3",
    responseDescription: "SQLite database backup file",
  },
  {
    method: "delete",
    path: "/backups/{filename}",
    tag: "Backups",
    summary: "Delete a saved SQLite backup file from server",
    role: "admin",
    params: [pathParam("filename", "Backup filename ending in .db")],
  },
];
