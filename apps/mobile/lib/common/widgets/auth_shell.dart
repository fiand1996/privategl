import 'package:material_ui/material_ui.dart';

import '../../core/theme/app_tokens.dart';

/// 4-petal PrivateGL pinwheel logo matching Web FE `AppLogo`.
class PrivateGlPinwheelLogo extends StatelessWidget {
  const PrivateGlPinwheelLogo({super.key, this.size = 38});

  final double size;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return SizedBox.square(
      dimension: size,
      child: CustomPaint(
        painter: _PinwheelPainter(
          topColor: p.danger,
          rightColor: p.warning,
          bottomColor: p.success,
          leftColor: p.info,
        ),
      ),
    );
  }
}

class _PinwheelPainter extends CustomPainter {
  const _PinwheelPainter({
    required this.topColor,
    required this.rightColor,
    required this.bottomColor,
    required this.leftColor,
  });

  final Color topColor;
  final Color rightColor;
  final Color bottomColor;
  final Color leftColor;

  @override
  void paint(Canvas canvas, Size size) {
    final sx = size.width / 100.0;
    final sy = size.height / 100.0;

    // Exact cubic Bezier petal geometry from apps/web/src/common/components/app/Logo.tsx
    final topPetal = Path()
      ..moveTo(50 * sx, 8 * sy)
      ..cubicTo(38.95 * sx, 8 * sy, 30 * sx, 16.95 * sy, 30 * sx, 28 * sy)
      ..lineTo(30 * sx, 50 * sy)
      ..lineTo(50 * sx, 50 * sy)
      ..cubicTo(61.05 * sx, 50 * sy, 70 * sx, 41.05 * sy, 70 * sx, 30 * sy)
      ..cubicTo(70 * sx, 18.95 * sy, 61.05 * sx, 8 * sy, 50 * sx, 8 * sy)
      ..close();

    final rightPetal = Path()
      ..moveTo(92 * sx, 50 * sy)
      ..cubicTo(92 * sx, 38.95 * sy, 83.05 * sx, 30 * sy, 72 * sx, 30 * sy)
      ..lineTo(50 * sx, 30 * sy)
      ..lineTo(50 * sx, 50 * sy)
      ..cubicTo(50 * sx, 61.05 * sy, 58.95 * sx, 70 * sy, 70 * sx, 70 * sy)
      ..cubicTo(81.05 * sx, 70 * sy, 92 * sx, 61.05 * sy, 92 * sx, 50 * sy)
      ..close();

    final bottomPetal = Path()
      ..moveTo(50 * sx, 92 * sy)
      ..cubicTo(61.05 * sx, 92 * sy, 70 * sx, 83.05 * sy, 70 * sx, 72 * sy)
      ..lineTo(70 * sx, 50 * sy)
      ..lineTo(50 * sx, 50 * sy)
      ..cubicTo(38.95 * sx, 50 * sy, 30 * sx, 58.95 * sy, 30 * sx, 70 * sy)
      ..cubicTo(30 * sx, 81.05 * sy, 38.95 * sx, 92 * sy, 50 * sx, 92 * sy)
      ..close();

    final leftPetal = Path()
      ..moveTo(8 * sx, 50 * sy)
      ..cubicTo(8 * sx, 61.05 * sy, 16.95 * sx, 70 * sy, 28 * sx, 70 * sy)
      ..lineTo(50 * sx, 70 * sy)
      ..lineTo(50 * sx, 50 * sy)
      ..cubicTo(50 * sx, 38.95 * sy, 41.05 * sx, 30 * sy, 30 * sx, 30 * sy)
      ..cubicTo(18.95 * sx, 30 * sy, 8 * sx, 38.95 * sy, 8 * sx, 50 * sy)
      ..close();

    canvas.drawPath(topPetal, Paint()..color = topColor);
    canvas.drawPath(rightPetal, Paint()..color = rightColor);
    canvas.drawPath(bottomPetal, Paint()..color = bottomColor);
    canvas.drawPath(leftPetal, Paint()..color = leftColor);
  }

  @override
  bool shouldRepaint(covariant _PinwheelPainter oldDelegate) {
    return oldDelegate.topColor != topColor ||
        oldDelegate.rightColor != rightColor ||
        oldDelegate.bottomColor != bottomColor ||
        oldDelegate.leftColor != leftColor;
  }
}

/// Elevated centered card shell with ambient corner glows matching Web `LoginView`.
class AuthShell extends StatelessWidget {
  const AuthShell({
    super.key,
    required this.subtitle,
    required this.child,
    this.heading,
    this.footerText,
  });

