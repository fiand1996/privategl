import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/models/auth_models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';
import '../../auth/auth_provider.dart';

class ProfileSecurityTab extends ConsumerStatefulWidget {
  const ProfileSecurityTab({super.key});

  @override
  ConsumerState<ProfileSecurityTab> createState() => _ProfileSecurityTabState();
}

class _ProfileSecurityTabState extends ConsumerState<ProfileSecurityTab> {
  final _usernameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _currentPassCtrl = TextEditingController();
  final _newPassCtrl = TextEditingController();
  final _confirmPassCtrl = TextEditingController();

  bool _savingProfile = false;
  bool _savingPassword = false;
  bool _showCurrentPass = false;
  bool _showNewPass = false;
  bool _loadingSessions = false;
  bool _revokingAll = false;
  String? _revokingSessionId;
  List<UserSessionRecord> _sessions = const [];
  String? _sessionsError;

  @override
  void initState() {
    super.initState();
    final user = ref.read(authProvider).user;
    if (user != null) {
      _usernameCtrl.text = user.username;
      _emailCtrl.text = user.email ?? '';
    }
    Future.microtask(_loadSessions);
  }

  @override
  void dispose() {
    _usernameCtrl.dispose();
    _emailCtrl.dispose();
    _currentPassCtrl.dispose();
    _newPassCtrl.dispose();
    _confirmPassCtrl.dispose();
    super.dispose();
  }

