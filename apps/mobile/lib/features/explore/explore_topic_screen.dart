import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/paginated_timeline_view.dart';
import '../../core/models/enums.dart';
import '../../core/providers.dart';

class ExploreTopicScreen extends ConsumerWidget {
  const ExploreTopicScreen({
    super.key,
    required this.title,
    required this.topic,
  });

  final String title;
  final MediaTopic topic;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: PaginatedTimelineView(
        emptyTitle: 'No matching items',
        fetchPage: (cursor) => ref.read(apiClientProvider).getTimeline(
              topic: topic,
              cursor: cursor,
              limit: 60,
            ),
      ),
    );
  }
}
