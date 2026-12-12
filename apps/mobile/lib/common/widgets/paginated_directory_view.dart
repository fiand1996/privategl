import 'dart:async';
import 'package:material_ui/material_ui.dart';
import '../../core/theme/app_tokens.dart';

class PaginatedDirectoryPage<T> {
  const PaginatedDirectoryPage({
    required this.items,
    required this.hasNext,
    this.total,
  });

  final List<T> items;
  final bool hasNext;
  final int? total;
}

/// Reusable searchable & paginated "View All" Scaffold used by Explore People,
/// Places, and Tags screens.
class PaginatedDirectoryScreen<T> extends StatefulWidget {
  const PaginatedDirectoryScreen({
    super.key,
    required this.title,
    required this.searchHint,
    required this.emptyText,
    required this.fetchPage,
    required this.bodyBuilder,
    this.actions,
    this.refreshTrigger,
  });

  final String title;
  final String searchHint;
  final String emptyText;
  final Future<PaginatedDirectoryPage<T>> Function(int page, String search)
      fetchPage;
  final Widget Function(
    BuildContext context,
    List<T> items,
    bool loadingMore,
  ) bodyBuilder;
  final List<Widget>? actions;
  final Listenable? refreshTrigger;

  @override
  State<PaginatedDirectoryScreen<T>> createState() =>
      _PaginatedDirectoryScreenState<T>();
}

class _PaginatedDirectoryScreenState<T>
    extends State<PaginatedDirectoryScreen<T>> {
  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  List<T> _items = const [];
  int _page = 1;
  bool _hasNext = false;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    widget.refreshTrigger?.addListener(_onRefreshSignal);
    Future.microtask(() => _load(append: false));
  }

  @override
  void didUpdateWidget(covariant PaginatedDirectoryScreen<T> oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.refreshTrigger != widget.refreshTrigger) {
      oldWidget.refreshTrigger?.removeListener(_onRefreshSignal);
      widget.refreshTrigger?.addListener(_onRefreshSignal);
    }
  }

  void _onRefreshSignal() {
    if (mounted) _load(append: false);
  }

  @override
  void dispose() {
    widget.refreshTrigger?.removeListener(_onRefreshSignal);
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load({required bool append}) async {
    if (append) {
      if (_loadingMore || !_hasNext) return;
      setState(() => _loadingMore = true);
    } else {
      setState(() {
        _loading = true;
        _error = null;
      });
    }

    final nextPage = append ? _page + 1 : 1;
    try {
      final res = await widget.fetchPage(nextPage, _searchCtrl.text.trim());
      if (!mounted) return;
      setState(() {
        _items = append ? [..._items, ...res.items] : res.items;
        _page = nextPage;
        _hasNext = res.hasNext;
        _loading = false;
        _loadingMore = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _loadingMore = false;
        if (!append) _error = e.toString();
      });
    }
  }

  void _onSearchChanged(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 280), () {
      _load(append: false);
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return Scaffold(
      appBar: AppBar(
        title: Text(widget.title),
        actions: widget.actions,
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            child: TextField(
              controller: _searchCtrl,
              onChanged: _onSearchChanged,
              textInputAction: TextInputAction.search,
              onSubmitted: (_) => _load(append: false),
              decoration: InputDecoration(
                hintText: widget.searchHint,
                prefixIcon: const Icon(Icons.search),
                suffixIcon: _searchCtrl.text.isNotEmpty
                    ? IconButton(
                        icon: const Icon(Icons.close),
                        onPressed: () {
                          _searchCtrl.clear();
                          _load(append: false);
                        },
                      )
                    : null,
              ),
            ),
          ),
          Expanded(
            child: _loading && _items.isEmpty
                ? const Center(child: CircularProgressIndicator())
                : _error != null && _items.isEmpty
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(_error!, style: TextStyle(color: p.danger)),
                            const SizedBox(height: 12),
                            FilledButton(
                              onPressed: () => _load(append: false),
                              child: const Text('Retry'),
                            ),
                          ],
                        ),
                      )
                    : _items.isEmpty
                        ? Center(
                            child: Text(
                              widget.emptyText,
                              style: TextStyle(color: p.contentMuted),
                            ),
                          )
                        : RefreshIndicator(
                            onRefresh: () => _load(append: false),
                            child: NotificationListener<ScrollNotification>(
                              onNotification: (n) {
                                if (n.metrics.pixels >=
                                    n.metrics.maxScrollExtent - 350) {
                                  _load(append: true);
                                }
                                return false;
                              },
                              child: widget.bodyBuilder(
                                context,
                                _items,
                                _loadingMore,
                              ),
                            ),
                          ),
          ),
        ],
      ),
    );
  }
}
