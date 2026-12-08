import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/models/media_models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';

class MediaGridTile extends ConsumerWidget {
  const MediaGridTile({
    super.key,
    required this.item,
    required this.onTap,
    this.onLongPress,
    this.onSelectToggle,
    this.selectionMode = false,
    this.isSelected = false,
  });

  final MediaItemRecord item;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;
  final VoidCallback? onSelectToggle;
  final bool selectionMode;
  final bool isSelected;

  String _formatDuration(double? seconds) {
    if (seconds == null || seconds <= 0) return 'Video';
    final total = seconds.floor();
    final mins = total ~/ 60;
    final secs = total % 60;
    return '$mins:${secs.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);
    final thumbUrl = api.buildThumbnailUrl(
      item.id,
      size: 'small',
      cacheKey: item.visualCacheKey,
    );

    return GestureDetector(
      onTap: onTap,
      onLongPress: onLongPress,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(4),
        child: Container(
          decoration: BoxDecoration(
            color: p.surface,
            border: isSelected
                ? Border.all(color: p.accent, width: 2.5)
                : null,
          ),
          child: Stack(
            fit: StackFit.expand,
            children: [
              CachedNetworkImage(
                imageUrl: thumbUrl,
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
                placeholder: (ctx, url) => Container(color: p.surface),
                errorWidget: (ctx, url, err) => Container(
                  color: p.surface,
                  alignment: Alignment.center,
                  child: Icon(
                    Icons.broken_image_outlined,
                    size: 20,
                    color: p.contentSubtle,
                  ),
                ),
              ),
              if (isSelected)
                Container(color: p.accent.withValues(alpha: 0.22)),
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
                            : Colors.black.withValues(alpha: 0.45),
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: isSelected
                              ? p.accent
                              : Colors.white.withValues(alpha: 0.85),
                          width: 1.5,
                        ),
                      ),
                      child: isSelected
                          ? const Icon(
                              Icons.check,
                              size: 14,
                              color: Colors.white,
                            )
                          : null,
                    ),
                  ),
                ),
              if (item.isFavorite)
                Positioned(
                  top: 6,
                  right: 6,
                  child: Container(
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      color: Colors.black.withValues(alpha: 0.55),
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      Icons.favorite,
                      size: 12,
                      color: p.danger,
                    ),
                  ),
                ),
              if (item.rating > 0)
                Positioned(
                  bottom: 6,
                  left: 6,
                  child: Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                    decoration: BoxDecoration(
                      color: Colors.black.withValues(alpha: 0.65),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.star, size: 10, color: p.warning),
                        const SizedBox(width: 2),
                        Text(
                          '${item.rating}',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w600,
                            color: p.warning,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              if (item.isVideo || item.isAnimatedImage || item.isSphere360)
                Positioned(
                  bottom: 6,
                  right: 6,
                  child: Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                    decoration: BoxDecoration(
                      color: Colors.black.withValues(alpha: 0.68),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (item.isVideo || item.isAnimatedImage)
                          const Icon(
                            Icons.play_arrow,
                            size: 11,
                            color: Colors.white,
                          )
                        else if (item.isSphere360)
                          const Icon(
                            Icons.explore_outlined,
                            size: 11,
                            color: Colors.white,
                          ),
                        const SizedBox(width: 2),
                        Text(
                          item.isVideo
                              ? _formatDuration(item.durationSeconds)
                              : item.isGif
                                  ? 'GIF'
                                  : item.isAnimatedImage
                                      ? 'ANIM'
                                      : '360°',
                          style: const TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w600,
                            color: Colors.white,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
