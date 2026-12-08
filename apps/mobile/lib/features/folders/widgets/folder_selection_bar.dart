import 'package:material_ui/material_ui.dart';
import '../../../core/theme/app_tokens.dart';

/// Floating bottom pill bar exclusively for the Folders File Manager.
/// Supports mixed folder + file selection with pure filesystem actions:
/// Rename (single entry), Move, Copy, Share/ZIP, and Permanent Delete.
class FolderSelectionBar extends StatelessWidget {
  const FolderSelectionBar({
    super.key,
    required this.selectedFoldersCount,
    required this.selectedMediaCount,
    required this.totalLoadedEntriesCount,
    required this.isOwner,
    this.canEdit = false,
    this.busy = false,
    required this.onDeselect,
    this.onSelectAll,
    required this.onOrganize,
    required this.onRename,
    required this.onMove,
    required this.onCopy,
    required this.onExportZip,
    required this.onDelete,
  });

  final int selectedFoldersCount;
  final int selectedMediaCount;
  final int totalLoadedEntriesCount;
  final bool isOwner;
  final bool canEdit;
  final bool busy;
  final VoidCallback onDeselect;
  final VoidCallback? onSelectAll;
  final VoidCallback onOrganize;
  final VoidCallback onRename;
  final VoidCallback onMove;
  final VoidCallback onCopy;
  final VoidCallback onExportZip;
  final VoidCallback onDelete;

  String _selectionLabel(int totalSelected, bool allLoaded) {
    if (allLoaded && totalLoadedEntriesCount > 0) {
      return 'All $totalSelected';
    }
    if (selectedFoldersCount > 0 && selectedMediaCount > 0) {
      return '$selectedFoldersCount folder${selectedFoldersCount == 1 ? '' : 's'}, '
          '$selectedMediaCount file${selectedMediaCount == 1 ? '' : 's'}';
    }
    if (selectedFoldersCount > 0) {
      return '$selectedFoldersCount folder${selectedFoldersCount == 1 ? '' : 's'}';
    }
    return '$selectedMediaCount file${selectedMediaCount == 1 ? '' : 's'}';
  }

  @override
  Widget build(BuildContext context) {
    final totalSelected = selectedFoldersCount + selectedMediaCount;
    if (totalSelected <= 0) return const SizedBox.shrink();

    final p = context.palette;
    final allLoaded =
        totalLoadedEntriesCount > 0 && totalSelected >= totalLoadedEntriesCount;
    final isSingleFileOnly =
        selectedFoldersCount == 0 && selectedMediaCount == 1;

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
        child: Center(
          child: Container(
            constraints: const BoxConstraints(maxWidth: 680),
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
            decoration: BoxDecoration(
              color: p.elevated,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: p.borderDefault),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.32),
                  blurRadius: 18,
                  offset: const Offset(0, 6),
                ),
              ],
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                IconButton(
                  tooltip: 'Clear selection',
                  visualDensity: VisualDensity.compact,
                  icon: Icon(Icons.close, size: 18, color: p.contentSecondary),
                  onPressed: busy ? null : onDeselect,
                ),
                Text(
                  _selectionLabel(totalSelected, allLoaded),
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: p.contentPrimary,
                  ),
                ),
                Container(
                  width: 1,
                  height: 20,
                  margin: const EdgeInsets.symmetric(horizontal: 8),
                  color: p.borderSubtle,
                ),
                Expanded(
                  child: SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        if (onSelectAll != null && !allLoaded)
                          _FolderBarAction(
                            icon: Icons.select_all,
                            label: 'Select All',
                            color: p.contentSecondary,
                            busy: busy,
                            onTap: onSelectAll!,
                          ),
                        if (canEdit)
                          _FolderBarAction(
                            icon: Icons.auto_awesome_outlined,
                            label: 'Organize',
                            color: p.accent,
                            busy: busy,
                            onTap: onOrganize,
                          ),
                        if (isOwner && totalSelected == 1)
                          _FolderBarAction(
                            icon: Icons.drive_file_rename_outline,
                            label: 'Rename',
                            color: p.accent,
                            busy: busy,
                            onTap: onRename,
                          ),
                        if (isOwner)
                          _FolderBarAction(
                            icon: Icons.drive_file_move_outlined,
                            label: 'Move',
                            color: p.accent,
                            busy: busy,
                            onTap: onMove,
                          ),
                        if (isOwner)
                          _FolderBarAction(
                            icon: Icons.copy_outlined,
                            label: 'Copy',
                            color: p.accent,
                            busy: busy,
                            onTap: onCopy,
                          ),
                        _FolderBarAction(
                          icon: isSingleFileOnly
                              ? Icons.share_outlined
                              : Icons.folder_zip_outlined,
                          label: isSingleFileOnly ? 'Share' : 'ZIP',
                          color: p.accent,
                          busy: busy,
                          onTap: onExportZip,
                        ),
                        if (isOwner)
                          _FolderBarAction(
                            icon: Icons.delete_forever_outlined,
                            label: 'Delete',
                            color: p.danger,
                            busy: busy,
                            onTap: onDelete,
                          ),
                      ],
                    ),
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

class _FolderBarAction extends StatelessWidget {
  const _FolderBarAction({
    required this.icon,
    required this.label,
    required this.color,
    required this.busy,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final Color color;
  final bool busy;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final effectiveColor = busy ? color.withValues(alpha: 0.45) : color;
    return Padding(
      padding: const EdgeInsets.only(right: 4),
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: busy ? null : onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 16, color: effectiveColor),
              const SizedBox(width: 5),
              Text(
                label,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: effectiveColor,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
