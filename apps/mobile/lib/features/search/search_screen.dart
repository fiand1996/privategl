import 'dart:async';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/bulk_action_sheets.dart';
import '../../common/widgets/grouped_media_timeline.dart';
import '../../common/widgets/media_selection_bar.dart';
import '../../core/models/enums.dart';
import '../../core/models/explore_models.dart';
import '../../core/models/media_models.dart';
import '../../core/models/search_models.dart';
import '../../core/network/api_client.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../../core/utils/timeline_group_utils.dart';
import '../spaces/space_provider.dart';
import '../timeline/timeline_provider.dart';
import 'search_filter_state.dart';
import 'search_session_provider.dart';
import 'widgets/search_filter_sheets.dart';

class SearchPage extends StatefulWidget {
  const SearchPage({super.key, this.initialFilters});

  final SearchFilterState? initialFilters;

  @override
  State<SearchPage> createState() => _SearchPageState();
}

class _SearchPageState extends State<SearchPage> {
  final _screenKey = GlobalKey<SearchScreenState>();
  bool _selecting = false;

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_selecting,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (_selecting) {
          _screenKey.currentState?.clearSelection();
        }
      },
      child: Scaffold(
        appBar: AppBar(title: const Text('Search')),
        body: SearchScreen(
          key: _screenKey,
          initialFilters: widget.initialFilters,
          onSelectionModeChanged: (selecting) {
            if (mounted && selecting != _selecting) {
              setState(() => _selecting = selecting);
            }
          },
        ),
      ),
    );
  }
}

class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({
    super.key,
    this.initialFilters,
    this.onSelectionModeChanged,
  });

  final SearchFilterState? initialFilters;
  final ValueChanged<bool>? onSelectionModeChanged;

  @override
  ConsumerState<SearchScreen> createState() => SearchScreenState();
}

class SearchScreenState extends ConsumerState<SearchScreen> {
  final _queryCtrl = TextEditingController();
  late final ScrollController _resultsScrollCtrl;
  Timer? _debounce;
  int _requestSeq = 0;

  late SearchFilterState _filters;
  String? _lastSpaceId;
  bool _initialLoadDispatched = false;
  int _metaSeq = 0;

  bool get _persistSession => widget.initialFilters == null;

  // Metadata for discovery & cascading filters
  ExploreHighlightsResponse? _highlights;
  List<PlaceSummary> _places = const [];
  List<PersonSummaryRecord> _people = const [];
  MediaGearFilterOptionsResponse _gearOptions =
      const MediaGearFilterOptionsResponse();
  MediaLocationFilterOptionsResponse _locationOptions =
      const MediaLocationFilterOptionsResponse();
  MlEngineStatusResponse? _mlStatus;

  // Results & pagination
  List<MediaTimelineGroup> _groups = const [];
  int _totalItems = 0;
  String? _cursor;
  bool _hasMore = false;
  bool _searching = false;
  bool _loadingMore = false;
  String? _error;

  // Selection
  bool _selectionMode = false;
  bool _bulkBusy = false;
  final Set<String> _selectedIds = {};

  @override
  void initState() {
    super.initState();
    final spaceState = ref.read(spaceProvider);
    final initialSpaceId = spaceState.activeSpace?.id;
    final session = _persistSession ? ref.read(searchSessionProvider) : null;
    final canRestoreSession = session != null && session.spaceId == initialSpaceId;

    if (canRestoreSession) {
      _filters = session.filters;
      _groups = session.groups;
      _totalItems = session.totalItems;
      _cursor = session.nextCursor;
      _hasMore = session.hasMore;
      if (session.hasMetadata) {
        _highlights = session.highlights;
        _places = session.places;
        _people = session.people;
        _gearOptions = session.gearOptions;
        _locationOptions = session.locationOptions;
        _mlStatus = session.mlStatus;
      }
      _resultsScrollCtrl = ScrollController(
        initialScrollOffset: _groups.isNotEmpty ? session.scrollOffset : 0.0,
      );
    } else {
      _filters = widget.initialFilters ?? const SearchFilterState();
      _resultsScrollCtrl = ScrollController();
    }
    _resultsScrollCtrl.addListener(_onResultsScroll);

    _queryCtrl.text = _filters.query;
    if (initialSpaceId != null) {
      _lastSpaceId = initialSpaceId;
      _initialLoadDispatched = true;
      Future.microtask(_loadInitialForSpace);
    } else if (!spaceState.loading) {
      _initialLoadDispatched = true;
      Future.microtask(_loadInitialForSpace);
    }
  }

  void _onResultsScroll() {
    if (!_persistSession || !_resultsScrollCtrl.hasClients) return;
    ref
        .read(searchSessionProvider.notifier)
        .saveScrollOffset(_resultsScrollCtrl.offset);
  }

