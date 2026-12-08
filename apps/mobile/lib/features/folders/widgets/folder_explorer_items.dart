import 'package:cached_network_image/cached_network_image.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/models/folder_models.dart';
import '../../../core/models/media_models.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/app_tokens.dart';

String formatFolderBytes(int bytes) {
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(0)} KB';
  if (bytes < 1024 * 1024 * 1024) {
    return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }
  return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
}

String _formatDuration(double? seconds) {
  if (seconds == null || seconds <= 0) return 'Video';
  final total = seconds.floor();
  final mins = total ~/ 60;
  final secs = total % 60;
  return '$mins:${secs.toString().padLeft(2, '0')}';
}

/// Pure File Manager folder card living alongside [FolderMediaGridCard] inside
/// one unified grid with shared selection and action menus.
class FolderGridTileCard extends StatelessWidget {
  const FolderGridTileCard({
    super.key,
    required this.folder,
    required this.api,
    this.onTap,
    this.onLongPress,
    this.onSelectToggle,
    this.onOpenMenu,
    this.isSelected = false,
    this.selectionMode = false,
  });

  final FolderEntryRecord folder;
  final PrivateGlApiClient api;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final VoidCallback? onSelectToggle;
  final VoidCallback? onOpenMenu;
  final bool isSelected;
  final bool selectionMode;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final accentFg = AppPalette.foregroundForAccent(p.accent);
    return InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: onTap,
      onLongPress: onLongPress,
      child: Container(
        decoration: BoxDecoration(
          color: isSelected ? p.accent.withValues(alpha: 0.12) : p.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: isSelected ? p.accent : p.borderSubtle,
            width: isSelected ? 2 : 1,
          ),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: Container(
                color: p.muted,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    if (folder.coverMediaId != null) ...[
                      CachedNetworkImage(
                        imageUrl: api.buildThumbnailUrl(
                          folder.coverMediaId!,
                          size: 'small',
                        ),
                        cacheKey: api.buildThumbnailCacheKey(
                          folder.coverMediaId!,
                          size: 'small',
                        ),
                        httpHeaders: api.authHeaders,
                        memCacheWidth: 360,
                        fit: BoxFit.cover,
                        useOldImageOnUrlChange: true,
                        fadeInDuration: Duration.zero,
                        fadeOutDuration: Duration.zero,
                        placeholderFadeInDuration: Duration.zero,
                      ),
                      DecoratedBox(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                            colors: [
                              Colors.transparent,
                              Colors.black.withValues(alpha: 0.55),
                            ],
                          ),
                        ),
                      ),
                      Positioned(
                        left: 8,
                        bottom: 8,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: p.canvas.withValues(alpha: 0.85),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.folder, size: 12, color: p.accent),
                              const SizedBox(width: 4),
                              Text(
                                'Folder',
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                  color: p.accent,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ] else
                      Center(
                        child: Icon(
                          Icons.folder_outlined,
                          size: 44,
                          color: p.accent.withValues(alpha: 0.82),
                        ),
                      ),
                    if (isSelected)
                      Container(color: p.accent.withValues(alpha: 0.16)),
                    if (selectionMode || isSelected)
                      Positioned(
                        top: 6,
                        left: 6,
                        child: GestureDetector(
                          onTap: onSelectToggle ?? onTap,
                          child: Container(
                            width: 22,
                            height: 22,
                            decoration: BoxDecoration(
                              color: isSelected
                                  ? p.accent
                                  : Colors.black.withValues(alpha: 0.48),
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: isSelected
                                    ? p.accent
                                    : Colors.white.withValues(alpha: 0.85),
                                width: 1.5,
                              ),
                            ),
                            child: isSelected
                                ? Icon(
                                    Icons.check,
                                    size: 14,
                                    color: accentFg,
                                  )
                                : null,
                          ),
                        ),
                      ),
                    if (onOpenMenu != null && !selectionMode)
                      Positioned(
                        top: 6,
                        right: 6,
                        child: GestureDetector(
                          onTap: onOpenMenu,
                          child: Container(
                            padding: const EdgeInsets.all(5),
                            decoration: BoxDecoration(
                              color: p.canvas.withValues(alpha: 0.82),
                              shape: BoxShape.circle,
                            ),
                            child: Icon(
                              Icons.more_vert,
                              size: 14,
                              color: p.contentSecondary,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: p.surface,
                border: Border(top: BorderSide(color: p.borderSubtle)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      folder.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: p.contentPrimary,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: p.muted,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      '${folder.itemCount}',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w600,
                        color: p.contentMuted,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Pure File Manager media card with filename, file-size footer, selection
/// checkbox, and actions menu trigger (no gallery curation chrome).
class FolderMediaGridCard extends StatelessWidget {
  const FolderMediaGridCard({
    super.key,
    required this.item,
    required this.api,
    required this.onTap,
    this.onLongPress,
    this.onOpenMenu,
    this.isSelected = false,
    this.selectionMode = false,
    this.onSelectToggle,
  });

  final MediaItemRecord item;
  final PrivateGlApiClient api;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;
  final VoidCallback? onOpenMenu;
  final bool isSelected;
  final bool selectionMode;
  final VoidCallback? onSelectToggle;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final accentFg = AppPalette.foregroundForAccent(p.accent);
    final badgeLabel = item.isVideo
        ? _formatDuration(item.durationSeconds)
        : item.isGif
            ? 'GIF'
            : item.isAnimatedImage
                ? 'ANIM'
                : item.isSphere360
                    ? '360°'
                    : null;

    return InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: onTap,
      onLongPress: onLongPress,
      child: Container(
        decoration: BoxDecoration(
          color: isSelected ? p.accent.withValues(alpha: 0.12) : p.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: isSelected ? p.accent : p.borderSubtle,
            width: isSelected ? 2 : 1,
          ),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: Container(
                color: p.muted,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    CachedNetworkImage(
                      imageUrl: api.buildThumbnailUrl(
                        item.id,
                        size: 'small',
                        cacheKey: item.visualCacheKey,
                      ),
                      cacheKey: api.buildThumbnailCacheKey(
                        item.id,
                        size: 'small',
                        cacheKey: item.visualCacheKey,
                      ),
                      httpHeaders: api.authHeaders,
                      memCacheWidth: 360,
                      fit: BoxFit.cover,
                      useOldImageOnUrlChange: true,
                      fadeInDuration: Duration.zero,
                      fadeOutDuration: Duration.zero,
                      placeholderFadeInDuration: Duration.zero,
                    ),
                    if (isSelected)
                      Container(color: p.accent.withValues(alpha: 0.18)),
                    if (selectionMode || isSelected)
                      Positioned(
                        top: 6,
                        left: 6,
                        child: GestureDetector(
                          onTap: onSelectToggle ?? onTap,
                          child: Container(
                            width: 22,
                            height: 22,
                            decoration: BoxDecoration(
                              color: isSelected
                                  ? p.accent
                                  : Colors.black.withValues(alpha: 0.48),
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: isSelected
                                    ? p.accent
                                    : Colors.white.withValues(alpha: 0.85),
                                width: 1.5,
                              ),
                            ),
                            child: isSelected
                                ? Icon(
                                    Icons.check,
                                    size: 14,
                                    color: accentFg,
                                  )
                                : null,
                          ),
                        ),
                      ),
                    if (onOpenMenu != null && !selectionMode)
                      Positioned(
                        top: 6,
                        right: 6,
                        child: GestureDetector(
                          onTap: onOpenMenu,
                          child: Container(
                            padding: const EdgeInsets.all(5),
                            decoration: BoxDecoration(
                              color: p.canvas.withValues(alpha: 0.82),
                              shape: BoxShape.circle,
                            ),
                            child: Icon(
                              Icons.more_vert,
                              size: 14,
                              color: p.contentSecondary,
                            ),
                          ),
                        ),
                      ),
                    if (badgeLabel != null)
                      Positioned(
                        right: 6,
                        bottom: 6,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: Colors.black.withValues(alpha: 0.72),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            badgeLabel,
                            style: const TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w600,
                              color: Colors.white,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: p.surface,
                border: Border(top: BorderSide(color: p.borderSubtle)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      item.filename,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: p.contentPrimary,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    formatFolderBytes(item.sizeBytes),
                    style: TextStyle(fontSize: 10, color: p.contentMuted),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Unified list-mode row for both folders and media files.
class FolderListRow extends StatelessWidget {
  const FolderListRow({
    super.key,
    required this.title,
    required this.subtitle,
    this.coverMediaId,
    this.cacheKey,
    this.isFolder = false,
    this.isSelected = false,
    this.selectionMode = false,
    required this.api,
    this.onTap,
    this.onLongPress,
    this.trailing,
  });

  final String title;
  final String subtitle;
  final String? coverMediaId;
  final String? cacheKey;
  final bool isFolder;
  final bool isSelected;
  final bool selectionMode;
  final PrivateGlApiClient api;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final Widget? trailing;

  static String formatMediaSubtitle(MediaItemRecord item) {
    final parsed =
        DateTime.tryParse(item.takenAt ?? item.fileCreatedAt)?.toLocal();
    final date = parsed != null ? DateFormat('MMM d, y').format(parsed) : '';
    final size = formatFolderBytes(item.sizeBytes);
    return date.isNotEmpty ? '$size · $date' : size;
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return ListTile(
      onTap: onTap,
      onLongPress: onLongPress,
      tileColor: isSelected ? p.accent.withValues(alpha: 0.12) : null,
      leading: ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Container(
          width: 44,
          height: 44,
          color: p.muted,
          child: coverMediaId != null
              ? Stack(
                  fit: StackFit.expand,
                  children: [
                    CachedNetworkImage(
                      imageUrl: api.buildThumbnailUrl(
                        coverMediaId!,
                        size: 'small',
                        cacheKey: cacheKey,
                      ),
                      cacheKey: api.buildThumbnailCacheKey(
                        coverMediaId!,
                        size: 'small',
                        cacheKey: cacheKey,
                      ),
                      httpHeaders: api.authHeaders,
                      memCacheWidth: 160,
                      fit: BoxFit.cover,
                      useOldImageOnUrlChange: true,
                      fadeInDuration: Duration.zero,
                      fadeOutDuration: Duration.zero,
                      placeholderFadeInDuration: Duration.zero,
                    ),
                    if (selectionMode || isSelected)
                      Container(
                        color: isSelected
                            ? p.accent.withValues(alpha: 0.45)
                            : Colors.black.withValues(alpha: 0.28),
                        alignment: Alignment.center,
                        child: Icon(
                          isSelected
                              ? Icons.check_circle
                              : Icons.radio_button_unchecked,
                          size: 20,
                          color: Colors.white,
                        ),
                      ),
                    if (isFolder && !selectionMode && !isSelected)
                      Positioned(
                        right: 2,
                        bottom: 2,
                        child: Container(
                          padding: const EdgeInsets.all(2),
                          decoration: BoxDecoration(
                            color: p.canvas.withValues(alpha: 0.85),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Icon(Icons.folder, size: 10, color: p.accent),
                        ),
                      ),
                  ],
                )
              : Stack(
                  fit: StackFit.expand,
                  children: [
                    Center(
                      child: Icon(
                        isFolder ? Icons.folder_outlined : Icons.image_outlined,
                        color: isFolder ? p.accent : p.contentSubtle,
                      ),
                    ),
                    if (selectionMode || isSelected)
                      Container(
                        color: isSelected
                            ? p.accent.withValues(alpha: 0.45)
                            : Colors.black.withValues(alpha: 0.28),
                        alignment: Alignment.center,
                        child: Icon(
                          isSelected
                              ? Icons.check_circle
                              : Icons.radio_button_unchecked,
                          size: 20,
                          color: Colors.white,
                        ),
                      ),
                  ],
                ),
        ),
      ),
      title: Text(
        title,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          fontSize: 13,
          fontWeight: isFolder ? FontWeight.w600 : FontWeight.w500,
          color: p.contentPrimary,
        ),
      ),
      subtitle: Text(
        subtitle,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(fontSize: 11, color: p.contentMuted),
      ),
      trailing: trailing,
    );
  }
}
