import '../models/media_models.dart';

/// Merges incoming cursor-paginated timeline groups into [existing] without
/// duplicating items across page boundaries.
List<MediaTimelineGroup> mergeTimelineGroups(
  List<MediaTimelineGroup> existing,
  List<MediaTimelineGroup> incoming,
) {
  final byKey = <String, MediaTimelineGroup>{};
  final order = <String>[];

  for (final group in existing) {
    byKey[group.dateKey] = group;
    order.add(group.dateKey);
  }

  for (final group in incoming) {
    final current = byKey[group.dateKey];
    if (current == null) {
      byKey[group.dateKey] = group;
      order.add(group.dateKey);
    } else {
      final seenIds = current.items.map((i) => i.id).toSet();
      byKey[group.dateKey] = MediaTimelineGroup(
        dateKey: current.dateKey,
        dateLabel: current.dateLabel,
        locationLabel: current.locationLabel ?? group.locationLabel,
        items: [
          ...current.items,
          ...group.items.where((i) => !seenIds.contains(i.id)),
        ],
      );
    }
  }

  return [for (final key in order) byKey[key]!];
}

/// Applies an updated [MediaItemRecord] inside grouped timeline data, or
/// removes it when [shouldRemove] returns true.
List<MediaTimelineGroup> patchTimelineGroups(
  List<MediaTimelineGroup> groups,
  MediaItemRecord updated, {
  bool Function(MediaItemRecord item)? shouldRemove,
}) {
  if (shouldRemove != null && shouldRemove(updated)) {
    return removeTimelineItemFromGroups(groups, updated.id);
  }
  return groups
      .map(
        (g) => MediaTimelineGroup(
          dateKey: g.dateKey,
          dateLabel: g.dateLabel,
          locationLabel: g.locationLabel,
          items: g.items
              .map((item) => item.id == updated.id ? updated : item)
              .toList(),
        ),
      )
      .toList();
}

/// Removes an item by [removedId] from grouped timeline data and prunes any
/// date group that becomes empty.
List<MediaTimelineGroup> removeTimelineItemFromGroups(
  List<MediaTimelineGroup> groups,
  String removedId,
) {
  return groups
      .map(
        (g) => MediaTimelineGroup(
          dateKey: g.dateKey,
          dateLabel: g.dateLabel,
          locationLabel: g.locationLabel,
          items: g.items.where((item) => item.id != removedId).toList(),
        ),
      )
      .where((g) => g.items.isNotEmpty)
      .toList();
}
