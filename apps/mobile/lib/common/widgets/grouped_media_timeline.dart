import 'package:material_ui/material_ui.dart';
import '../../core/models/media_models.dart';
import '../../core/theme/app_tokens.dart';
import '../../features/lightbox/lightbox_screen.dart';
import '../../features/timeline/widgets/media_grid_tile.dart';

/// Shared date-grouped timeline grid (3 columns per date section with
/// overflow-safe date + location headers) used across Photos, Albums, Explore,
/// Archive, Trash, Search, Moments, and Map clusters.
class GroupedMediaTimeline extends StatelessWidget {
  const GroupedMediaTimeline({
    super.key,
    required this.groups,
    this.controller,
    this.loadingMore = false,
    this.onLoadMore,
    this.onRefresh,
    this.onItemUpdated,
    this.onItemRemoved,
    this.onTapItem,
    this.selectionMode = false,
    this.selectedIds = const {},
    this.onToggleSelect,
    this.onLongPressItem,
    this.bottomPadding = 24,
  });

  final List<MediaTimelineGroup> groups;
  final ScrollController? controller;
  final bool loadingMore;
  final VoidCallback? onLoadMore;
  final Future<void> Function()? onRefresh;
  final void Function(MediaItemRecord updated)? onItemUpdated;
  final void Function(String removedId)? onItemRemoved;
  final void Function(List<MediaItemRecord> allItems, int index)? onTapItem;
  final bool selectionMode;
  final Set<String> selectedIds;
  final void Function(MediaItemRecord item)? onToggleSelect;
  final void Function(MediaItemRecord item)? onLongPressItem;
  final double bottomPadding;

  @override
  Widget build(BuildContext context) {
    final allItems = groups.expand((g) => g.items).toList(growable: false);
    final indexById = <String, int>{
      for (var i = 0; i < allItems.length; i++) allItems[i].id: i,
    };

    Widget scrollView = CustomScrollView(
      controller: controller,
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        for (final group in groups)
          SliverMainAxisGroup(
            key: ValueKey('group-${group.dateKey}'),
            slivers: [
              SliverToBoxAdapter(
                child: MediaDateGroupHeader(
                  dateLabel: group.dateLabel,
                  locationLabel: group.locationLabel,
                ),
              ),
              SliverPadding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                sliver: SliverGrid(
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 3,
                    mainAxisSpacing: 3,
                    crossAxisSpacing: 3,
                  ),
                  delegate: SliverChildBuilderDelegate(
                    (ctx, idx) {
                      final item = group.items[idx];
                      final flatIndex = indexById[item.id] ?? 0;
                      final isSelecting =
                          selectionMode || selectedIds.isNotEmpty;
                      return MediaGridTile(
                        key: ValueKey('tile-${item.id}'),
                        item: item,
                        selectionMode: isSelecting,
                        isSelected: selectedIds.contains(item.id),
                        onSelectToggle: onToggleSelect != null
                            ? () => onToggleSelect!(item)
                            : null,
                        onLongPress: onLongPressItem != null
                            ? () => onLongPressItem!(item)
                            : null,
                        onTap: () {
                          if (isSelecting && onToggleSelect != null) {
                            onToggleSelect!(item);
                            return;
                          }
                          if (onTapItem != null) {
                            onTapItem!(allItems, flatIndex);
                            return;
                          }
                          Navigator.of(context, rootNavigator: true).push<void>(
                            MaterialPageRoute(
                              builder: (_) => LightboxScreen(
                                items: allItems,
                                initialIndex: flatIndex,
                                onItemUpdated: onItemUpdated,
                                onItemRemoved: onItemRemoved,
                              ),
                            ),
                          );
                        },
                      );
                    },
                    childCount: group.items.length,
                  ),
                ),
              ),
            ],
          ),
        if (loadingMore)
          const SliverToBoxAdapter(
            child: Padding(
              padding: EdgeInsets.all(20),
              child: Center(child: CircularProgressIndicator()),
            ),
          ),
        SliverToBoxAdapter(child: SizedBox(height: bottomPadding)),
      ],
    );

    if (onLoadMore != null) {
      scrollView = NotificationListener<ScrollNotification>(
        onNotification: (n) {
          if (n.metrics.pixels >= n.metrics.maxScrollExtent - 450) {
            onLoadMore!();
          }
          return false;
        },
        child: scrollView,
      );
    }

    if (onRefresh != null) {
      return RefreshIndicator(onRefresh: onRefresh!, child: scrollView);
    }
    return scrollView;
  }
}

class MediaDateGroupHeader extends StatelessWidget {
  const MediaDateGroupHeader({
    super.key,
    required this.dateLabel,
    this.locationLabel,
  });

  final String dateLabel;
  final String? locationLabel;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 16, 12, 8),
      child: LayoutBuilder(
        builder: (context, constraints) => Row(
          children: [
            Expanded(
              child: Text(
                dateLabel,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: p.contentPrimary,
                ),
              ),
            ),
            if (locationLabel != null && locationLabel!.isNotEmpty) ...[
              const SizedBox(width: 12),
              ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: constraints.maxWidth * 0.45,
                ),
                child: Text(
                  locationLabel!,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.end,
                  style: TextStyle(
                    fontSize: 12,
                    color: p.contentMuted,
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
