import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../common/widgets/auth_shell.dart';
import '../../core/models/auth_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import 'auth_provider.dart';
import 'oidc_webview_screen.dart';

enum _LoginMode { password, apiKey }

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  _LoginMode _mode = _LoginMode.password;
  final _usernameCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _apiKeyCtrl = TextEditingController();
  final _totpCtrl = TextEditingController();

  bool _loading = false;
  bool _oidcLoading = false;
  bool _showPassword = false;
  bool _showApiKey = false;
  String? _error;
  String? _challengeToken;
  OidcPublicConfig _oidcConfig = const OidcPublicConfig();

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadOidcConfig);
  }

  Future<void> _loadOidcConfig() async {
    try {
      final cfg = await ref.read(apiClientProvider).getOidcPublicConfig();
      if (mounted) {
        setState(() => _oidcConfig = cfg);
      }
    } catch (_) {
      // Keep SSO hidden cleanly if disabled or unreachable
    }
  }

  Future<void> _startOidcLogin() async {
    if (_loading || _oidcLoading) return;
    final api = ref.read(apiClientProvider);
    final url = api.buildOidcMobileLoginUrl();
    if (url.isEmpty || !url.startsWith('http')) {
      setState(() => _error = 'Server URL is not configured.');
      return;
    }

    setState(() {
      _oidcLoading = true;
      _error = null;
    });

    try {
      final res = await Navigator.of(context).push<OidcWebViewResult>(
        MaterialPageRoute<OidcWebViewResult>(
          builder: (_) => OidcWebViewScreen(
            initialUrl: url,
            displayName: _oidcConfig.displayName,
            backgroundColor: context.palette.canvas,
          ),
        ),
      );
      if (!mounted || res == null) return;

      if (res.error != null) {
        setState(() => _error = res.error);
        return;
      }
      if (res.outcome != null) {
        await ref.read(authProvider.notifier).completeOidcLogin(res.outcome!);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _oidcLoading = false);
    }
  }

  @override
  void dispose() {
    _usernameCtrl.dispose();
    _passwordCtrl.dispose();
    _apiKeyCtrl.dispose();
    _totpCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitPassword() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      if (_challengeToken != null) {
        await ref.read(authProvider.notifier).verifyTwoFactor(
              challengeToken: _challengeToken!,
              code: _totpCtrl.text.trim(),
            );
      } else {
        final outcome = await ref.read(authProvider.notifier).loginWithPassword(
              username: _usernameCtrl.text.trim(),
              password: _passwordCtrl.text,
            );
        if (outcome.requiresTwoFactor && outcome.challengeToken != null) {
          setState(() => _challengeToken = outcome.challengeToken);
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _submitApiKey() async {
    if (_apiKeyCtrl.text.trim().isEmpty) {
      setState(() => _error = 'API Key is required.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      await ref.read(authProvider.notifier).loginWithApiKey(_apiKeyCtrl.text);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _switchMode(_LoginMode next) {
    if (_mode == next) return;
    setState(() {
      _mode = next;
      _error = null;
      _challengeToken = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = ref.watch(authProvider);
    final isTwoFactor = _challengeToken != null;

    return AuthShell(
      subtitle: isTwoFactor
          ? 'Two-Factor Verification'
          : 'Self-hosted Photo & Video Gallery',
      footerText: 'Accounts are provisioned by your PrivateGL administrator',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _ServerUrlBadge(
            serverUrl: auth.serverUrl ?? '',
            disabled: _loading,
            onChange: () => ref.read(authProvider.notifier).resetServer(),
          ),
          const SizedBox(height: 18),
          if (!isTwoFactor) ...[
            _AuthModeSwitcher(
              mode: _mode,
              onChanged: _switchMode,
            ),
            const SizedBox(height: 18),
          ],
          if (isTwoFactor) ...[
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: p.borderSubtle),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      color: p.accent.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Icon(
                      Icons.verified_user_outlined,
                      size: 18,
                      color: p.accent,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      'Enter the 6-digit code from your authenticator app or an 8-character recovery code.',
                      style: TextStyle(
                        fontSize: 13,
                        height: 1.4,
                        color: p.contentSecondary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            const AuthFieldLabel('Authentication Code'),
            TextField(
              controller: _totpCtrl,
              autofocus: true,
              keyboardType: TextInputType.text,
              textAlign: TextAlign.center,
              autocorrect: false,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) {
                if (!_loading) _submitPassword();
              },
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w600,
                letterSpacing: 3,
                color: p.contentPrimary,
              ),
              decoration: authInputDecoration(
                context,
                hintText: '123456 or ABCD-EFGH',
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 16),
              AuthErrorBanner(message: _error!),
            ],
            const SizedBox(height: 20),
            AuthPrimaryButton(
              label: 'Verify & Sign In',
              loading: _loading,
              onPressed: _submitPassword,
            ),
            const SizedBox(height: 8),
            TextButton.icon(
              onPressed: _loading
                  ? null
                  : () => setState(() {
                        _challengeToken = null;
                        _totpCtrl.clear();
                        _error = null;
                      }),
              icon: const Icon(Icons.arrow_back, size: 16),
              label: const Text('Back to sign in'),
              style: TextButton.styleFrom(
                foregroundColor: p.contentSecondary,
                padding: const EdgeInsets.symmetric(vertical: 12),
              ),
            ),
          ] else if (_mode == _LoginMode.password) ...[
            const AuthFieldLabel('Username or Email'),
            TextField(
              controller: _usernameCtrl,
              autocorrect: false,
              textInputAction: TextInputAction.next,
              style: TextStyle(fontSize: 14, color: p.contentPrimary),
              decoration: authInputDecoration(
                context,
                hintText: 'admin',
                prefixIcon: Icons.person_outline,
              ),
            ),
            const SizedBox(height: 14),
            const AuthFieldLabel('Password'),
            TextField(
              controller: _passwordCtrl,
              obscureText: !_showPassword,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) {
                if (!_loading) _submitPassword();
              },
              style: TextStyle(fontSize: 14, color: p.contentPrimary),
              decoration: authInputDecoration(
                context,
                hintText: 'Enter password',
                prefixIcon: Icons.lock_outline,
                suffixIcon: IconButton(
                  tooltip: _showPassword ? 'Hide password' : 'Show password',
                  onPressed: () =>
                      setState(() => _showPassword = !_showPassword),
                  icon: Icon(
                    _showPassword
                        ? Icons.visibility_off_outlined
                        : Icons.visibility_outlined,
                    size: 18,
                    color: p.contentMuted,
                  ),
                ),
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 16),
              AuthErrorBanner(message: _error!),
            ],
            const SizedBox(height: 20),
            AuthPrimaryButton(
              label: 'Sign In to Gallery',
              loading: _loading,
              onPressed: _oidcLoading ? null : _submitPassword,
            ),
            if (_oidcConfig.enabled) ...[
              const SizedBox(height: 18),
              Row(
                children: [
                  Expanded(child: Divider(color: p.borderSubtle, height: 1)),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: Text(
                      'OR',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        letterSpacing: 0.8,
                        color: p.contentMuted,
                      ),
                    ),
                  ),
                  Expanded(child: Divider(color: p.borderSubtle, height: 1)),
                ],
              ),
              const SizedBox(height: 16),
              SizedBox(
                height: 48,
                child: OutlinedButton(
                  onPressed: (_loading || _oidcLoading) ? null : _startOidcLogin,
                  style: OutlinedButton.styleFrom(
                    side: BorderSide(color: p.borderDefault),
                    backgroundColor: p.surface,
                    foregroundColor: p.contentPrimary,
                    shape: const StadiumBorder(),
                    textStyle: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (_oidcLoading)
                        SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: p.accent,
                          ),
                        )
                      else
                        Icon(Icons.login_rounded, size: 18, color: p.accent),
                      const SizedBox(width: 8),
                      Flexible(
                        child: Text(
                          'Continue with ${_oidcConfig.displayName}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ] else ...[
            const AuthFieldLabel('API Key'),
            TextField(
              controller: _apiKeyCtrl,
              autocorrect: false,
              obscureText: !_showApiKey,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) {
                if (!_loading) _submitApiKey();
              },
              style: TextStyle(fontSize: 14, color: p.contentPrimary),
              decoration: authInputDecoration(
                context,
                hintText: 'pgl_...',
                prefixIcon: Icons.vpn_key_outlined,
                suffixIcon: IconButton(
                  tooltip: _showApiKey ? 'Hide API key' : 'Show API key',
                  onPressed: () => setState(() => _showApiKey = !_showApiKey),
                  icon: Icon(
                    _showApiKey
                        ? Icons.visibility_off_outlined
                        : Icons.visibility_outlined,
                    size: 18,
                    color: p.contentMuted,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 8),
            Text(
              'Use a Personal Access Key created in PrivateGL Settings.',
              style: TextStyle(
                fontSize: 12,
                height: 1.35,
                color: p.contentMuted,
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 16),
              AuthErrorBanner(message: _error!),
            ],
            const SizedBox(height: 20),
            AuthPrimaryButton(
              label: 'Sign In with API Key',
              loading: _loading,
              onPressed: _submitApiKey,
            ),
          ],
        ],
      ),
    );
  }
}

class _ServerUrlBadge extends StatelessWidget {
  const _ServerUrlBadge({
    required this.serverUrl,
    required this.disabled,
    required this.onChange,
  });

  final String serverUrl;
  final bool disabled;
  final VoidCallback onChange;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Container(
      padding: const EdgeInsets.only(left: 12, right: 6, top: 4, bottom: 4),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: p.borderSubtle),
      ),
      child: Row(
        children: [
          Icon(Icons.dns_outlined, size: 16, color: p.accent),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              serverUrl,
              overflow: TextOverflow.ellipsis,
              maxLines: 1,
              style: TextStyle(
                fontSize: 12.5,
                color: p.contentSecondary,
              ),
            ),
          ),
          TextButton(
            onPressed: disabled ? null : onChange,
            style: TextButton.styleFrom(
              foregroundColor: p.accent,
              minimumSize: const Size(0, 32),
              padding: const EdgeInsets.symmetric(horizontal: 10),
              textStyle: const TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
              ),
            ),
            child: const Text('Change'),
          ),
        ],
      ),
    );
  }
}

