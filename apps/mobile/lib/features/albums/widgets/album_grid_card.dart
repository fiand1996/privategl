import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/models/album_models.dart';
import '../../../core/models/enums.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/app_tokens.dart';

/// Web-aligned borderless 1:1 square album tile with outside caption.
class AlbumGridCard extends StatelessWidget {
  const AlbumGridCard({
    super.key,
    required this.album,
    required this.api,
    required this.canMutate,
    required this.onTap,
    this.onRename,
    this.onDelete,
  });

  final AlbumRecord album;
  final PrivateGlApiClient api;
  final bool canMutate;
  final VoidCallback onTap;
  final VoidCallback? onRename;
  final VoidCallback? onDelete;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final coverId = album.resolvedCoverId;
    final isSmart = album.albumType == AlbumType.smart;
    final isMutableAlbum = canMutate &&
        (album.albumType == AlbumType.virtual ||
            album.albumType == AlbumType.smart);
    final smartSummary = isSmart ? album.smartRuleSummary : null;
    final countText =
        '${album.itemCount} ${album.itemCount == 1 ? 'item' : 'items'}';

    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AspectRatio(
            aspectRatio: 1.0,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: Container(
                color: p.surface,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    if (coverId != null)
                      CachedNetworkImage(
                        imageUrl: api.buildThumbnailUrl(
                          coverId,
                          size: 'medium',
                          cacheKey: album.updatedAt,
                        ),
                        cacheKey: api.buildThumbnailCacheKey(
                          coverId,
                          size: 'medium',
                          cacheKey: album.updatedAt,
                        ),
                        httpHeaders: api.authHeaders,
                        memCacheWidth: 640,
                        fit: BoxFit.cover,
                        useOldImageOnUrlChange: true,
                        fadeInDuration: Duration.zero,
                        fadeOutDuration: Duration.zero,
                        placeholderFadeInDuration: Duration.zero,
                      )
                    else
                      Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(
                            isSmart
                                ? Icons.auto_awesome_outlined
                                : Icons.photo_library_outlined,
                            size: 32,
                            color: isSmart
                                ? p.accent.withValues(alpha: 0.75)
                                : p.contentSubtle,
                          ),
                          const SizedBox(height: 6),
                          Text(
                            isSmart ? 'No Matches Yet' : 'Empty Album',
                            style: TextStyle(
                              fontSize: 11,
                              color: p.contentMuted,
                            ),
                          ),
                        ],
                      ),
                    if (isSmart)
                      Positioned(
                        top: 8,
                        left: 8,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: Colors.black.withValues(alpha: 0.68),
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(
                              color: p.accent.withValues(alpha: 0.5),
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                Icons.auto_awesome,
                                size: 10,
                                color: p.accent,
                              ),
                              const SizedBox(width: 4),
                              Text(
                                'Smart',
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
                    if (isMutableAlbum)
                      Positioned(
                        top: 4,
                        right: 4,
                        child: PopupMenuButton<String>(
                          tooltip: 'Album options',
                          padding: EdgeInsets.zero,
                          icon: Container(
                            width: 28,
                            height: 28,
                            decoration: BoxDecoration(
                              color: Colors.black.withValues(alpha: 0.55),
                              shape: BoxShape.circle,
                            ),
                            child: const Icon(
                              Icons.more_vert,
                              size: 16,
                              color: Colors.white,
                            ),
                          ),
                          onSelected: (action) {
                            if (action == 'rename') onRename?.call();
                            if (action == 'delete') onDelete?.call();
                          },
                          itemBuilder: (_) => [
                            const PopupMenuItem(
                              value: 'rename',
                              child: Text('Rename / Edit'),
                            ),
                            PopupMenuItem(
                              value: 'delete',
                              child: Text(
                                'Delete Album',
                                style: TextStyle(color: p.danger),
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 8),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 2),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  album.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: p.contentPrimary,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  smartSummary != null
                      ? '$countText · $smartSummary'
                      : countText,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12, color: p.contentMuted),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
