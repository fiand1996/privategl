import { z } from "zod";
import { UserRole } from "@repo/contracts";

export { UserRole };

export const LoginSchema = z.object({
  username: z.string().min(3).max(50),
  password: z.string().min(5).max(100),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export const RegisterSchema = z.object({
  username: z.string().min(3).max(50),
  email: z.string().email().optional().or(z.literal("")),
  password: z.string().min(5).max(100),
});
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const UpdateProfileSchema = z.object({
  username: z.string().min(3).max(50).optional(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(5).max(100).optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

export interface TokenPayload {
  userId: string;
  username: string;
  role: UserRole;
}
