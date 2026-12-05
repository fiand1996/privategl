import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../common/widgets/auth_shell.dart';
import '../../core/theme/app_tokens.dart';
import '../auth/auth_provider.dart';

class ServerSetupScreen extends ConsumerStatefulWidget {
  const ServerSetupScreen({super.key});

  @override
  ConsumerState<ServerSetupScreen> createState() => _ServerSetupScreenState();
}

class _ServerSetupScreenState extends ConsumerState<ServerSetupScreen> {
  final _urlCtrl = TextEditingController();
  bool _checking = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final current = ref.read(authProvider).serverUrl;
    if (current != null && current.isNotEmpty) {
      _urlCtrl.text = current;
    }
  }

  @override
  void dispose() {
    _urlCtrl.dispose();
    super.dispose();
  }

  Future<void> _connect() async {
    final raw = _urlCtrl.text.trim();
    if (raw.isEmpty) {
      setState(() => _error = 'Please enter your PrivateGL server URL.');
      return;
    }
    if (!raw.startsWith('http://') && !raw.startsWith('https://')) {
      setState(() {
        _error = 'URL must start with http:// or https://';
      });
      return;
    }

    setState(() {
      _checking = true;
      _error = null;
    });

    try {
      await ref.read(authProvider.notifier).connectServer(raw);
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = 'Could not reach PrivateGL server at "$raw". ($e)';
        });
      }
    } finally {
      if (mounted) {
        setState(() => _checking = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return AuthShell(
      heading: 'Connect to PrivateGL',
      subtitle: 'Enter your PrivateGL server URL to browse and sync your gallery.',
      footerText: 'Supports LAN, Tailscale, Cloudflare Tunnel, or HTTPS',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const AuthFieldLabel('Server URL'),
          TextField(
            controller: _urlCtrl,
            keyboardType: TextInputType.url,
            autocorrect: false,
            textInputAction: TextInputAction.done,
            onSubmitted: (_) {
              if (!_checking) _connect();
            },
            style: TextStyle(fontSize: 14, color: p.contentPrimary),
            decoration: authInputDecoration(
              context,
              hintText: 'https://photos.example.com',
              prefixIcon: Icons.dns_outlined,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            'Example: http://192.168.1.50:4000 or https://gallery.example.com',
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
            label: 'Verify & Continue',
            loading: _checking,
            onPressed: _connect,
            icon: Icons.arrow_forward_rounded,
          ),
        ],
      ),
    );
  }
}