  Future<void> _loadInitialForSpace() async {
    final session = _persistSession ? ref.read(searchSessionProvider) : null;
    final hasCachedMeta = session != null &&
        session.spaceId == _lastSpaceId &&
        session.hasMetadata &&
        !session.dirty;
    if (!hasCachedMeta) {
      await _loadMetadata();
    }
    if (!mounted) return;
    if (_filters.hasAnyCriteria) {
      final hasCachedResults = session != null &&
          session.spaceId == _lastSpaceId &&
          _groups.isNotEmpty;
      if (!hasCachedResults) {
        await _runSearch();
      } else if (session.dirty) {
        await _runSearch(silent: true);
      }
    }
  }

  @override
  void dispose() {
    _onResultsScroll();
    _debounce?.cancel();
    _resultsScrollCtrl.removeListener(_onResultsScroll);
    _resultsScrollCtrl.dispose();
    _queryCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadMetadata() async {
    final seq = ++_metaSeq;
    final api = ref.read(apiClientProvider);
    await api.ensureFreshSession();
    final results = await Future.wait([
      api.getExploreHighlights().catchError((_) => const ExploreHighlightsResponse(
            totalPhotos: 0,
            totalVideos: 0,
            totalFavorites: 0,
            totalAlbums: 0,
            topics: [],
          )),
      api
          .listPlaces(page: 1, limit: 6)
          .then((r) => r.items)
          .catchError((_) => const <PlaceSummary>[]),
      api
          .listPeople(limit: 80)
          .then((r) => r.items)
          .catchError((_) => const <PersonSummaryRecord>[]),
      api
          .getGearFilterOptions()
          .catchError((_) => const MediaGearFilterOptionsResponse()),
      api
          .getLocationFilterOptions()
          .catchError((_) => const MediaLocationFilterOptionsResponse()),
      api.getMlStatus().then<MlEngineStatusResponse?>((s) => s).catchError((_) => null),
    ]);
    if (!mounted || seq != _metaSeq) return;
    setState(() {
      _highlights = results[0] as ExploreHighlightsResponse;
      _places = results[1] as List<PlaceSummary>;
      _people = results[2] as List<PersonSummaryRecord>;
      _gearOptions = results[3] as MediaGearFilterOptionsResponse;
      _locationOptions = results[4] as MediaLocationFilterOptionsResponse;
      _mlStatus = results[5] as MlEngineStatusResponse?;
    });
    if (_persistSession) {
      ref.read(searchSessionProvider.notifier).saveMetadata(
            spaceId: _lastSpaceId,
            highlights: _highlights!,
            places: _places,
            people: _people,
            gearOptions: _gearOptions,
            locationOptions: _locationOptions,
            mlStatus: _mlStatus,
          );
    }
  }

  void _syncSessionResults() {
    if (!_persistSession) return;
    final offset =
        _resultsScrollCtrl.hasClients ? _resultsScrollCtrl.offset : 0.0;
    ref.read(searchSessionProvider.notifier).saveResults(
          spaceId: _lastSpaceId,
          filters: _filters,
          groups: _groups,
          totalItems: _totalItems,
          nextCursor: _cursor,
          hasMore: _hasMore,
          scrollOffset: offset,
        );
  }

  void _applyFilters(
    SearchFilterState next, {
    bool runImmediately = true,
  }) {
    setState(() {
      _filters = next;
      if (_queryCtrl.text != next.query) {
        _queryCtrl.text = next.query;
        _queryCtrl.selection =
            TextSelection.collapsed(offset: next.query.length);
      }
      if (!next.hasAnyCriteria) {
        _groups = const [];
        _totalItems = 0;
        _cursor = null;
        _hasMore = false;
        _error = null;
        _selectionMode = false;
        _selectedIds.clear();
      }
    });
    widget.onSelectionModeChanged?.call(_selectionMode);
    if (!next.hasAnyCriteria && _persistSession) {
      ref.read(searchSessionProvider.notifier).clearCriteria();
    }
    if (next.hasAnyCriteria && runImmediately) {
      _runSearch();
    }
  }

  void _onQueryChanged(String value) {
    _debounce?.cancel();
    setState(() {});
    _debounce = Timer(const Duration(milliseconds: 260), () {
      _applyFilters(_filters.copyWith(query: value));
    });
  }

  void _resetAllFilters() {
    _debounce?.cancel();
    _queryCtrl.clear();
    _applyFilters(const SearchFilterState(), runImmediately: false);
  }

  Future<void> _runSearch({bool append = false, bool silent = false}) async {
    if (!_filters.hasAnyCriteria) return;

    final reqId = append ? _requestSeq : ++_requestSeq;
    if (append) {
      if (_loadingMore || !_hasMore || _cursor == null) return;
      setState(() => _loadingMore = true);
    } else if (!silent || _groups.isEmpty) {
      setState(() {
        _searching = true;
        _error = null;
        _selectionMode = false;
        _selectedIds.clear();
      });
      widget.onSelectionModeChanged?.call(false);
    }

    try {
      final range = _filters.resolveDateRange();
      final res = await ref.read(apiClientProvider).getTimeline(
            cursor: append ? _cursor : null,
            limit: 60,
            view: _filters.libraryScope,
            search: _filters.query.trim().isEmpty ? null : _filters.query.trim(),
            searchType: _filters.query.trim().isEmpty
                ? null
                : _filters.searchType,
            similarToId: _filters.similarToId.isEmpty
                ? null
                : _filters.similarToId,
            favoriteOnly: _filters.favoriteOnly ? true : null,
            hasOcr: _filters.hasOcr ? true : null,
            mediaType: _filters.mediaType,
            personIds: _filters.personIds.isEmpty ? null : _filters.personIds,
            dateFrom: range.dateFrom,
            dateTo: range.dateTo,
            locationCountry: _filters.locationCountry.isEmpty
                ? null
                : _filters.locationCountry,
            locationState: _filters.locationState.isEmpty
                ? null
                : _filters.locationState,
            locationCity: _filters.locationCity.isEmpty
                ? null
                : _filters.locationCity,
            cameraMake: _filters.cameraMake.isEmpty ? null : _filters.cameraMake,
            cameraModel: _filters.cameraModel.isEmpty
                ? null
                : _filters.cameraModel,
            lensModel: _filters.lensModel.isEmpty ? null : _filters.lensModel,
          );
      if (!mounted || reqId != _requestSeq) return;
      setState(() {
        _groups =
            append ? mergeTimelineGroups(_groups, res.groups) : res.groups;
        _cursor = res.nextCursor;
        _hasMore = res.hasMore;
        if (!append || res.totalItems >= 0) {
          _totalItems = res.totalItems;
        }
        _searching = false;
        _loadingMore = false;
      });
      _syncSessionResults();
    } catch (e) {
      if (!mounted || reqId != _requestSeq) return;
      setState(() {
        _searching = false;
        _loadingMore = false;
        if (!append) _error = e.toString();
      });
    }
  }

  List<MediaItemRecord> get _loadedItems =>
      _groups.expand((g) => g.items).toList(growable: false);

  void _toggleSelect(MediaItemRecord item) {
    setState(() {
      if (!_selectionMode) _selectionMode = true;
      if (_selectedIds.contains(item.id)) {
        _selectedIds.remove(item.id);
        if (_selectedIds.isEmpty) _selectionMode = false;
      } else {
        _selectedIds.add(item.id);
      }
    });
    widget.onSelectionModeChanged?.call(_selectionMode);
  }

  void _enterSelectionWith(MediaItemRecord item) {
    HapticFeedback.selectionClick();
    setState(() {
      _selectionMode = true;
      _selectedIds.add(item.id);
    });
    widget.onSelectionModeChanged?.call(true);
  }

  void clearSelection() {
    setState(() {
      _selectionMode = false;
      _selectedIds.clear();
    });
    widget.onSelectionModeChanged?.call(false);
  }

  void _selectAllLoaded() {
    final loaded = _loadedItems;
    if (loaded.isEmpty) return;
    setState(() {
      _selectionMode = true;
      _selectedIds
        ..clear()
        ..addAll(loaded.map((e) => e.id));
    });
    widget.onSelectionModeChanged?.call(true);
  }

  Future<void> _saveAsSmartAlbum() async {
    try {
      final created = await showSaveSmartAlbumFromSearchDialog(
        context,
        api: ref.read(apiClientProvider),
        filters: _filters,
      );
      if (created != null && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Saved Smart Album "${created.name}"')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _runBulkUpdate({
    bool? isFavorite,
    int? rating,
    bool? isArchived,
    bool? isTrashed,
    bool removeFromList = false,
    String? message,
  }) async {
    final selected =
        _loadedItems.where((e) => _selectedIds.contains(e.id)).toList();
    if (selected.isEmpty || _bulkBusy) return;
    final ids = selected.map((e) => e.id).toList();
    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).bulkUpdateMedia(
            ids: ids,
            isFavorite: isFavorite,
            rating: rating,
            isArchived: isArchived,
            isTrashed: isTrashed,
          );
      if (!mounted) return;
      setState(() {
        if (removeFromList) {
          for (final id in ids) {
            _groups = removeTimelineItemFromGroups(_groups, id);
            if (_totalItems > 0) _totalItems--;
            if (isArchived == true || isTrashed == true) {
              ref.read(timelineProvider.notifier).removeItem(id);
            }
          }
          if (isArchived == false || isTrashed == false) {
            ref.read(timelineProvider.notifier).loadInitial(silent: true);
          }
        } else {
          for (final item in selected) {
            final updated = item.copyWith(
              isFavorite: isFavorite ?? item.isFavorite,
              rating: rating ?? item.rating,
            );
            _groups = patchTimelineGroups(
              _groups,
              updated,
              shouldRemove: (_) =>
                  _filters.favoriteOnly && !updated.isFavorite,
            );
            ref.read(timelineProvider.notifier).patchItem(updated);
          }
        }
        clearSelection();
      });
      _syncSessionResults();
      if (message != null && mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(message)));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _bulkDeleteForever() async {
    if (_selectedIds.isEmpty || _bulkBusy) return;
    final ids = _selectedIds.toList();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Delete ${ids.length} item(s) forever?'),
        content: const Text(
          'Selected files will be permanently deleted from disk. This cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete Forever'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).deleteMediaPermanently(ids);
      if (!mounted) return;
      setState(() {
        for (final id in ids) {
          _groups = removeTimelineItemFromGroups(_groups, id);
          if (_totalItems > 0) _totalItems--;
        }
        clearSelection();
      });
      _syncSessionResults();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _openTypeSheet() async {
    final picked = await showSearchTypeSheet(
      context,
      current: _filters.searchType,
      mlStatus: _mlStatus,
    );
    if (picked == null || !mounted) return;
    _applyFilters(
      _filters.copyWith(searchType: picked),
      runImmediately: _filters.query.trim().isNotEmpty,
    );
  }

  Future<void> _openPlaceSheet() async {
    final next = await showSearchPlaceSheet(
      context,
      current: _filters,
      options: _locationOptions,
    );
    if (next == null || !mounted) return;
    _applyFilters(next);
  }

  Future<void> _openPeopleSheet() async {
    final picked = await showSearchPeopleSheet(
      context,
      api: ref.read(apiClientProvider),
      people: _people,
      selectedPersonIds: _filters.personIds,
    );
    if (picked == null || !mounted) return;
    _applyFilters(_filters.copyWith(personIds: picked));
  }

  Future<void> _openDateSheet() async {
    final next = await showSearchDateSheet(context, current: _filters);
    if (next == null || !mounted) return;
    _applyFilters(next);
  }

  Future<void> _openMediaSheet() async {
    final next = await showSearchMediaTypeSheet(context, current: _filters);
    if (next == null || !mounted) return;
    _applyFilters(next);
  }

  Future<void> _openAdvancedSheet() async {
    final next = await showSearchAdvancedSheet(
      context,
      current: _filters,
      gearOptions: _gearOptions,
    );
    if (next == null || !mounted) return;
    _applyFilters(next);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);
    final spaceState = ref.watch(spaceProvider);
    final activeSpace = spaceState.activeSpace;
    if (activeSpace != null && activeSpace.id != _lastSpaceId) {
      _lastSpaceId = activeSpace.id;
      _initialLoadDispatched = true;
      Future.microtask(_loadInitialForSpace);
    } else if (!_initialLoadDispatched && !spaceState.loading) {
      _initialLoadDispatched = true;
      Future.microtask(_loadInitialForSpace);
    }
    final role = activeSpace?.role;
    final isOwner = role == SpaceRole.owner;
    final canEdit = role != null && role != SpaceRole.viewer;

    final loaded = _loadedItems;
    final selectedItems =
        loaded.where((e) => _selectedIds.contains(e.id)).toList();

    final placeLabel = _filters.locationCity.isNotEmpty
        ? _filters.locationCity
        : _filters.locationState.isNotEmpty
            ? _filters.locationState
            : _filters.locationCountry.isNotEmpty
                ? _filters.locationCountry
                : 'Place';

    final String peopleLabel;
    if (_filters.personIds.isEmpty) {
      peopleLabel = 'People';
    } else if (_filters.personIds.length == 1) {
      final found = _people
          .where((person) => person.id == _filters.personIds.first)
          .firstOrNull;
      peopleLabel = found?.name ?? '1 Person';
    } else {
      peopleLabel = '${_filters.personIds.length} People';
    }

    final dateLabel = switch (_filters.datePreset) {
      SearchDatePreset.custom =>
        (_filters.customFrom.isNotEmpty || _filters.customTo.isNotEmpty)
            ? '${_filters.customFrom.isEmpty ? '...' : _filters.customFrom} – ${_filters.customTo.isEmpty ? '...' : _filters.customTo}'
            : 'Custom Date',
      _ => _filters.datePreset.label,
    };

    final mediaLabel = switch (_filters.mediaType) {
      MediaType.photo => 'Photos',
      MediaType.video => 'Videos',
      null => 'Media',
    };

    final advCount = _filters.advancedActiveCount;
    final selectionScope = switch (_filters.libraryScope) {
      MediaTimelineView.archive => MediaSelectionScope.archive,
      MediaTimelineView.trash => MediaSelectionScope.trash,
      MediaTimelineView.library => MediaSelectionScope.library,
    };

    return Stack(
      children: [
        Column(
          children: [
            // Search box
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
              child: TextField(
                controller: _queryCtrl,
                onChanged: _onQueryChanged,
                textInputAction: TextInputAction.search,
                onSubmitted: (val) =>
                    _applyFilters(_filters.copyWith(query: val)),
                decoration: InputDecoration(
                  isDense: true,
                  hintText: _filters.searchInputHint,
                  prefixIcon: const Icon(Icons.search, size: 20),
                  suffixIcon: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (_queryCtrl.text.isNotEmpty)
                        IconButton(
                          tooltip: 'Clear text',
                          icon: const Icon(Icons.close, size: 18),
                          onPressed: () {
                            _debounce?.cancel();
                            _queryCtrl.clear();
                            _applyFilters(_filters.copyWith(query: ''));
                          },
                        ),
                      IconButton(
                        tooltip: 'Search now',
                        icon: Icon(Icons.arrow_forward, color: p.accent),
                        onPressed: () => _applyFilters(
                          _filters.copyWith(query: _queryCtrl.text),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),

            // 6 Web-aligned Filter Pills + Reset
            SizedBox(
              height: 42,
              child: Row(
                children: [
                  Expanded(
                    child: ListView(
                      scrollDirection: Axis.horizontal,
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      children: [
                        _SearchPill(
                          icon: searchTypeIcon(_filters.searchType),
                          label: _filters.searchType == MediaSearchType.context
                              ? 'Search Type'
                              : _filters.searchType.label,
                          active: _filters.searchType != MediaSearchType.context,
                          onTap: _openTypeSheet,
                        ),
                        const SizedBox(width: 8),
                        _SearchPill(
                          icon: Icons.location_on_outlined,
                          label: placeLabel,
                          active: _filters.placeActive,
                          onTap: _openPlaceSheet,
                        ),
                        const SizedBox(width: 8),
                        _SearchPill(
                          icon: Icons.people_outline,
                          label: peopleLabel,
                          active: _filters.personIds.isNotEmpty,
                          onTap: _openPeopleSheet,
                        ),
                        const SizedBox(width: 8),
                        _SearchPill(
                          icon: Icons.calendar_today_outlined,
                          label: dateLabel,
                          active: _filters.datePreset != SearchDatePreset.all,
                          onTap: _openDateSheet,
                        ),
                        const SizedBox(width: 8),
                        _SearchPill(
                          icon: _filters.mediaType == MediaType.video
                              ? Icons.videocam_outlined
                              : _filters.mediaType == MediaType.photo
                                  ? Icons.photo_outlined
                                  : Icons.perm_media_outlined,
                          label: mediaLabel,
                          active: _filters.mediaType != null,
                          onTap: _openMediaSheet,
                        ),
                        const SizedBox(width: 8),
                        _SearchPill(
                          icon: Icons.tune_rounded,
                          label: advCount > 0 ? 'More ($advCount)' : 'More',
                          active: advCount > 0,
                          onTap: _openAdvancedSheet,
                        ),
                      ],
                    ),
                  ),
                  if (_filters.hasAnyCriteria)
                    Padding(
                      padding: const EdgeInsets.only(right: 12, left: 4),
                      child: _SearchPill(
                        icon: Icons.restart_alt,
                        label: 'Reset',
                        active: false,
                        dangerTint: true,
                        onTap: _resetAllFilters,
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 6),
            const Divider(height: 1),

            // Body: Discovery Landing vs Search Results
            Expanded(
              child: !_filters.hasAnyCriteria
                  ? _buildDiscoveryLanding(context, api)
                  : _searching && _groups.isEmpty
                      ? const Center(child: CircularProgressIndicator())
                      : _error != null && _groups.isEmpty
                          ? Center(
                              child: Padding(
                                padding: const EdgeInsets.all(24),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text(
                                      _error!,
                                      textAlign: TextAlign.center,
                                      style: TextStyle(color: p.danger),
                                    ),
                                    const SizedBox(height: 12),
                                    FilledButton(
                                      onPressed: _runSearch,
                                      child: const Text('Retry'),
                                    ),
                                  ],
                                ),
                              ),
                            )
                          : _groups.isEmpty
                              ? _buildEmptyResults(context, canEdit)
                              : Column(
                                  children: [
                                    if (_searching)
                                      LinearProgressIndicator(
                                        minHeight: 2,
                                        color: p.accent,
                                        backgroundColor:
                                            p.accent.withValues(alpha: 0.14),
                                      ),
                                    _buildResultsHeader(
                                      context,
                                      canEdit: canEdit,
                                      loadedCount: loaded.length,
                                      selectedCount: selectedItems.length,
                                    ),
                                    Expanded(
                                      child: AnimatedOpacity(
                                        opacity: _searching ? 0.6 : 1.0,
                                        duration:
                                            const Duration(milliseconds: 150),
                                        child: GroupedMediaTimeline(
                                        groups: _groups,
                                        controller: _resultsScrollCtrl,
                                        loadingMore: _loadingMore,
                                        selectionMode: _selectionMode,
                                        selectedIds: _selectedIds,
                                        onToggleSelect: _toggleSelect,
                                        onLongPressItem: _enterSelectionWith,
                                        bottomPadding:
                                            selectedItems.isNotEmpty ? 96 : 24,
                                        onLoadMore: () =>
                                            _runSearch(append: true),
                                        onRefresh: () =>
                                            _runSearch(silent: true),
                                        onItemUpdated: (updated) {
                                          final remove = updated.isTrashed ||
                                              (updated.isArchived &&
                                                  _filters.libraryScope ==
                                                      MediaTimelineView
                                                          .library) ||
                                              (_filters.favoriteOnly &&
                                                  !updated.isFavorite);
                                          setState(() {
                                            _groups = patchTimelineGroups(
                                              _groups,
                                              updated,
                                              shouldRemove: (_) => remove,
                                            );
                                            if (remove && _totalItems > 0) {
                                              _totalItems--;
                                            }
                                          });
                                          _syncSessionResults();
                                          ref
                                              .read(timelineProvider.notifier)
                                              .patchItem(updated);
                                        },
                                        onItemRemoved: (id) {
                                          setState(() {
                                            _groups =
                                                removeTimelineItemFromGroups(
                                              _groups,
                                              id,
                                            );
                                            if (_totalItems > 0) _totalItems--;
                                          });
                                          _syncSessionResults();
                                          ref
                                              .read(timelineProvider.notifier)
                                              .removeItem(id);
                                        },
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
            ),
          ],
        ),

        if (selectedItems.isNotEmpty)
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: MediaSelectionBar(
              selectedCount: selectedItems.length,
              totalLoadedCount: loaded.length,
              scope: selectionScope,
              busy: _bulkBusy,
              canEdit: canEdit,
              isOwner: isOwner,
              allSelectedAreFavorite: selectedItems.every((e) => e.isFavorite),
              onDeselect: clearSelection,
              onSelectAll: _selectAllLoaded,
              onFavorite: () => _runBulkUpdate(
                isFavorite: !selectedItems.every((e) => e.isFavorite),
              ),
              onRate: (r) => _runBulkUpdate(rating: r),
              onAddToAlbum: () async {
                final ok = await showAddToAlbumSheet(
                  context,
                  api,
                  _selectedIds.toList(),
                );
                if (ok && mounted) clearSelection();
              },
              onPeople: () async {
                final ok = await showBulkPeopleSheet(
                  context,
                  api,
                  _selectedIds.toList(),
                );
                if (ok && mounted) {
                  clearSelection();
                  await _runSearch();
                }
              },
              onTags: () async {
                final ok = await showBulkTagsSheet(
                  context,
                  api,
                  _selectedIds.toList(),
                );
                if (ok && mounted) {
                  clearSelection();
                  await _runSearch();
                }
              },
              onShare: () => shareSelectedMediaFiles(
                context,
                api,
                selectedItems,
                archivePrefix: 'search-results',
              ),
              onArchive: () => _runBulkUpdate(
                isArchived: true,
                removeFromList:
                    _filters.libraryScope == MediaTimelineView.library,
                message: 'Moved ${selectedItems.length} item(s) to Archive',
              ),
              onUnarchive: () => _runBulkUpdate(
                isArchived: false,
                removeFromList: true,
                message: 'Restored ${selectedItems.length} item(s) to Photos',
              ),
              onTrash: () => _runBulkUpdate(
                isTrashed: true,
                removeFromList: true,
                message: 'Moved ${selectedItems.length} item(s) to Trash',
              ),
              onRestore: () => _runBulkUpdate(
                isTrashed: false,
                removeFromList: true,
                message: 'Restored ${selectedItems.length} item(s) from Trash',
              ),
              onDeleteForever: _bulkDeleteForever,
            ),
          ),
      ],
    );
  }

  Widget _buildResultsHeader(
    BuildContext context, {
    required bool canEdit,
    required int loadedCount,
    required int selectedCount,
  }) {
    final p = context.palette;
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
      child: Row(
        children: [
          Expanded(
            child: Text(
              _totalItems > 0
                  ? 'Found $_totalItems item${_totalItems == 1 ? '' : 's'}'
                  : '$loadedCount item${loadedCount == 1 ? '' : 's'}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: p.contentSecondary,
              ),
            ),
          ),
          if (canEdit &&
              _filters.similarToId.isEmpty &&
              _filters.libraryScope != MediaTimelineView.trash)
            TextButton.icon(
              onPressed: _saveAsSmartAlbum,
              icon: const Icon(Icons.bookmark_add_outlined, size: 16),
              label: const Text('Save Smart'),
              style: TextButton.styleFrom(
                visualDensity: VisualDensity.compact,
                padding: const EdgeInsets.symmetric(horizontal: 8),
              ),
            ),
          if (_selectionMode && selectedCount < loadedCount)
            TextButton(
              onPressed: _selectAllLoaded,
              style: TextButton.styleFrom(
                visualDensity: VisualDensity.compact,
                padding: const EdgeInsets.symmetric(horizontal: 8),
              ),
              child: const Text('All'),
            ),
          if (loadedCount > 0)
            IconButton(
              tooltip: _selectionMode ? 'Cancel selection' : 'Select',
              visualDensity: VisualDensity.compact,
              icon: Icon(
                _selectionMode ? Icons.close : Icons.check_box_outlined,
                size: 18,
                color: _selectionMode ? p.accent : p.contentSecondary,
              ),
              onPressed: () {
                setState(() {
                  if (_selectionMode) {
                    _selectionMode = false;
                    _selectedIds.clear();
                  } else {
                    _selectionMode = true;
                  }
                });
              },
            ),
        ],
      ),
    );
  }

  Widget _buildEmptyResults(BuildContext context, bool canEdit) {
    final p = context.palette;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.search_off_outlined, size: 46, color: p.contentSubtle),
            const SizedBox(height: 12),
            Text(
              'No matching results',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w600,
                color: p.contentPrimary,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              'Try adjusting keywords, Search Type, or clearing active filters.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, color: p.contentMuted),
            ),
            const SizedBox(height: 16),
            Wrap(
              spacing: 10,
              runSpacing: 8,
              alignment: WrapAlignment.center,
              children: [
                FilledButton.tonal(
                  onPressed: _resetAllFilters,
                  child: const Text('Reset Filters'),
                ),
                if (canEdit &&
                    _filters.similarToId.isEmpty &&
                    _filters.libraryScope != MediaTimelineView.trash)
                  OutlinedButton.icon(
                    onPressed: _saveAsSmartAlbum,
                    icon: const Icon(Icons.bookmark_add_outlined, size: 16),
                    label: const Text('Save as Smart Album'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildDiscoveryLanding(BuildContext context, PrivateGlApiClient api) {
    final p = context.palette;
    final highlights = _highlights;
    final places = _places;
    final topPeople = _people;
    final models = _gearOptions.models;

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 28),
      children: [
        // Quick Filters section
        Row(
          children: [
            Icon(Icons.auto_awesome_outlined, size: 15, color: p.accent),
            const SizedBox(width: 6),
            Text(
              'QUICK FILTERS',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                letterSpacing: 0.7,
                color: p.contentSubtle,
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            _QuickFilterCard(
              icon: Icons.favorite,
              iconColor: p.danger,
              label: 'Favorites',
              count: highlights?.totalFavorites,
              onTap: () =>
                  _applyFilters(_filters.copyWith(favoriteOnly: true)),
            ),
            _QuickFilterCard(
              icon: Icons.videocam_outlined,
              iconColor: p.accent,
              label: 'Videos',
              count: highlights?.totalVideos,
              onTap: () => _applyFilters(
                _filters.copyWith(mediaType: MediaType.video),
              ),
            ),
            _QuickFilterCard(
              icon: Icons.photo_outlined,
              iconColor: p.accent,
              label: 'Photos',
              count: highlights?.totalPhotos,
              onTap: () => _applyFilters(
                _filters.copyWith(mediaType: MediaType.photo),
              ),
            ),
            _QuickFilterCard(
              icon: Icons.calendar_today_outlined,
              iconColor: p.accent,
              label: 'Last 30 Days',
              onTap: () => _applyFilters(
                _filters.copyWith(datePreset: SearchDatePreset.last30Days),
              ),
            ),
            _QuickFilterCard(
              icon: Icons.event_note_outlined,
              iconColor: p.accent,
              label: 'This Year',
              onTap: () => _applyFilters(
                _filters.copyWith(datePreset: SearchDatePreset.thisYear),
              ),
            ),
            _QuickFilterCard(
              icon: Icons.inventory_2_outlined,
              iconColor: p.contentMuted,
              label: 'Archive',
              onTap: () => _applyFilters(
                _filters.copyWith(libraryScope: MediaTimelineView.archive),
              ),
            ),
            if ((highlights?.totalWithOcr ?? 0) > 0)
              _QuickFilterCard(
                icon: Icons.document_scanner_outlined,
                iconColor: p.accent,
                label: 'Documents & Text',
                count: highlights?.totalWithOcr,
                onTap: () => _applyFilters(_filters.copyWith(hasOcr: true)),
              ),
          ],
        ),

        // Places discovery
        if (places.isNotEmpty) ...[
          const SizedBox(height: 24),
          Row(
            children: [
              Icon(Icons.location_on_outlined, size: 15, color: p.accent),
              const SizedBox(width: 6),
              Text(
                'PLACES',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.7,
                  color: p.contentSubtle,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          SizedBox(
            height: 146,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: places.length > 8 ? 8 : places.length,
              separatorBuilder: (_, _) => const SizedBox(width: 10),
              itemBuilder: (ctx, idx) {
                final place = places[idx];
                return SizedBox(
                  width: 138,
                  child: InkWell(
                    borderRadius: BorderRadius.circular(14),
                    onTap: () => _applyFilters(
                      _filters.copyWith(
                        locationCountry: place.country,
                        locationState: place.state ?? '',
                        locationCity: place.city,
                      ),
                    ),
                    child: Container(
                      decoration: BoxDecoration(
                        color: p.surface,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: p.borderDefault),
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Expanded(
                            child: Stack(
                              fit: StackFit.expand,
                              children: [
                                if (place.coverMediaId != null)
                                  CachedNetworkImage(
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
                                else
                                  Container(
                                    color: p.elevated,
                                    child: Icon(
                                      Icons.location_city_outlined,
                                      color: p.contentSubtle,
                                    ),
                                  ),
                                Positioned(
                                  right: 6,
                                  top: 6,
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 7,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: p.canvas.withValues(alpha: 0.8),
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Text(
                                      '${place.count}',
                                      style: TextStyle(
                                        fontSize: 10,
                                        fontWeight: FontWeight.w700,
                                        color: p.contentPrimary,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Padding(
                            padding: const EdgeInsets.all(8),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  place.city,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: p.contentPrimary,
                                  ),
                                ),
                                Text(
                                  place.country,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 10,
                                    color: p.contentMuted,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ],

        // People discovery
        if (topPeople.isNotEmpty) ...[
          const SizedBox(height: 24),
          Row(
            children: [
              Icon(Icons.people_outline, size: 15, color: p.accent),
              const SizedBox(width: 6),
              Text(
                'PEOPLE',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.7,
                  color: p.contentSubtle,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          SizedBox(
            height: 108,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: topPeople.length > 12 ? 12 : topPeople.length,
              separatorBuilder: (_, _) => const SizedBox(width: 10),
              itemBuilder: (ctx, idx) {
                final person = topPeople[idx];
                return SizedBox(
                  width: 82,
                  child: InkWell(
                    borderRadius: BorderRadius.circular(14),
                    onTap: () => _applyFilters(
                      _filters.copyWith(personIds: [person.id]),
                    ),
                    child: Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: p.surface,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: p.borderDefault),
                      ),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          CircleAvatar(
                            radius: 22,
                            backgroundColor: p.muted,
                            backgroundImage: person.thumbnailMediaId != null
                                ? CachedNetworkImageProvider(
                                    api.buildPersonAvatarUrl(
                                      person.id,
                                      cacheKey: person.representativeFaceId ??
                                          person.updatedAt,
                                    ),
                                    cacheKey: api.buildPersonAvatarCacheKey(
                                      person.id,
                                      cacheKey: person.representativeFaceId ??
                                          person.updatedAt,
                                    ),
                                    headers: api.authHeaders,
                                  )
                                : null,
                            child: person.thumbnailMediaId == null
                                ? Icon(
                                    Icons.person_outline,
                                    color: p.contentSubtle,
                                  )
                                : null,
                          ),
                          const SizedBox(height: 6),
                          Text(
                            person.name ?? 'Unnamed',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: p.contentPrimary,
                            ),
                          ),
                          Text(
                            '${person.mediaCount}',
                            style: TextStyle(
                              fontSize: 10,
                              color: p.contentMuted,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ],

        // Cameras discovery
        if (models.isNotEmpty) ...[
          const SizedBox(height: 24),
          Row(
            children: [
              Icon(Icons.camera_alt_outlined, size: 15, color: p.accent),
              const SizedBox(width: 6),
              Text(
                'CAMERAS',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.7,
                  color: p.contentSubtle,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: models
                .take(10)
                .map(
                  (model) => _QuickFilterCard(
                    icon: Icons.camera_alt_outlined,
                    iconColor: p.accent,
                    label: model,
                    onTap: () => _applyFilters(
                      _filters.copyWith(cameraModel: model),
                    ),
                  ),
                )
                .toList(),
          ),
        ],
      ],
    );
  }
}

class _SearchPill extends StatelessWidget {
  const _SearchPill({
    required this.icon,
    required this.label,
    required this.active,
    this.dangerTint = false,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool active;
  final bool dangerTint;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final tint = dangerTint ? p.danger : p.accent;
    final bg = active
        ? tint.withValues(alpha: 0.16)
        : dangerTint
            ? p.danger.withValues(alpha: 0.1)
            : p.surface;
    final border = active
        ? tint.withValues(alpha: 0.5)
        : dangerTint
            ? p.danger.withValues(alpha: 0.35)
            : p.borderDefault;
    final fg = (active || dangerTint) ? tint : p.contentSecondary;

    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: border),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 15, color: fg),
            const SizedBox(width: 5),
            Text(
              label,
              style: TextStyle(
                fontSize: 12,
                fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                color: fg,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _QuickFilterCard extends StatelessWidget {
  const _QuickFilterCard({
    required this.icon,
    required this.iconColor,
    required this.label,
    this.count,
    required this.onTap,
  });

  final IconData icon;
  final Color iconColor;
  final String label;
  final int? count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        decoration: BoxDecoration(
          color: p.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: p.borderDefault),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 15, color: iconColor),
            const SizedBox(width: 7),
            Text(
              label,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: p.contentPrimary,
              ),
            ),
            if (count != null) ...[
              const SizedBox(width: 5),
              Text(
                '($count)',
                style: TextStyle(
                  fontSize: 11,
                  color: p.contentMuted,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
