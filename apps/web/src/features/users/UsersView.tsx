import React, { useState, useEffect, useCallback, useTransition } from "react";
import {
  Users,
  UserPlus,
  Search,
  Edit2,
  Trash2,
  RotateCw,
  KeyRound,
  Shield,
  ShieldCheck,
  UserCheck,
  UserX,
  Mail,
  User as UserIcon,
} from "lucide-react";
import {
  type UserManagementRecord,
  UserRole,
  UserStatus,
  SseEventType,
} from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { useAuth } from "../../context/AuthContext";
import { useSSE } from "../../common/hooks/useSSE";
import { useToast } from "../../common/context/ToastContext";
import { getErrorMessage } from "../../common/lib/errors";

import { Card } from "../../common/components/ui/Card";
import { Button } from "../../common/components/ui/Button";
import { Badge } from "../../common/components/ui/Badge";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { Pagination } from "../../common/components/ui/Pagination";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { AdminTabHeader } from "../admin/AdminTabHeader";

export const UsersView: React.FC = () => {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<UserManagementRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const [loading, setLoading] = useState(true);
  const [, startTransition] = useTransition();

  // Create User Modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createUsername, setCreateUsername] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [createRole, setCreateRole] = useState<UserRole>(UserRole.USER);
  const [creating, setCreating] = useState(false);

  // Edit User Modal
  const [editingUser, setEditingUser] = useState<UserManagementRecord | null>(null);
  const [editUsername, setEditUsername] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState<UserRole>(UserRole.USER);
  const [editStatus, setEditStatus] = useState<UserStatus>(UserStatus.ACTIVE);
  const [updating, setUpdating] = useState(false);

  // Reset Password Modal
  const [pwdTargetUser, setPwdTargetUser] = useState<UserManagementRecord | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resettingPwd, setResettingPwd] = useState(false);

  // Delete Confirm Dialog
  const [deletingUser, setDeletingUser] = useState<UserManagementRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { success, error: toastError } = useToast();

  const loadUsers = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.users.list({
          page,
          limit,
          search: search.trim() || undefined,
          role: roleFilter !== "all" ? (roleFilter as UserRole) : undefined,
          status: statusFilter !== "all" ? (statusFilter as UserStatus) : undefined,
        });

        startTransition(() => {
          setUsers(res.users);
          setTotal(res.pagination.total);
          setTotalPages(res.pagination.totalPages);
        });
      } catch (err: unknown) {
        if (!silent) {
          toastError("Failed to fetch users", getErrorMessage(err));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [page, limit, search, roleFilter, statusFilter, toastError]
  );

  useEffect(() => {
    loadUsers(false);
  }, [loadUsers]);

  // Real-time synchronization via SSE
  useSSE({
    onEvent: {
      [SseEventType.USER_UPDATED]: () => loadUsers(true),
      [SseEventType.USER_DELETED]: () => loadUsers(true),
    },
  });

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createUsername.trim() || !createPassword.trim()) return;

    setCreating(true);
    try {
      await api.users.create({
        username: createUsername.trim(),
        email: createEmail.trim() || undefined,
        password: createPassword.trim(),
        role: createRole,
      });

      success("User created", `Account "${createUsername}" has been created.`);
      setCreateModalOpen(false);
      setCreateUsername("");
      setCreateEmail("");
      setCreatePassword("");
      setCreateRole(UserRole.USER);
      loadUsers(true);
    } catch (err: unknown) {
      toastError("Failed to create user", getErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const handleOpenEdit = (target: UserManagementRecord) => {
    setEditingUser(target);
    setEditUsername(target.username);
    setEditEmail(target.email || "");
    setEditRole(target.role);
    setEditStatus(target.status);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    setUpdating(true);
    try {
      await api.users.update(editingUser.id, {
        username: editUsername.trim() !== editingUser.username ? editUsername.trim() : undefined,
        email: editEmail.trim() || undefined,
        role: editRole,
        status: editStatus,
      });

      success("User updated", `Account details for "${editingUser.username}" saved.`);
      setEditingUser(null);
      loadUsers(true);
    } catch (err: unknown) {
      toastError("Failed to update user", getErrorMessage(err));
    } finally {
      setUpdating(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdTargetUser || !newPassword.trim()) return;

    setResettingPwd(true);
    try {
      await api.users.resetPassword(pwdTargetUser.id, {
        newPassword: newPassword.trim(),
      });

      success("Password Reset", `Password for "${pwdTargetUser.username}" has been updated.`);
      setPwdTargetUser(null);
      setNewPassword("");
    } catch (err: unknown) {
      toastError("Failed to reset password", getErrorMessage(err));
    } finally {
      setResettingPwd(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deletingUser) return;
    setDeleting(true);
    try {
      await api.users.delete(deletingUser.id);
      success("User deleted", `User "${deletingUser.username}" removed successfully.`);
      setDeletingUser(null);
      loadUsers(true);
    } catch (err: unknown) {
      toastError("Failed to delete user", getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-6 sm:pb-8 space-y-6 max-w-6xl mx-auto">
      <AdminTabHeader
        title={
          <>
            <Users className="h-5 w-5 text-accent" />
            <span>User Management</span>
          </>
        }
        description="Manage user accounts, assign roles, enforce account status, and reset credentials."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadUsers(false)}
              isLoading={loading && users.length > 0}
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setCreateModalOpen(true)}
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Add User</span>
            </Button>
          </>
        }
      />

      {/* Search & Filter Controls */}
      <Card variant="default" className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          {/* Search Query */}
          <div className="sm:col-span-6">
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by username or email..."
              leftIcon={<Search className="h-4 w-4" />}
            />
          </div>

          {/* Role Filter */}
          <div className="sm:col-span-3">
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by Role"
              className="w-full h-9 rounded-xl border border-border-default bg-surface px-3 text-xs text-content-primary focus:border-accent focus:outline-none transition-colors"
            >
              <option value="all">All Roles</option>
              <option value={UserRole.ADMIN}>Admin</option>
              <option value={UserRole.USER}>User</option>
            </select>
          </div>

          {/* Status Filter */}
          <div className="sm:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by Status"
              className="w-full h-9 rounded-xl border border-border-default bg-surface px-3 text-xs text-content-primary focus:border-accent focus:outline-none transition-colors"
            >
              <option value="all">All Statuses</option>
              <option value={UserStatus.ACTIVE}>Active</option>
              <option value={UserStatus.SUSPENDED}>Suspended</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Users Data Table */}
      <Card variant="elevated" className="overflow-hidden">
        {loading && users.length === 0 ? (
          <div className="p-6 space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : users.length === 0 ? (
          <EmptyState
            title="No users found"
            description="No user accounts match the current filter criteria."
            actionLabel="Add New User"
            onAction={() => setCreateModalOpen(true)}
            icon={<Users className="h-10 w-10 text-content-muted" />}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border-default bg-surface-hover/50 text-content-secondary uppercase text-[10px] tracking-wider font-semibold">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-4">Registered</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {users.map((u) => {
                  const isCurrent = currentUser?.id === u.id;
                  const isOtherAdmin = u.role === UserRole.ADMIN && !isCurrent;
                  const cannotDelete = isCurrent || isOtherAdmin;
                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-surface-hover/40 transition-colors"
                    >
                      <td className="py-3.5 px-4 min-w-[200px]">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-accent font-semibold uppercase text-xs border border-accent-border">
                            {u.username.slice(0, 2)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium text-content-primary">
                              <span className="truncate">{u.username}</span>
                              {isCurrent && (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                                  You
                                </Badge>
                              )}
                            </div>
                            {u.email && (
                              <div className="flex items-center gap-1 text-content-muted text-[11px] truncate">
                                <Mail className="h-3 w-3 shrink-0" />
                                <span>{u.email}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge
                          variant={u.role === UserRole.ADMIN ? "info" : "default"}
                          className="capitalize flex items-center gap-1 w-fit"
                        >
                          {u.role === UserRole.ADMIN ? (
                            <ShieldCheck className="h-3 w-3" />
                          ) : (
                            <Shield className="h-3 w-3" />
                          )}
                          {u.role}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge
                          variant={u.status === UserStatus.ACTIVE ? "success" : "danger"}
                          className="capitalize flex items-center gap-1 w-fit"
                        >
                          {u.status === UserStatus.ACTIVE ? (
                            <UserCheck className="h-3 w-3" />
                          ) : (
                            <UserX className="h-3 w-3" />
                          )}
                          {u.status}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 text-content-muted font-mono text-[11px]">
                        {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "Never"}
                      </td>
                      <td className="py-3.5 px-4 text-content-muted font-mono text-[11px]">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenEdit(u)}
                            title="Edit Role & Status"
                          >
                            <Edit2 className="h-3.5 w-3.5 text-content-secondary" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setPwdTargetUser(u);
                              setNewPassword("");
                            }}
                            title="Reset Password"
                          >
                            <KeyRound className="h-3.5 w-3.5 text-warning" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={cannotDelete}
                            onClick={() => setDeletingUser(u)}
                            title={
                              isCurrent
                                ? "Cannot delete own account"
                                : isOtherAdmin
                                  ? "Cannot delete another administrator"
                                  : "Delete User"
                            }
                          >
                            <Trash2 className={`h-3.5 w-3.5 ${cannotDelete ? "opacity-30" : "text-danger"}`} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Server-Side Pagination Footer */}
        {total > 0 && (
          <div className="border-t border-border-default p-3">
            <Pagination
              page={page}
              totalPages={totalPages}
              totalItems={total}
              limit={limit}
              onPageChange={(p) => setPage(p)}
              onLimitChange={(l) => {
                setLimit(l);
                setPage(1);
              }}
              itemName="users"
            />
          </div>
        )}
      </Card>

      {/* Modal: Create User */}
      <Modal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Add New User Account"
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <Input
            label="Username"
            required
            value={createUsername}
            onChange={(e) => setCreateUsername(e.target.value)}
            placeholder="e.g. jdoe"
            leftIcon={<UserIcon className="h-4 w-4" />}
            autoFocus
          />

          <Input
            label="Email Address (Optional)"
            type="email"
            value={createEmail}
            onChange={(e) => setCreateEmail(e.target.value)}
            placeholder="jdoe@example.com"
            leftIcon={<Mail className="h-4 w-4" />}
          />

          <Input
            label="Initial Password"
            type="password"
            required
            value={createPassword}
            onChange={(e) => setCreatePassword(e.target.value)}
            placeholder="Minimum 5 characters"
            leftIcon={<KeyRound className="h-4 w-4" />}
          />

          <div>
            <label className="block text-xs font-medium text-content-secondary mb-1.5">
              Role
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[UserRole.USER, UserRole.ADMIN].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setCreateRole(r)}
                  className={`py-2 px-3 rounded-xl border text-xs font-medium capitalize transition-all cursor-pointer ${
                    createRole === r
                      ? "border-accent bg-accent-subtle text-accent font-semibold shadow-xs"
                      : "border-border-default bg-surface text-content-secondary hover:bg-surface-hover"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={creating}
            >
              Create Account
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit User */}
      <Modal
        isOpen={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={`Edit User: ${editingUser?.username}`}
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <Input
            label="Username"
            required
            value={editUsername}
            onChange={(e) => setEditUsername(e.target.value)}
            leftIcon={<UserIcon className="h-4 w-4" />}
          />

          <Input
            label="Email Address"
            type="email"
            value={editEmail}
            onChange={(e) => setEditEmail(e.target.value)}
            placeholder="name@example.com"
            leftIcon={<Mail className="h-4 w-4" />}
          />

          <div>
            <label className="block text-xs font-medium text-content-secondary mb-1.5">
              Account Role
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[UserRole.USER, UserRole.ADMIN].map((r) => {
                const isProtectedAdminRole =
                  editingUser?.role === UserRole.ADMIN && r !== UserRole.ADMIN;
                return (
                  <button
                    key={r}
                    type="button"
                    disabled={isProtectedAdminRole}
                    onClick={() => setEditRole(r)}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium capitalize transition-all ${
                      isProtectedAdminRole
                        ? "opacity-40 cursor-not-allowed border-border-subtle bg-surface text-content-muted"
                        : "cursor-pointer " +
                          (editRole === r
                            ? "border-accent bg-accent-subtle text-accent font-semibold shadow-xs"
                            : "border-border-default bg-surface text-content-secondary hover:bg-surface-hover")
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
            {editingUser?.role === UserRole.ADMIN && (
              <p className="mt-1.5 text-[11px] text-content-muted">
                Administrator privileges cannot be removed from admin accounts.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-content-secondary mb-1.5">
              Account Status
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[UserStatus.ACTIVE, UserStatus.SUSPENDED].map((s) => {
                const isProtectedAdminSuspend =
                  editingUser?.role === UserRole.ADMIN && s === UserStatus.SUSPENDED;
                return (
                  <button
                    key={s}
                    type="button"
                    disabled={isProtectedAdminSuspend}
                    onClick={() => setEditStatus(s)}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium capitalize transition-all ${
                      isProtectedAdminSuspend
                        ? "opacity-40 cursor-not-allowed border-border-subtle bg-surface text-content-muted"
                        : "cursor-pointer " +
                          (editStatus === s
                            ? s === UserStatus.ACTIVE
                              ? "border-success-border bg-success-subtle text-success font-semibold shadow-xs"
                              : "border-danger-border bg-danger-subtle text-danger font-semibold shadow-xs"
                            : "border-border-default bg-surface text-content-secondary hover:bg-surface-hover")
                    }`}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingUser(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={updating}
            >
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Reset Password */}
      <Modal
        isOpen={Boolean(pwdTargetUser)}
        onClose={() => setPwdTargetUser(null)}
        title={`Reset Password: ${pwdTargetUser?.username}`}
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          <p className="text-xs text-content-secondary">
            Set a new temporary or permanent password for this account.
          </p>

          <Input
            label="New Password"
            type="password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimum 5 characters"
            autoFocus
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPwdTargetUser(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={resettingPwd}
            >
              Update Password
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete User Confirm Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deletingUser)}
        onClose={() => setDeletingUser(null)}
        onConfirm={handleDeleteUser}
        title="Delete User Account"
        description={`Are you sure you want to delete user "${deletingUser?.username}"? All associated data (items, API keys) will be permanently purged.`}
        isDestructive
        confirmLabel="Delete User"
        isLoading={deleting}
      />
    </div>
  );
};
