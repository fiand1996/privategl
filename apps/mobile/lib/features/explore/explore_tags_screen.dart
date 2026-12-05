import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/paginated_directory_view.dart';
import '../../core/models/media_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../collections/media_collection_screen.dart';

class ExploreTagsScreen extends ConsumerWidget {
  const ExploreTagsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);

    return PaginatedDirectoryScreen<TagRecord>(
      title: 'Tags Collection',
      searchHint: 'Search tags...',
      emptyText: 'No tags found',
      fetchPage: (page, search) =>
          api.listTags(page: page, limit: 60, search: search),
      bodyBuilder: (ctx, items, loadingMore) => ListView.separated(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 24),
        itemCount: items.length + (loadingMore ? 1 : 0),
        separatorBuilder: (_, _) => const SizedBox(height: 6),
        itemBuilder: (ctx, idx) {
          if (idx >= items.length) {
            return const Padding(
              padding: EdgeInsets.all(16),
              child: Center(child: CircularProgressIndicator()),
            );
          }
          final tag = items[idx];
          return Card(
            child: ListTile(
              leading: Icon(Icons.tag, color: p.accent),
              title: Text(
                tag.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontWeight: FontWeight.w600,
                  color: p.contentPrimary,
                ),
              ),
              trailing: Text(
                '${tag.mediaCount} items',
                style: TextStyle(fontSize: 12, color: p.contentMuted),
              ),
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => MediaCollectionScreen(
                      title: '#${tag.name}',
                      tagId: tag.id,
                    ),
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }
}
