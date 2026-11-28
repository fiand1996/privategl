import { pathParam, type RouteDoc } from "../../common/openapi/helpers.js";
import {
  AdminCreateUserSchema,
  AdminResetPasswordSchema,
  AdminUpdateUserSchema,
  QueryUsersSchema,
} from "./dto/user.dto.js";

export const userOpenApiRoutes: RouteDoc[] = [
  {
    method: "get",
    path: "/users",
    tag: "Users",
    summary: "List all user accounts",
    role: "admin",
    querySchema: QueryUsersSchema,
  },
  {
    method: "post",
    path: "/users",
    tag: "Users",
    summary: "Create a new user account",
    role: "admin",
    status: 201,
    bodySchema: AdminCreateUserSchema,
  },
  {
    method: "get",
    path: "/users/{id}",
    tag: "Users",
    summary: "Get user details by ID",
    role: "admin",
    params: [pathParam("id", "User ID")],
  },
  {
    method: "patch",
    path: "/users/{id}",
    tag: "Users",
    summary: "Update user role, status, or profile",
    role: "admin",
    params: [pathParam("id", "User ID")],
    bodySchema: AdminUpdateUserSchema,
  },
  {
    method: "patch",
    path: "/users/{id}/password",
    tag: "Users",
    summary: "Reset user password",
    role: "admin",
    params: [pathParam("id", "User ID")],
    bodySchema: AdminResetPasswordSchema,
  },
  {
    method: "delete",
    path: "/users/{id}",
    tag: "Users",
    summary: "Delete user account",
    role: "admin",
    params: [pathParam("id", "User ID")],
  },
];