class _AuthModeSwitcher extends StatelessWidget {
  const _AuthModeSwitcher({
    required this.mode,
    required this.onChanged,
  });

  final _LoginMode mode;
  final ValueChanged<_LoginMode> onChanged;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: p.canvas,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: p.borderSubtle),
      ),
      child: Row(
        children: [
          Expanded(
            child: _ModeTab(
              label: 'Password',
              icon: Icons.lock_outline,
              selected: mode == _LoginMode.password,
              onTap: () => onChanged(_LoginMode.password),
            ),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: _ModeTab(
              label: 'API Key',
              icon: Icons.vpn_key_outlined,
              selected: mode == _LoginMode.apiKey,
              onTap: () => onChanged(_LoginMode.apiKey),
            ),
          ),
        ],
      ),
    );
  }
}

class _ModeTab extends StatelessWidget {
  const _ModeTab({
    required this.label,
    required this.icon,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final IconData icon;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Material(
      color: selected ? p.elevated : Colors.transparent,
      borderRadius: BorderRadius.circular(9),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(9),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(9),
            border: Border.all(
              color: selected ? p.borderDefault : Colors.transparent,
            ),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                icon,
                size: 15,
                color: selected ? p.accent : p.contentMuted,
              ),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  label,
                  overflow: TextOverflow.ellipsis,
                  maxLines: 1,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                    color: selected ? p.contentPrimary : p.contentMuted,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
