import 'package:material_ui/material_ui.dart';
import '../models/auth_models.dart';
import 'app_tokens.dart';

ThemeData buildAppTheme(
  Brightness brightness, {
  AppearanceSettingsModel? appearance,
}) {
  final p = appearance != null
      ? AppPalette.fromAppearance(brightness, appearance)
      : (brightness == Brightness.dark ? AppPalette.dark : AppPalette.light);
  final base = ThemeData(
    useMaterial3: true,
    brightness: brightness,
    scaffoldBackgroundColor: p.canvas,
    colorScheme: ColorScheme(
      brightness: brightness,
      primary: p.accent,
      onPrimary: p.accentForeground,
      secondary: p.muted,
      onSecondary: p.contentPrimary,
      error: p.danger,
      onError: p.contentPrimary,
      surface: p.surface,
      onSurface: p.contentPrimary,
    ),
    extensions: [AppColors(p)],
  );

  return base.copyWith(
    appBarTheme: AppBarTheme(
      backgroundColor: p.canvas,
      foregroundColor: p.contentPrimary,
      elevation: 0,
      scrolledUnderElevation: 0,
      surfaceTintColor: Colors.transparent,
    ),
    cardTheme: CardThemeData(
      color: p.surface,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: p.borderSubtle),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: p.surface,
      indicatorColor: p.accent.withValues(alpha: 0.18),
      iconTheme: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return IconThemeData(
          color: selected ? p.accent : p.contentMuted,
        );
      }),
      labelTextStyle: WidgetStateProperty.resolveWith((states) {
        final selected = states.contains(WidgetState.selected);
        return TextStyle(
          fontSize: 11,
          fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
          color: selected ? p.accent : p.contentMuted,
        );
      }),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: p.surface,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: p.borderDefault),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: p.borderDefault),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: p.accent, width: 1.5),
      ),
      hintStyle: TextStyle(color: p.contentMuted),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: p.surface,
      selectedColor: p.accent.withValues(alpha: 0.16),
      secondarySelectedColor: p.accent.withValues(alpha: 0.16),
      disabledColor: p.surface,
      side: BorderSide(color: p.borderDefault),
      shape: const StadiumBorder(),
      labelStyle: TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        color: p.contentSecondary,
      ),
      secondaryLabelStyle: TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w600,
        color: p.accent,
      ),
      iconTheme: IconThemeData(size: 16, color: p.contentMuted),
      checkmarkColor: p.accent,
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: ButtonStyle(
        backgroundColor: WidgetStateProperty.resolveWith((states) {
          if (states.contains(WidgetState.selected)) {
            return p.accent.withValues(alpha: 0.16);
          }
          return p.surface;
        }),
        foregroundColor: WidgetStateProperty.resolveWith((states) {
          if (states.contains(WidgetState.selected)) {
            return p.accent;
          }
          return p.contentSecondary;
        }),
        side: WidgetStateProperty.resolveWith((states) {
          if (states.contains(WidgetState.selected)) {
            return BorderSide(color: p.accent.withValues(alpha: 0.55));
          }
          return BorderSide(color: p.borderDefault);
        }),
      ),
    ),
    dividerColor: p.borderSubtle,
    dividerTheme: DividerThemeData(
      color: p.borderSubtle,
      thickness: 1,
      space: 1,
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: p.surface,
      surfaceTintColor: Colors.transparent,
      dragHandleColor: p.borderDefault,
    ),
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: {
        TargetPlatform.android: _UniformSlidePageTransitionsBuilder(),
        TargetPlatform.iOS: _UniformSlidePageTransitionsBuilder(),
        TargetPlatform.macOS: _UniformSlidePageTransitionsBuilder(),
        TargetPlatform.linux: _UniformSlidePageTransitionsBuilder(),
        TargetPlatform.windows: _UniformSlidePageTransitionsBuilder(),
      },
    ),
  );
}

class _UniformSlidePageTransitionsBuilder extends PageTransitionsBuilder {
  const _UniformSlidePageTransitionsBuilder();

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    final primary = animation.drive(
      Tween<Offset>(
        begin: const Offset(1.0, 0.0),
        end: Offset.zero,
      ).chain(CurveTween(curve: Curves.easeOutCubic)),
    );
    final secondary = secondaryAnimation.drive(
      Tween<Offset>(
        begin: Offset.zero,
        end: const Offset(-0.25, 0.0),
      ).chain(CurveTween(curve: Curves.easeOutCubic)),
    );
    return SlideTransition(
      position: secondary,
      child: SlideTransition(
        position: primary,
        child: child,
      ),
    );
  }
}
