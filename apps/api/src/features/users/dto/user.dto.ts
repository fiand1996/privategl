import { SortOrder, UserRole, UserSortBy, UserStatus } from "@repo/contracts";
import { z } from "zod";

export const AdminCreateUserSchema = z.object({
  username: z.string().min(3).max(50),
  password: z.string().min(5).max(100),
  email: z.string().email().optional().or(z.literal("")),
  role: z.enum(UserRole).optional().default(UserRole.USER),
});
export type AdminCreateUserInput = z.infer<typeof AdminCreateUserSchema>;

export const AdminUpdateUserSchema = z.object({
  username: z.string().min(3).max(50).optional(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  role: z.enum(UserRole).optional(),
  status: z.enum(UserStatus).optional(),
});
export type AdminUpdateUserInput = z.infer<typeof AdminUpdateUserSchema>;

export const AdminResetPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(5, "Password must be at least 5 characters")
    .max(100),
});
export type AdminResetPasswordInput = z.infer<typeof AdminResetPasswordSchema>;

export const QueryUsersSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().optional(),
  role: z.enum(UserRole).optional(),
  status: z.enum(UserStatus).optional(),
  sortBy: z.enum(UserSortBy).default(UserSortBy.CREATED_AT),
  sortOrder: z.enum(SortOrder).default(SortOrder.DESC),
});
export type QueryUsersInput = z.infer<typeof QueryUsersSchema>;