  void _showSnack(String message, {bool isError = false}) {
    if (!mounted) return;
    final p = context.palette;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError ? p.danger : null,
      ),
    );
  }

  Future<void> _saveIdentity() async {
    final user = ref.read(authProvider).user;
    final username = _usernameCtrl.text.trim();
    final email = _emailCtrl.text.trim();

    if (username.isEmpty) {
      _showSnack('Username cannot be empty.', isError: true);
      return;
    }

    final usernameChanged = username != (user?.username ?? '');
    final emailChanged = email != (user?.email ?? '');
    if (!usernameChanged && !emailChanged) {
      _showSnack('No profile changes to save.');
      return;
    }

    setState(() => _savingProfile = true);
    try {
      final updated = await ref.read(apiClientProvider).updateProfile(
            username: usernameChanged ? username : null,
            email: emailChanged ? email : null,
          );
      ref.read(authProvider.notifier).updateCurrentUser(updated);
      _showSnack('Profile updated.');
    } catch (e) {
      _showSnack(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _savingProfile = false);
    }
  }

  Future<void> _updatePassword() async {
    final currentPassword = _currentPassCtrl.text;
    final newPassword = _newPassCtrl.text;
    final confirmPassword = _confirmPassCtrl.text;

    if (currentPassword.isEmpty || newPassword.isEmpty) {
      _showSnack('Enter both current and new passwords.', isError: true);
      return;
    }
    if (newPassword.length < 8) {
      _showSnack('New password must be at least 8 characters.', isError: true);
      return;
    }
    if (newPassword != confirmPassword) {
      _showSnack('New password and confirmation do not match.', isError: true);
      return;
    }

    setState(() => _savingPassword = true);
    try {
      final updated = await ref.read(apiClientProvider).updateProfile(
            currentPassword: currentPassword,
            newPassword: newPassword,
          );
      ref.read(authProvider.notifier).updateCurrentUser(updated);
      _currentPassCtrl.clear();
      _newPassCtrl.clear();
      _confirmPassCtrl.clear();
      _showSnack('Password updated.');
    } catch (e) {
      _showSnack(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _savingPassword = false);
    }
  }

  Future<void> _loadSessions() async {
    final auth = ref.read(authProvider);
    if (auth.usingApiKey) return;

    setState(() {
      _loadingSessions = true;
      _sessionsError = null;
    });
    try {
      final items = await ref.read(apiClientProvider).listSessions();
      if (mounted) {
        setState(() => _sessions = items);
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _sessionsError = e.toString().replaceFirst('Exception: ', '');
        });
      }
    } finally {
      if (mounted) setState(() => _loadingSessions = false);
    }
  }

  Future<void> _revokeSession(UserSessionRecord session) async {
    setState(() => _revokingSessionId = session.id);
    try {
      await ref.read(apiClientProvider).revokeSession(session.id);
      if (session.isCurrent) {
        await ref.read(authProvider.notifier).logout();
        return;
      }
      await _loadSessions();
      _showSnack('Session revoked.');
    } catch (e) {
      _showSnack(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _revokingSessionId = null);
    }
  }

  Future<void> _revokeOtherSessions() async {
    setState(() => _revokingAll = true);
    try {
      await ref.read(apiClientProvider).revokeOtherSessions();
      await _loadSessions();
      _showSnack('Signed out of all other sessions.');
    } catch (e) {
      _showSnack(e.toString().replaceFirst('Exception: ', ''), isError: true);
    } finally {
      if (mounted) setState(() => _revokingAll = false);
    }
  }

  String _formatDate(DateTime? dt) {
    if (dt == null) return 'Unknown';
    final local = dt.toLocal();
    final y = local.year.toString().padLeft(4, '0');
    final m = local.month.toString().padLeft(2, '0');
    final d = local.day.toString().padLeft(2, '0');
    final hh = local.hour.toString().padLeft(2, '0');
    final mm = local.minute.toString().padLeft(2, '0');
    return '$y-$m-$d $hh:$mm';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = ref.watch(authProvider);
    final user = auth.user;
    final otherSessionCount = _sessions.where((s) => !s.isCurrent).length;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 22,
                  backgroundColor: p.accent,
                  foregroundColor: p.accentForeground,
                  child: Text(
                    (user?.username.trim().isNotEmpty == true
                            ? user!.username.trim()[0]
                            : 'A')
                        .toUpperCase(),
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        user?.username ?? 'Connected User',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: p.contentPrimary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        auth.usingApiKey
                            ? 'Authenticated via API Key'
                            : '${user?.role.value.toUpperCase() ?? 'USER'} ACCOUNT',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                          color: p.contentMuted,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _SectionTitle(
                  icon: Icons.person_outline,
                  title: 'Account Identity',
                  subtitle: 'Update your username and email address',
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: _usernameCtrl,
                  autocorrect: false,
                  decoration: const InputDecoration(
                    labelText: 'Username',
                    prefixIcon: Icon(Icons.person_outline, size: 18),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _emailCtrl,
                  keyboardType: TextInputType.emailAddress,
                  autocorrect: false,
                  decoration: const InputDecoration(
                    labelText: 'Email Address',
                    prefixIcon: Icon(Icons.mail_outline, size: 18),
                  ),
                ),
                const SizedBox(height: 14),
                Align(
                  alignment: Alignment.centerRight,
                  child: FilledButton.icon(
                    onPressed: _savingProfile ? null : _saveIdentity,
                    icon: _savingProfile
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.save_outlined, size: 17),
                    label: const Text('Save Profile'),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  Icons.verified_user_outlined,
                  size: 20,
                  color: user?.twoFactorEnabled == true ? p.success : p.warning,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              'Two-Factor Authentication',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w700,
                                color: p.contentPrimary,
                              ),
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: (user?.twoFactorEnabled == true
                                      ? p.success
                                      : p.warning)
                                  .withValues(alpha: 0.14),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              user?.twoFactorEnabled == true
                                  ? 'Enabled'
                                  : 'Off',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                color: user?.twoFactorEnabled == true
                                    ? p.success
                                    : p.warning,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Mobile login verifies 2FA & recovery codes automatically. Setup and recovery code management remain on the Web UI.',
                        style: TextStyle(
                          fontSize: 12,
                          height: 1.35,
                          color: p.contentMuted,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        if (auth.usingApiKey) ...[
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(
                children: [
                  Icon(Icons.vpn_key_outlined, size: 18, color: p.accent),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'Password changes and session management require signing in with your password instead of an API Key.',
                      style: TextStyle(
                        fontSize: 12.5,
                        height: 1.35,
                        color: p.contentSecondary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ] else ...[
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const _SectionTitle(
                    icon: Icons.lock_outline,
                    title: 'Security & Password',
                    subtitle: 'Change your account password',
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: _currentPassCtrl,
                    obscureText: !_showCurrentPass,
                    decoration: InputDecoration(
                      labelText: 'Current Password',
                      prefixIcon: const Icon(Icons.key_outlined, size: 18),
                      suffixIcon: IconButton(
                        onPressed: () => setState(
                          () => _showCurrentPass = !_showCurrentPass,
                        ),
                        icon: Icon(
                          _showCurrentPass
                              ? Icons.visibility_off_outlined
                              : Icons.visibility_outlined,
                          size: 18,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _newPassCtrl,
                    obscureText: !_showNewPass,
                    decoration: InputDecoration(
                      labelText: 'New Password (min 8 chars)',
                      prefixIcon: const Icon(Icons.lock_outline, size: 18),
                      suffixIcon: IconButton(
                        onPressed: () =>
                            setState(() => _showNewPass = !_showNewPass),
                        icon: Icon(
                          _showNewPass
                              ? Icons.visibility_off_outlined
                              : Icons.visibility_outlined,
                          size: 18,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _confirmPassCtrl,
                    obscureText: !_showNewPass,
                    decoration: const InputDecoration(
                      labelText: 'Confirm New Password',
                      prefixIcon: Icon(Icons.lock_outline, size: 18),
                    ),
                  ),
                  const SizedBox(height: 14),
                  Align(
                    alignment: Alignment.centerRight,
                    child: FilledButton.icon(
                      onPressed: _savingPassword ? null : _updatePassword,
                      icon: _savingPassword
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.password_outlined, size: 17),
                      label: const Text('Update Password'),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      const Expanded(
                        child: _SectionTitle(
                          icon: Icons.devices_outlined,
                          title: 'Active Sessions',
                          subtitle: 'Devices currently signed in to your account',
                        ),
                      ),
                      IconButton(
                        tooltip: 'Refresh sessions',
                        onPressed: _loadingSessions ? null : _loadSessions,
                        icon: const Icon(Icons.refresh, size: 19),
                      ),
                    ],
                  ),
                  if (otherSessionCount > 0) ...[
                    const SizedBox(height: 8),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: OutlinedButton.icon(
                        onPressed: _revokingAll ? null : _revokeOtherSessions,
                        icon: Icon(
                          Icons.logout,
                          size: 16,
                          color: p.danger,
                        ),
                        label: Text(
                          _revokingAll
                              ? 'Revoking...'
                              : 'Revoke $otherSessionCount other session(s)',
                          style: TextStyle(color: p.danger, fontSize: 12.5),
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 10),
                  if (_loadingSessions && _sessions.isEmpty)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 16),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  else if (_sessionsError != null && _sessions.isEmpty)
                    Text(
                      _sessionsError!,
                      style: TextStyle(fontSize: 12.5, color: p.danger),
                    )
                  else if (_sessions.isEmpty)
                    Text(
                      'No active session records found.',
                      style: TextStyle(fontSize: 12.5, color: p.contentMuted),
                    )
                  else
                    ..._sessions.map((session) {
                      final busy = _revokingSessionId == session.id;
                      return Container(
                        margin: const EdgeInsets.only(top: 8),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: p.canvas.withValues(alpha: 0.45),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: session.isCurrent
                                ? p.accent.withValues(alpha: 0.45)
                                : p.borderSubtle,
                          ),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Flexible(
                                        child: Text(
                                          session.deviceLabel,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 13,
                                            fontWeight: FontWeight.w600,
                                            color: p.contentPrimary,
                                          ),
                                        ),
                                      ),
                                      if (session.isCurrent) ...[
                                        const SizedBox(width: 6),
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: p.accent.withValues(
                                              alpha: 0.16,
                                            ),
                                            borderRadius:
                                                BorderRadius.circular(999),
                                          ),
                                          child: Text(
                                            'Current',
                                            style: TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.w700,
                                              color: p.accent,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    '${session.ipAddress ?? 'Unknown IP'} · Active ${_formatDate(session.lastActiveAt)}',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 11.5,
                                      color: p.contentMuted,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            if (!session.isCurrent)
                              IconButton(
                                tooltip: 'Revoke session',
                                onPressed: busy
                                    ? null
                                    : () => _revokeSession(session),
                                icon: busy
                                    ? const SizedBox(
                                        width: 16,
                                        height: 16,
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                        ),
                                      )
                                    : Icon(
                                        Icons.delete_outline,
                                        size: 18,
                                        color: p.danger,
                                      ),
                              ),
                          ],
                        ),
                      );
                    }),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle({
    required this.icon,
    required this.title,
    required this.subtitle,
  });

  final IconData icon;
  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Row(
      children: [
        Icon(icon, size: 18, color: p.accent),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: p.contentPrimary,
                ),
              ),
              Text(
                subtitle,
                style: TextStyle(
                  fontSize: 11.5,
                  color: p.contentMuted,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
