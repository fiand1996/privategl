import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/paginated_timeline_view.dart';
import '../../core/models/explore_models.dart';
import '../../core/models/media_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';

class MomentDetailScreen extends ConsumerStatefulWidget {
  const MomentDetailScreen({super.key, required this.moment});

  final MomentCoverSummary moment;

  @override
  ConsumerState<MomentDetailScreen> createState() => _MomentDetailScreenState();
}

class _MomentDetailScreenState extends ConsumerState<MomentDetailScreen> {
  late int _totalItems;

  @override
  void initState() {
    super.initState();
    _totalItems = widget.moment.itemCount;
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.moment.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            Text(
              '${widget.moment.subtitle} · $_totalItems items',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 11, color: p.contentMuted),
            ),
          ],
        ),
      ),
      body: PaginatedTimelineView(
        emptyTitle: 'No media in this moment',
        onTotalChanged: (total) {
          if (mounted) setState(() => _totalItems = total);
        },
        fetchPage: (cursor) async {
          final res = await ref.read(apiClientProvider).getMomentDetail(
                widget.moment.id,
                cursor: cursor,
              );
          return MediaTimelineResponse(
            groups: res.groups,
            nextCursor: res.nextCursor,
            hasMore: res.hasMore,
            totalItems: res.totalItems,
          );
        },
      ),
    );
  }
}
