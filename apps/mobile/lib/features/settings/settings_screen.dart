import 'package:material_ui/material_ui.dart';

import '../../common/widgets/web_underline_tab_bar.dart';
import '../../core/theme/app_tokens.dart';
import 'widgets/appearance_tab.dart';
import 'widgets/profile_security_tab.dart';
import 'widgets/workspace_tab.dart';

enum SettingsTab { profile, appearance, workspace }

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key, this.initialTab = SettingsTab.profile});

  final SettingsTab initialTab;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late SettingsTab _tab;

  @override
  void initState() {
    super.initState();
    _tab = widget.initialTab;
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 8,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Settings',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
            ),
            Text(
              'Profile, theme preferences & workspace',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 11.5, color: p.contentMuted),
            ),
          ],
        ),
      ),
      body: Column(
        children: [
          Container(
            color: p.surface.withValues(alpha: 0.5),
            padding: const EdgeInsets.symmetric(horizontal: 8),
            child: WebUnderlineTabBar<SettingsTab>(
              selected: _tab,
              onChanged: (next) => setState(() => _tab = next),
              items: const [
                WebUnderlineTabItem(
                  value: SettingsTab.profile,
                  label: 'Profile',
                  icon: Icons.person_outline,
                ),
                WebUnderlineTabItem(
                  value: SettingsTab.appearance,
                  label: 'Appearance',
                  icon: Icons.palette_outlined,
                ),
                WebUnderlineTabItem(
                  value: SettingsTab.workspace,
                  label: 'Workspace',
                  icon: Icons.workspaces_outline,
                ),
              ],
            ),
          ),
          Expanded(
            child: IndexedStack(
              index: _tab.index,
              children: const [
                ProfileSecurityTab(),
                AppearanceTab(),
                WorkspaceTab(),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