  final String? heading;
  final String subtitle;
  final Widget child;
  final String? footerText;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Scaffold(
      backgroundColor: p.canvas,
      body: Stack(
        fit: StackFit.expand,
        children: [
          IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: p.canvas,
                gradient: RadialGradient(
                  center: const Alignment(-0.64, -0.76),
                  radius: 0.95,
                  colors: [
                    p.accent.withValues(alpha: 0.16),
                    p.accent.withValues(alpha: 0.0),
                  ],
                ),
              ),
            ),
          ),
          IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  center: const Alignment(0.70, 0.76),
                  radius: 0.90,
                  colors: [
                    p.info.withValues(alpha: 0.14),
                    p.info.withValues(alpha: 0.0),
                  ],
                ),
              ),
            ),
          ),
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 24,
                ),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 448),
                  child: Container(
                    padding: const EdgeInsets.all(24),
                    decoration: BoxDecoration(
                      color: p.elevated,
                      borderRadius: BorderRadius.circular(24),
                      border: Border.all(color: p.borderDefault),
                      boxShadow: [
                        BoxShadow(
                          color: p.canvas.withValues(alpha: 0.55),
                          blurRadius: 32,
                          offset: const Offset(0, 16),
                        ),
                      ],
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Center(
                          child: Container(
                            width: 64,
                            height: 64,
                            decoration: BoxDecoration(
                              color: p.surface,
                              borderRadius: BorderRadius.circular(18),
                              border: Border.all(color: p.borderDefault),
                            ),
                            child: const Center(
                              child: PrivateGlPinwheelLogo(size: 38),
                            ),
                          ),
                        ),
                        const SizedBox(height: 16),
                        Text.rich(
                          TextSpan(
                            text: 'Private',
                            style: TextStyle(
                              fontSize: 26,
                              fontWeight: FontWeight.w800,
                              letterSpacing: -0.6,
                              color: p.contentPrimary,
                            ),
                            children: [
                              TextSpan(
                                text: 'GL',
                                style: TextStyle(color: p.accent),
                              ),
                            ],
                          ),
                          textAlign: TextAlign.center,
                        ),
                        if (heading != null) ...[
                          const SizedBox(height: 6),
                          Text(
                            heading!,
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                              color: p.contentPrimary,
                            ),
                          ),
                        ],
                        const SizedBox(height: 6),
                        Text(
                          subtitle,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 14,
                            height: 1.4,
                            color: p.contentSecondary,
                          ),
                        ),
                        const SizedBox(height: 24),
                        child,
                        if (footerText != null) ...[
                          const SizedBox(height: 24),
                          Container(
                            padding: const EdgeInsets.only(top: 16),
                            decoration: BoxDecoration(
                              border: Border(
                                top: BorderSide(color: p.borderSubtle),
                              ),
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(
                                  Icons.verified_user_outlined,
                                  size: 16,
                                  color: p.accent,
                                ),
                                const SizedBox(width: 8),
                                Flexible(
                                  child: Text(
                                    footerText!,
                                    textAlign: TextAlign.center,
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: p.contentMuted,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Field label matching Web FE `text-xs font-medium text-content-secondary`.
class AuthFieldLabel extends StatelessWidget {
  const AuthFieldLabel(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Text(
        text,
        style: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w600,
          color: p.contentSecondary,
        ),
      ),
    );
  }
}

/// Danger alert banner matching Web FE `LoginView` error alert.
class AuthErrorBanner extends StatelessWidget {
  const AuthErrorBanner({super.key, required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: p.danger.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: p.danger.withValues(alpha: 0.35)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: Icon(Icons.error_outline, size: 16, color: p.danger),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              message,
              style: TextStyle(
                fontSize: 13,
                height: 1.35,
                color: p.danger,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Pill-shaped primary button matching Web FE `Button size="lg"`.
class AuthPrimaryButton extends StatelessWidget {
  const AuthPrimaryButton({
    super.key,
    required this.label,
    required this.loading,
    required this.onPressed,
    this.icon,
  });

  final String label;
  final bool loading;
  final VoidCallback? onPressed;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return SizedBox(
      height: 48,
      child: FilledButton(
        onPressed: loading ? null : onPressed,
        style: FilledButton.styleFrom(
          backgroundColor: p.accent,
          foregroundColor: p.accentForeground,
          disabledBackgroundColor: p.accent.withValues(alpha: 0.5),
          disabledForegroundColor: p.accentForeground.withValues(alpha: 0.8),
          shape: const StadiumBorder(),
          textStyle: const TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w600,
          ),
        ),
        child: loading
            ? SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: p.accentForeground,
                ),
              )
            : Row(
                mainAxisAlignment: MainAxisAlignment.center,
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (icon != null) ...[
                    Icon(icon, size: 18),
                    const SizedBox(width: 8),
                  ],
                  Flexible(
                    child: Text(
                      label,
                      overflow: TextOverflow.ellipsis,
                      maxLines: 1,
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}

/// Shared canvas-filled input decoration inside the elevated auth card.
InputDecoration authInputDecoration(
  BuildContext context, {
  required String hintText,
  IconData? prefixIcon,
  Widget? suffixIcon,
}) {
  final p = context.palette;
  return InputDecoration(
    hintText: hintText,
    hintStyle: TextStyle(color: p.contentSubtle, fontSize: 14),
    filled: true,
    fillColor: p.canvas,
    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
    prefixIcon: prefixIcon == null
        ? null
        : Icon(prefixIcon, size: 18, color: p.contentMuted),
    suffixIcon: suffixIcon,
    border: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: BorderSide(color: p.borderDefault),
    ),
    enabledBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: BorderSide(color: p.borderDefault),
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: BorderSide(color: p.accent, width: 1.5),
    ),
  );
}
