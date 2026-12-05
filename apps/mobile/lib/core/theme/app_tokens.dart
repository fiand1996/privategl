import 'package:material_ui/material_ui.dart';
import '../models/auth_models.dart';

/// Semantic color tokens matching apps/web/src/common/styles/tokens.css
class AppPalette {
  const AppPalette({
    required this.canvas,
    required this.surface,
    required this.surfaceHover,
    required this.elevated,
    required this.muted,
    required this.contentPrimary,
    required this.contentSecondary,
    required this.contentMuted,
    required this.contentSubtle,
    required this.borderSubtle,
    required this.borderDefault,
    required this.accent,
    required this.accentForeground,
    required this.success,
    required this.warning,
    required this.danger,
    required this.info,
  });

  final Color canvas;
  final Color surface;
  final Color surfaceHover;
  final Color elevated;
  final Color muted;
  final Color contentPrimary;
  final Color contentSecondary;
  final Color contentMuted;
  final Color contentSubtle;
  final Color borderSubtle;
  final Color borderDefault;
  final Color accent;
  final Color accentForeground;
  final Color success;
  final Color warning;
  final Color danger;
  final Color info;

  static const dark = AppPalette(
    canvas: Color(0xFF000000),
    surface: Color(0xFF121214),
    surfaceHover: Color(0xFF1C1C20),
    elevated: Color(0xFF1E1E22),
    muted: Color(0xFF242429),
    contentPrimary: Color(0xFFF5F5F7),
    contentSecondary: Color(0xFFDFDFE7),
    contentMuted: Color(0xFF8E8E98),
    contentSubtle: Color(0xFF52525B),
    borderSubtle: Color(0x0DFFFFFF),
    borderDefault: Color(0x17FFFFFF),
    accent: Color(0xFFADCBFA),
    accentForeground: Color(0xFF0D1B36),
    success: Color(0xFF34D399),
    warning: Color(0xFFFBBF24),
    danger: Color(0xFFF87171),
    info: Color(0xFF60A5FA),
  );

  static const light = AppPalette(
    canvas: Color(0xFFFFFFFF),
    surface: Color(0xFFF6F8FC),
    surfaceHover: Color(0xFFEDF1F8),
    elevated: Color(0xFFFFFFFF),
    muted: Color(0xFFE9EEF7),
    contentPrimary: Color(0xFF111827),
    contentSecondary: Color(0xFF374151),
    contentMuted: Color(0xFF6B7280),
    contentSubtle: Color(0xFF9CA3AF),
    borderSubtle: Color(0x0F0F172A),
    borderDefault: Color(0x1A0F172A),
    accent: Color(0xFF4250AF),
    accentForeground: Color(0xFFFFFFFF),
    success: Color(0xFF059669),
    warning: Color(0xFFD97706),
    danger: Color(0xFFDC2626),
    info: Color(0xFF2563EB),
  );

  static const Map<AccentPresetOption, ({Color dark, Color light})>
      accentPresetPairs = {
    AccentPresetOption.blue: (
      dark: Color(0xFFADCBFA),
      light: Color(0xFF4250AF),
    ),
    AccentPresetOption.cyan: (
      dark: Color(0xFF7DD3FC),
      light: Color(0xFF0284C7),
    ),
    AccentPresetOption.emerald: (
      dark: Color(0xFF86EFAC),
      light: Color(0xFF059669),
    ),
    AccentPresetOption.indigo: (
      dark: Color(0xFFA5B4FC),
      light: Color(0xFF4F46E5),
    ),
    AccentPresetOption.violet: (
      dark: Color(0xFFC4B5FD),
      light: Color(0xFF7C3AED),
    ),
    AccentPresetOption.amber: (
      dark: Color(0xFFFCD34D),
      light: Color(0xFFD97706),
    ),
    AccentPresetOption.rose: (
      dark: Color(0xFFFDA4AF),
      light: Color(0xFFE11D48),
    ),
    AccentPresetOption.sage: (
      dark: Color(0xFFA7D7B8),
      light: Color(0xFF3F7A58),
    ),
    AccentPresetOption.monochrome: (
      dark: Color(0xFFE4E4E7),
      light: Color(0xFF27272A),
    ),
  };

  static Color presetAccentColor(
    AccentPresetOption preset,
    Brightness brightness,
  ) {
    final pair =
        accentPresetPairs[preset] ?? accentPresetPairs[AccentPresetOption.blue]!;
    return brightness == Brightness.dark ? pair.dark : pair.light;
  }

  static Color foregroundForAccent(Color accentColor) {
    return accentColor.computeLuminance() > 0.5
        ? const Color(0xFF0D1B36)
        : const Color(0xFFFFFFFF);
  }

  static Color? parseHexColor(String hex) {
    final normalized = hex.trim().replaceFirst('#', '');
    if (!RegExp(r'^[\da-fA-F]{6}$').hasMatch(normalized)) return null;
    final value = int.tryParse(normalized, radix: 16);
    if (value == null) return null;
    return Color(0xFF000000 | value);
  }

  static AppPalette fromAppearance(
    Brightness brightness,
    AppearanceSettingsModel appearance,
  ) {
    final base = brightness == Brightness.dark ? dark : light;
    final resolvedAccent = appearance.accent == AccentPresetOption.custom
        ? (parseHexColor(appearance.customAccent) ?? base.accent)
        : presetAccentColor(appearance.accent, brightness);
    return base.copyWith(
      accent: resolvedAccent,
      accentForeground: foregroundForAccent(resolvedAccent),
    );
  }

  AppPalette copyWith({
    Color? accent,
    Color? accentForeground,
  }) {
    return AppPalette(
      canvas: canvas,
      surface: surface,
      surfaceHover: surfaceHover,
      elevated: elevated,
      muted: muted,
      contentPrimary: contentPrimary,
      contentSecondary: contentSecondary,
      contentMuted: contentMuted,
      contentSubtle: contentSubtle,
      borderSubtle: borderSubtle,
      borderDefault: borderDefault,
      accent: accent ?? this.accent,
      accentForeground: accentForeground ?? this.accentForeground,
      success: success,
      warning: warning,
      danger: danger,
      info: info,
    );
  }
}

class AppColors extends ThemeExtension<AppColors> {
  const AppColors(this.palette);
  final AppPalette palette;

  @override
  AppColors copyWith({AppPalette? palette}) =>
      AppColors(palette ?? this.palette);

  @override
  AppColors lerp(ThemeExtension<AppColors>? other, double t) => this;
}

extension AppColorsX on BuildContext {
  AppPalette get palette =>
      Theme.of(this).extension<AppColors>()?.palette ?? AppPalette.dark;
}
