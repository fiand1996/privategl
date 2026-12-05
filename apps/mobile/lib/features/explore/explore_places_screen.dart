import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/paginated_directory_view.dart';
import '../../core/models/explore_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../collections/media_collection_screen.dart';
import '../map/map_screen.dart';

class ExplorePlacesScreen extends ConsumerWidget {
  const ExplorePlacesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);

    return PaginatedDirectoryScreen<PlaceSummary>(
      title: 'Places',
      searchHint: 'Search city, state, or country...',
      emptyText: 'No places indexed yet',
      actions: [
        IconButton(
          tooltip: 'Open Map',
          icon: const Icon(Icons.map_outlined),
          onPressed: () {
            Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => const MapScreen()),
            );
          },
        ),
      ],
      fetchPage: (page, search) =>
          api.listPlaces(page: page, limit: 60, search: search),
      bodyBuilder: (ctx, items, loadingMore) => GridView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 24),
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
          crossAxisCount: 2,
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 0.95,
        ),
        itemCount: items.length + (loadingMore ? 1 : 0),
        itemBuilder: (ctx, idx) {
          if (idx >= items.length) {
            return const Center(child: CircularProgressIndicator());
          }
          final place = items[idx];
          return InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => MediaCollectionScreen(
                    title: place.label,
                    locationCity: place.city,
                    locationCountry: place.country,
                    emptyTitle: 'No media at this place',
                  ),
                ),
              );
            },
            child: Card(
              clipBehavior: Clip.antiAlias,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        place.coverMediaId != null
                            ? CachedNetworkImage(
                                imageUrl: api.buildThumbnailUrl(
                                  place.coverMediaId!,
                                  size: 'small',
                                ),
                                cacheKey: api.buildThumbnailCacheKey(
                                  place.coverMediaId!,
                                  size: 'small',
                                ),
                                httpHeaders: api.authHeaders,
                                memCacheWidth: 360,
                                fit: BoxFit.cover,
                              )
                            : Container(
                                color: p.muted,
                                alignment: Alignment.center,
                                child: Icon(
                                  Icons.place_outlined,
                                  color: p.contentSubtle,
                                ),
                              ),
                        Positioned(
                          top: 8,
                          right: 8,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 7,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: Colors.black.withValues(alpha: 0.65),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              '${place.count}',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 10,
                                fontFamily: 'monospace',
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.all(10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          place.city,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: p.contentPrimary,
                          ),
                        ),
                        Text(
                          place.state != null &&
                                  place.state!.isNotEmpty &&
                                  place.state != place.city
                              ? '${place.state}, ${place.country}'
                              : place.country,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 11, color: p.contentMuted),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
