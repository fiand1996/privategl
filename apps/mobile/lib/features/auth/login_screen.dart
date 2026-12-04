import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/app_tokens.dart';
import 'auth_provider.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _usernameCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _totpCtrl = TextEditingController();
  final _apiKeyCtrl = TextEditingController();

  bool _useApiKey = false;
  bool _busy = false;
  String? _challengeToken;
  String? _error;

  @override
  void dispose() {
    _usernameCtrl.dispose();
    _passwordCtrl.dispose();
    _totpCtrl.dispose();
    _apiKeyCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitPassword() async {
    setState(() {
      _busy = true;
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
        if (outcome.requiresTwoFactor && mounted) {
          setState(() => _challengeToken = outcome.challengeToken);
        }
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submitApiKey() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(authProvider.notifier).loginWithApiKey(_apiKeyCtrl.text);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final auth = ref.watch(authProvider);

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Sign in to PrivateGL',
                    style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                          color: p.contentPrimary,
                        ),
                  ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          auth.serverUrl ?? '',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(color: p.contentMuted, fontSize: 13),
                        ),
                      ),
                      TextButton(
                        onPressed: _busy
                            ? null
                            : () =>
                                ref.read(authProvider.notifier).resetServer(),
                        child: const Text('Change'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  SegmentedButton<bool>(
                    segments: const [
                      ButtonSegment(
                        value: false,
                        label: Text('Password'),
                        icon: Icon(Icons.lock_outline, size: 18),
                      ),
                      ButtonSegment(
                        value: true,
                        label: Text('API Key'),
                        icon: Icon(Icons.vpn_key_outlined, size: 18),
                      ),
                    ],
                    selected: {_useApiKey},
                    onSelectionChanged: (sel) {
                      setState(() {
                        _useApiKey = sel.first;
                        _challengeToken = null;
                        _error = null;
                      });
                    },
                  ),
                  const SizedBox(height: 20),
                  if (_useApiKey) ...[
                    TextField(
                      controller: _apiKeyCtrl,
                      autocorrect: false,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'API Key',
                        hintText: 'pgl_...',
                        prefixIcon: Icon(Icons.key_outlined),
                      ),
                    ),
                  ] else if (_challengeToken != null) ...[
                    Text(
                      'Enter your 6-digit authenticator or recovery code.',
                      style: TextStyle(color: p.contentSecondary, fontSize: 13),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _totpCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: '2FA Verification Code',
                        prefixIcon: Icon(Icons.shield_outlined),
                      ),
                    ),
                  ] else ...[
                    TextField(
                      controller: _usernameCtrl,
                      autocorrect: false,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Username or Email',
                        prefixIcon: Icon(Icons.person_outline),
                      ),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _passwordCtrl,
                      obscureText: true,
                      textInputAction: TextInputAction.done,
                      onSubmitted: (_) => _submitPassword(),
                      decoration: const InputDecoration(
                        labelText: 'Password',
                        prefixIcon: Icon(Icons.lock_outline),
                      ),
                    ),
                  ],
                  if (_error != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: p.danger.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: p.danger.withValues(alpha: 0.35),
                        ),
                      ),
                      child: Text(
                        _error!,
                        style: TextStyle(color: p.danger, fontSize: 13),
                      ),
                    ),
                  ],
                  const SizedBox(height: 20),
                  FilledButton(
                    onPressed: _busy
                        ? null
                        : (_useApiKey ? _submitApiKey : _submitPassword),
                    style: FilledButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 15),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                    child: _busy
                        ? const SizedBox(
                            height: 20,
                            width: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : Text(
                            _challengeToken != null ? 'Verify 2FA' : 'Sign In',
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
