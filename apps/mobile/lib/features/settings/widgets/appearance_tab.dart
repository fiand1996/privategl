import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/models/auth_models.dart';
import '../../../core/theme/app_tokens.dart';
import '../../../core/theme/appearance_provider.dart';

class AppearanceTab extends ConsumerStatefulWidget {
  const AppearanceTab({super.key});

  @override
  ConsumerState<AppearanceTab> createState() => _AppearanceTabState();
}

class _AppearanceTabState extends ConsumerState<AppearanceTab> {
  final _customHexCtrl = TextEditingController();
  bool _editingCustom = false;

  @override
  void initState() {
    super.initState();
    _customHexCtrl.text = ref.read(appearanceProvider).customAccent;
  }

  @override
  void dispose() {
    _customHexCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final brightness = Theme.of(context).brightness;
    final appearance = ref.watch(appearanceProvider);
    final notifier = ref.read(appearanceProvider.notifier);

    if (!_editingCustom && _customHexCtrl.text != appearance.customAccent) {
      _customHexCtrl.text = appearance.customAccent;
    }

    final presets = AccentPresetOption.values
        .where((e) => e != AccentPresetOption.custom)
        .toList();

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Customize theme, accent palette, and layout density. Synced across your devices.',
                style: TextStyle(
                  fontSize: 12.5,
                  height: 1.35,
                  color: p.contentMuted,
                ),
              ),
            ),
            const SizedBox(width: 8),
            OutlinedButton.icon(
              onPressed: () {
                setState(() => _editingCustom = false);
                notifier.resetAppearance();
              },
              icon: const Icon(Icons.restart_alt, size: 16),
              label: const Text('Reset'),
              style: OutlinedButton.styleFrom(
                visualDensity: VisualDensity.compact,
                textStyle: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        Text(
          'COLOR THEME',
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.8,
            color: p.contentSubtle,
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            _ThemeOptionCard(
              icon: Icons.dark_mode_outlined,
              label: 'Dark',
              selected: appearance.theme == AppThemePreference.dark,
              onTap: () => notifier.setTheme(AppThemePreference.dark),
            ),
            const SizedBox(width: 8),
            _ThemeOptionCard(
              icon: Icons.light_mode_outlined,
              label: 'Light',
              selected: appearance.theme == AppThemePreference.light,
              onTap: () => notifier.setTheme(AppThemePreference.light),
            ),
            const SizedBox(width: 8),
            _ThemeOptionCard(
              icon: Icons.phone_android_outlined,
              label: 'System',
              selected: appearance.theme == AppThemePreference.system,
              onTap: () => notifier.setTheme(AppThemePreference.system),
            ),
          ],
        ),
        const SizedBox(height: 18),
        Text(
          'ACCENT COLOR',
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.8,
            color: p.contentSubtle,
          ),
        ),
        const SizedBox(height: 8),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: [
                    ...presets.map((preset) {
                      final color =
                          AppPalette.presetAccentColor(preset, brightness);
                      final fg = AppPalette.foregroundForAccent(color);
                      final selected = appearance.accent == preset;
                      return Tooltip(
                        message: preset.label,
                        child: InkWell(
                          onTap: () {
                            setState(() => _editingCustom = false);
                            notifier.setAccent(preset);
                          },
                          customBorder: const CircleBorder(),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 150),
                            width: 42,
                            height: 42,
                            decoration: BoxDecoration(
                              color: color,
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: selected
                                    ? p.contentPrimary
                                    : p.borderDefault,
                                width: selected ? 2.5 : 1,
                              ),
                            ),
                            child: selected
                                ? Icon(Icons.check, size: 18, color: fg)
                                : null,
                          ),
                        ),
                      );
                    }),
                    Tooltip(
                      message: 'Custom Hex',
                      child: InkWell(
                        onTap: () =>
                            setState(() => _editingCustom = !_editingCustom),
                        customBorder: const CircleBorder(),
                        child: Container(
                          width: 42,
                          height: 42,
                          decoration: BoxDecoration(
                            color: appearance.accent == AccentPresetOption.custom
                                ? (AppPalette.parseHexColor(
                                      appearance.customAccent,
                                    ) ??
                                    p.accent)
                                : p.muted,
                            shape: BoxShape.circle,
                            border: Border.all(
                              color:
                                  appearance.accent == AccentPresetOption.custom
                                      ? p.contentPrimary
                                      : p.borderDefault,
                              width:
                                  appearance.accent == AccentPresetOption.custom
                                      ? 2.5
                                      : 1,
                            ),
                          ),
                          child: Icon(
                            Icons.colorize_outlined,
                            size: 18,
                            color:
                                appearance.accent == AccentPresetOption.custom
                                    ? AppPalette.foregroundForAccent(
                                        AppPalette.parseHexColor(
                                              appearance.customAccent,
                                            ) ??
                                            p.accent,
                                      )
                                    : p.contentSecondary,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                if (_editingCustom ||
                    appearance.accent == AccentPresetOption.custom) ...[
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _customHexCtrl,
                          autocorrect: false,
                          onTap: () => _editingCustom = true,
                          decoration: const InputDecoration(
                            isDense: true,
                            labelText: 'Custom Hex (#RRGGBB)',
                            hintText: '#4250AF',
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton(
                        onPressed: () {
                          final raw = _customHexCtrl.text.trim();
                          final normalized =
                              raw.startsWith('#') ? raw : '#$raw';
                          if (AppPalette.parseHexColor(normalized) == null) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: const Text(
                                  'Enter a valid 6-digit hex color like #4250AF',
                                ),
                                backgroundColor: p.danger,
                              ),
                            );
                            return;
                          }
                          setState(() => _editingCustom = false);
                          notifier.setCustomAccent(normalized);
                        },
                        child: const Text('Apply'),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 18),
        Text(
          'UI DENSITY',
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.8,
            color: p.contentSubtle,
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            _DensityOptionCard(
              title: 'Comfortable',
              subtitle: 'More breathing room',
              selected: appearance.density == UiDensityOption.comfortable,
              onTap: () => notifier.setDensity(UiDensityOption.comfortable),
            ),
            const SizedBox(width: 8),
            _DensityOptionCard(
              title: 'Compact',
              subtitle: 'More content on screen',
              selected: appearance.density == UiDensityOption.compact,
              onTap: () => notifier.setDensity(UiDensityOption.compact),
            ),
          ],
        ),
      ],
    );
  }
}

class _ThemeOptionCard extends StatelessWidget {
  const _ThemeOptionCard({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Expanded(
      child: Material(
        color: selected ? p.accent.withValues(alpha: 0.14) : p.surface,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(14),
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 10),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: selected ? p.accent : p.borderDefault,
                width: selected ? 1.5 : 1,
              ),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  icon,
                  size: 20,
                  color: selected ? p.accent : p.contentMuted,
                ),
                const SizedBox(height: 6),
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                    color: selected ? p.accent : p.contentPrimary,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _DensityOptionCard extends StatelessWidget {
  const _DensityOptionCard({
    required this.title,
    required this.subtitle,
    required this.selected,
    required this.onTap,
  });

  final String title;
  final String subtitle;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Expanded(
      child: Material(
        color: selected ? p.accent.withValues(alpha: 0.14) : p.surface,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(14),
          child: Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: selected ? p.accent : p.borderDefault,
                width: selected ? 1.5 : 1,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: selected ? p.accent : p.contentPrimary,
                        ),
                      ),
                    ),
                    if (selected)
                      Icon(Icons.check_circle, size: 16, color: p.accent),
                  ],
                ),
                const SizedBox(height: 3),
                Text(
                  subtitle,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 11.5,
                    color: p.contentMuted,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
