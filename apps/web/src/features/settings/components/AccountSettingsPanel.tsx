import React, { useState } from "react";
import { User, Lock, ShieldCheck, KeyRound, Clock, CheckCircle2, Mail, Save } from "lucide-react";
import { Button } from "../../../common/components/ui/Button";
import { Card } from "../../../common/components/ui/Card";
import { Input } from "../../../common/components/ui/Input";
import { Badge } from "../../../common/components/ui/Badge";
import { useToast } from "../../../common/context/ToastContext";
import { useAuth } from "../../../context/AuthContext";
import { api } from "../../../common/lib/api-client";
import { getErrorMessage } from "../../../common/lib/errors";
import { AdminTabHeader } from "../../admin/AdminTabHeader";
import { SecuritySessionsSection } from "./SecuritySessionsSection";

export const AccountSettingsPanel: React.FC = () => {
  const { user, updateCurrentUser } = useAuth();
  const { success, error: toastError } = useToast();

  const [username, setUsername] = useState(user?.username || "");
  const [email, setEmail] = useState(user?.email || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();

    if (newPassword && newPassword !== confirmPassword) {
      toastError("Password mismatch", "New password and confirmation do not match.");
      return;
    }

    setIsUpdating(true);
    try {
      const updatedUser = await api.auth.updateProfile({
        username: username !== user?.username ? username : undefined,
        email: email !== (user?.email || "") ? email : undefined,
        currentPassword: currentPassword || undefined,
        newPassword: newPassword || undefined,
      });

      updateCurrentUser(updatedUser);
      success("Profile updated", "Your account settings have been saved.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: unknown) {
      toastError("Failed to update profile", getErrorMessage(err));
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-6 sm:pb-8 space-y-6 max-w-6xl mx-auto">
      <AdminTabHeader
        title={
          <>
            <User className="h-5 w-5 text-accent" />
            <span>Profile &amp; Security</span>
          </>
        }
        description="Update your identity, password, two-factor authentication, SSO links, and active sessions."
      />

      <form onSubmit={handleUpdateProfile} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (8 cols): Primary Edit Forms */}
        <div className="lg:col-span-8 space-y-6">
          {/* Identity & Basic Details */}
          <Card variant="default" className="p-6">
            <div className="flex items-center gap-2 mb-4 pb-3 border-b border-border-subtle">
              <User className="h-4 w-4 text-accent" />
              <div>
                <h3 className="text-sm font-semibold text-content-primary">Account Identity</h3>
                <p className="text-[11px] text-content-muted">Update your display username across the workspace</p>
              </div>
            </div>

              <div className="space-y-4 max-w-md">
              <Input
                label="Username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                leftIcon={<User className="h-4 w-4" />}
                placeholder="Enter username"
              />

              <Input
                label="Email Address"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                leftIcon={<Mail className="h-4 w-4" />}
                placeholder="Used for sign-in and SSO matching"
              />
            </div>
          </Card>

          {/* Security & Password */}
          <Card variant="default" className="p-6">
            <div className="flex items-center gap-2 mb-4 pb-3 border-b border-border-subtle">
              <Lock className="h-4 w-4 text-accent" />
              <div>
                <h3 className="text-sm font-semibold text-content-primary">Security & Password</h3>
                <p className="text-[11px] text-content-muted">Leave fields blank if you do not want to change your password</p>
              </div>
            </div>

            <div className="space-y-4 max-w-md">
              <Input
                label="Current Password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Required if changing password"
                leftIcon={<KeyRound className="h-4 w-4" />}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="New Password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 5 characters"
                  leftIcon={<Lock className="h-4 w-4" />}
                />

                <Input
                  label="Confirm Password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  leftIcon={<Lock className="h-4 w-4" />}
                />
              </div>
            </div>
          </Card>

          {/* Save Button */}
          <div className="flex items-center justify-end">
            <Button
              type="submit"
              variant="primary"
              isLoading={isUpdating}
            >
              <Save className="h-4 w-4" />
              <span>Save Profile Changes</span>
            </Button>
          </div>
        </div>

        {/* Right Column (4 cols): Profile Overview, Roles & Session Status */}
        <div className="lg:col-span-4 space-y-6">
          {/* User Summary Card */}
          <Card variant="elevated" className="p-6">
            <div className="flex flex-col items-center text-center pb-5 border-b border-border-subtle">
              <div className="h-16 w-16 rounded-full bg-accent/20 text-accent font-bold text-xl flex items-center justify-center border border-accent-border uppercase shadow-sm mb-3">
                {user?.username?.charAt(0) || "U"}
              </div>
              <h4 className="text-base font-semibold text-content-primary">{user?.username}</h4>
              <div className="mt-1 flex items-center gap-2">
                <Badge variant={user?.role === "admin" ? "default" : "outline"}>
                  {user?.role || "user"}
                </Badge>
                <span className="flex items-center gap-1 text-[11px] text-success">
                  <span className="h-2 w-2 rounded-full bg-success" />
                  Active Session
                </span>
              </div>
            </div>

            <div className="pt-4 space-y-3 text-xs">
              <div className="flex items-center justify-between text-content-secondary">
                <span className="flex items-center gap-1.5 text-content-muted">
                  <ShieldCheck className="h-3.5 w-3.5 text-accent" />
                  Role Privilege
                </span>
                <span className="font-medium text-content-primary capitalize">{user?.role}</span>
              </div>

              <div className="flex items-center justify-between text-content-secondary">
                <span className="flex items-center gap-1.5 text-content-muted">
                  <Clock className="h-3.5 w-3.5 text-content-muted" />
                  Authentication
                </span>
                <span className="font-medium text-content-primary">
                  Session Cookie + JWT
                </span>
              </div>

              <div className="flex items-center justify-between text-content-secondary">
                <span className="flex items-center gap-1.5 text-content-muted">
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  Status
                </span>
                <span className="font-medium text-success">Verified</span>
              </div>
            </div>
          </Card>

          {/* Tips / Guidelines Card */}
          <Card variant="default" className="p-5 bg-surface/50 border-border-subtle">
            <h5 className="text-xs font-semibold text-content-primary mb-2 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-accent" />
              Account Security Best Practices
            </h5>
            <ul className="text-[11px] text-content-muted space-y-1.5 list-disc list-inside">
              <li>Use a strong password with at least 8+ characters.</li>
              <li>Enable 2FA for username/password logins.</li>
              <li>Revoke unused device sessions periodically.</li>
            </ul>
          </Card>
        </div>
      </form>

      <SecuritySessionsSection />
    </div>
  );
};
