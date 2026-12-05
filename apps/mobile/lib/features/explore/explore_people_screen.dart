import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../common/widgets/paginated_directory_view.dart';
import '../../core/models/explore_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import 'person_detail_screen.dart';
import 'unassigned_faces_screen.dart';

class ExplorePeopleScreen extends ConsumerStatefulWidget {
  const ExplorePeopleScreen({super.key});

  @override
  ConsumerState<ExplorePeopleScreen> createState() =>
      _ExplorePeopleScreenState();
}

class _ExplorePeopleScreenState extends ConsumerState<ExplorePeopleScreen> {
  final _refreshTrigger = ValueNotifier<int>(0);

  @override
  void dispose() {
    _refreshTrigger.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);

    return PaginatedDirectoryScreen<PersonSummaryRecord>(
      title: 'People & Faces',
      searchHint: 'Search people by name...',
      emptyText: 'No people found',
      refreshTrigger: _refreshTrigger,
      actions: [
        IconButton(
          tooltip: 'Unassigned Faces',
          icon: const Icon(Icons.person_search_outlined),
          onPressed: () async {
            await Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => const UnassignedFacesScreen(),
              ),
            );
            if (mounted) _refreshTrigger.value++;
          },
        ),
      ],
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
            onTap: () async {
              await Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => PersonDetailScreen(person: person),
                ),
              );
              if (mounted) _refreshTrigger.value++;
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
                              cacheKey: api.buildPersonAvatarCacheKey(
                                person.id,
                                cacheKey:
                                    person.representativeFaceId ?? person.updatedAt,
                              ),
                              headers: api.authHeaders,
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
