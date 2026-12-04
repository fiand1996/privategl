import { z } from "zod";
import { AccentPreset, ThemeMode, UiDensity, UserRole } from "@repo/contracts";

export { UserRole };

export const AppearanceSettingsSchema = z.object({
  theme: z.nativeEnum(ThemeMode),
  accent: z.nativeEnum(AccentPreset),
  customAccent: z.string().regex(/^#[\da-fA-F]{6}$/),
  density: z.nativeEnum(UiDensity),
});

export const LoginSchema = z.object({
  username: z.string().trim().min(1, "Username or email is required").max(120),
  password: z.string().min(1, "Password is required").max(100),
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
  appearance: AppearanceSettingsSchema.optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

export const TwoFactorVerifyLoginSchema = z.object({
  challengeToken: z.string().min(1),
  code: z.string().trim().min(4).max(32),
});

export const RefreshTokenBodySchema = z.object({
  refreshToken: z.string().trim().min(1).max(512).optional(),
});

export const TwoFactorSetupSchema = z.object({
  password: z.string().min(1),
});

export const TwoFactorEnableSchema = z.object({
  code: z.string().trim().min(6).max(12),
});

export const TwoFactorConfirmSchema = z.object({
  password: z.string().min(1),
  code: z.string().trim().min(4).max(32),
});

export const UpdateOidcConfigSchema = z.object({
  enabled: z.boolean().optional(),
  displayName: z.string().trim().min(1).max(60).optional(),
  issuerUrl: z.string().trim().max(500).optional(),
  clientId: z.string().trim().max(255).optional(),
  clientSecret: z.string().max(1000).nullable().optional(),
  scopes: z.string().trim().min(1).max(300).optional(),
  autoLinkByEmail: z.boolean().optional(),
});
export type UpdateOidcConfigDto = z.infer<typeof UpdateOidcConfigSchema>;

export interface TokenPayload {
  userId: string;
  username: string;
  role: UserRole;
  sid?: string;
}
