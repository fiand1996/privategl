import { z } from "zod";
import { UserRole, UserStatus } from "@repo/contracts";

export const AdminCreateUserSchema = z.object({
  username: z.string().min(3).max(50),
  password: z.string().min(5).max(100),
  email: z.string().email().optional().or(z.literal("")),
  role: z.nativeEnum(UserRole).optional().default(UserRole.USER),
});
export type AdminCreateUserInput = z.infer<typeof AdminCreateUserSchema>;

export const AdminUpdateUserSchema = z.object({
  username: z.string().min(3).max(50).optional(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  role: z.nativeEnum(UserRole).optional(),
  status: z.nativeEnum(UserStatus).optional(),
});
export type AdminUpdateUserInput = z.infer<typeof AdminUpdateUserSchema>;

export const AdminResetPasswordSchema = z.object({
  newPassword: z.string().min(5, "Password must be at least 5 characters").max(100),
});
export type AdminResetPasswordInput = z.infer<typeof AdminResetPasswordSchema>;

export const QueryUsersSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().optional(),
  role: z.nativeEnum(UserRole).optional(),
  status: z.nativeEnum(UserStatus).optional(),
  sortBy: z.enum(["createdAt", "username", "role", "status", "lastLoginAt"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});
export type QueryUsersInput = z.infer<typeof QueryUsersSchema>;
