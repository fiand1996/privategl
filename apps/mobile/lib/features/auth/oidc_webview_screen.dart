import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../core/models/auth_models.dart';
import '../../core/theme/app_tokens.dart';

class OidcWebViewResult {
  const OidcWebViewResult({this.outcome, this.error});

  final LoginOutcome? outcome;
  final String? error;
}

class OidcWebViewScreen extends StatefulWidget {
  const OidcWebViewScreen({
    super.key,
    required this.initialUrl,
    required this.displayName,
    this.backgroundColor,
  });

  final String initialUrl;
  final String displayName;
  final Color? backgroundColor;

  @override
  State<OidcWebViewScreen> createState() => _OidcWebViewScreenState();
}

class _OidcWebViewScreenState extends State<OidcWebViewScreen> {
  late final WebViewController _controller;
  bool _loading = true;
  double _progress = 0;
  String? _loadError;
  bool _completed = false;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(widget.backgroundColor ?? Colors.black)
      ..addJavaScriptChannel(
        'PrivateGlOidcBridge',
        onMessageReceived: _handleBridgeMessage,
      )
      ..setNavigationDelegate(
        NavigationDelegate(
          onProgress: (pct) {
            if (mounted) setState(() => _progress = pct / 100.0);
          },
          onPageStarted: (_) {
            if (mounted) {
              setState(() {
                _loading = true;
                _loadError = null;
              });
            }
          },
          onPageFinished: (_) {
            if (mounted) setState(() => _loading = false);
          },
          onWebResourceError: (err) {
            if (err.isForMainFrame == true && mounted && !_completed) {
              setState(() {
                _loading = false;
                _loadError = err.description;
              });
            }
          },
          onNavigationRequest: (req) {
            final uri = Uri.tryParse(req.url);
            if (uri != null &&
                uri.path.endsWith('/login') &&
                uri.queryParameters.containsKey('oidc_error')) {
              _finishWith(
                OidcWebViewResult(
                  error: uri.queryParameters['oidc_error'] ??
                      'OIDC authentication failed',
                ),
              );
              return NavigationDecision.prevent;
            }
            return NavigationDecision.navigate;
          },
        ),
      )
      ..loadRequest(Uri.parse(widget.initialUrl));
  }

  void _finishWith(OidcWebViewResult result) {
    if (_completed || !mounted) return;
    _completed = true;
    Navigator.of(context).pop(result);
  }

  void _handleBridgeMessage(JavaScriptMessage message) {
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map<String, dynamic>) {
        _finishWith(
          const OidcWebViewResult(error: 'Invalid SSO callback response.'),
        );
        return;
      }

      if (decoded['success'] == true) {
        _finishWith(OidcWebViewResult(outcome: LoginOutcome.fromJson(decoded)));
      } else {
        _finishWith(
          OidcWebViewResult(
            error: decoded['error'] as String? ?? 'OIDC authentication failed.',
          ),
        );
      }
    } catch (_) {
      _finishWith(
        const OidcWebViewResult(error: 'Failed to parse SSO callback payload.'),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          tooltip: 'Cancel',
          icon: const Icon(Icons.close),
          onPressed: () => Navigator.of(context).pop(),
        ),
        title: Text(
          'Continue with ${widget.displayName}',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        actions: [
          IconButton(
            tooltip: 'Reload',
            icon: const Icon(Icons.refresh),
            onPressed: () {
              setState(() {
                _loadError = null;
                _loading = true;
              });
              _controller.reload();
            },
          ),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(2),
          child: _loading
              ? LinearProgressIndicator(
                  value: _progress > 0 && _progress < 1 ? _progress : null,
                  minHeight: 2,
                )
              : const SizedBox(height: 2),
        ),
      ),
      body: _loadError != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.error_outline, size: 36, color: p.danger),
                    const SizedBox(height: 12),
                    Text(
                      'Could not load SSO sign-in page',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: p.contentPrimary,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      _loadError!,
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 13, color: p.contentMuted),
                    ),
                    const SizedBox(height: 16),
                    FilledButton.icon(
                      onPressed: () {
                        setState(() {
                          _loadError = null;
                          _loading = true;
                        });
                        _controller.loadRequest(Uri.parse(widget.initialUrl));
                      },
                      icon: const Icon(Icons.refresh, size: 18),
                      label: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            )
          : WebViewWidget(controller: _controller),
    );
  }
}
