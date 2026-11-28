import type { RouteDoc } from "../../common/openapi/helpers.js";
import { UpdateSettingsSchema } from "./dto/settings.dto.js";

export const settingsOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/settings",
    tag: "Settings",
    summary: "Get public & server configuration settings",
    auth: false,
  },
  {
    method: "patch",
    path: "/settings",
    tag: "Settings",
    summary: "Update server configuration settings",
    bodySchema: UpdateSettingsSchema,
  },
];
