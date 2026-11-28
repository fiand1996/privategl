import type { RouteDoc } from "../../common/openapi/helpers.js";
import { LoginSchema, RegisterSchema, UpdateProfileSchema } from "./dto/auth.dto.js";

export const authOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/auth/setup-status",
    tag: "Auth",
    summary: "Check initial admin setup status",
    auth: false,
  },
  {
    method: "post",
    path: "/auth/login",
    tag: "Auth",
    summary: "Authenticate with username and password",
    auth: false,
    bodySchema: LoginSchema,
  },
  {
    method: "post",
    path: "/auth/register",
    tag: "Auth",
    summary: "Register initial admin or new user account",
    auth: false,
    status: 201,
    bodySchema: RegisterSchema,
  },
  {
    method: "get",
    path: "/auth/me",
    tag: "Auth",
    summary: "Get current authenticated user profile",
  },
  {
    method: "patch",
    path: "/auth/profile",
    tag: "Auth",
    summary: "Update current user profile or password",
    bodySchema: UpdateProfileSchema,
  },
];
