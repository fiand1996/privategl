import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/paginated_directory_view.dart';
import '../../core/models/explore_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../collections/media_collection_screen.dart';

class ExplorePeopleScreen extends ConsumerWidget {
  const ExplorePeopleScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);

    return PaginatedDirectoryScreen<PersonSummaryRecord>(
      title: 'People & Faces',
      searchHint: 'Search people by name...',
      emptyText: 'No people found',
      fetchPage: (page, search) =>
          api.listPeople(page: page, limit: 60, search: search),
      bodyBuilder: (ctx, items, loadingMore) => GridView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 24),
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
          crossAxisCount: 3,
          mainAxisSpacing: 10,
          crossAxisSpacing: 10,
          childAspectRatio: 0.85,
        ),
        itemCount: items.length + (loadingMore ? 1 : 0),
        itemBuilder: (ctx, idx) {
          if (idx >= items.length) {
            return const Center(child: CircularProgressIndicator());
          }
          final person = items[idx];
          final label = person.name ?? 'Unnamed';
          return InkWell(
            borderRadius: BorderRadius.circular(16),
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => MediaCollectionScreen(
                    title: label,
                    personId: person.id,
                    emptyTitle: 'No photos for $label',
                  ),
                ),
              );
            },
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(8),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    CircleAvatar(
                      radius: 28,
                      backgroundColor: p.muted,
                      backgroundImage: person.thumbnailMediaId != null
                          ? CachedNetworkImageProvider(
                              api.buildPersonAvatarUrl(
                                person.id,
                                cacheKey:
                                    person.representativeFaceId ?? person.updatedAt,
                              ),
                            )
                          : null,
                      child: person.thumbnailMediaId == null
                          ? Icon(Icons.person_outline, color: p.contentSubtle)
                          : null,
                    ),
                    const SizedBox(height: 8),
                    Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: p.contentPrimary,
                      ),
                    ),
                    Text(
                      '${person.mediaCount} photos',
                      style: TextStyle(fontSize: 10, color: p.contentMuted),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}
