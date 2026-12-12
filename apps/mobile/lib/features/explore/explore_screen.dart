import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/enums.dart';
import '../../core/models/explore_models.dart';
import '../../core/models/media_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../collections/media_collection_screen.dart';
import '../map/map_screen.dart';
import '../spaces/space_provider.dart';
import 'duplicates_screen.dart';
import 'explore_people_screen.dart';
import 'explore_places_screen.dart';
import 'explore_provider.dart';
import 'explore_tags_screen.dart';
import 'explore_topic_screen.dart';
import 'moment_detail_screen.dart';
import 'person_detail_screen.dart';
import 'unassigned_faces_screen.dart';

class ExploreScreen extends ConsumerStatefulWidget {
  const ExploreScreen({super.key});

  @override
  ConsumerState<ExploreScreen> createState() => _ExploreScreenState();
}

class _ExploreScreenState extends ConsumerState<ExploreScreen> {
  ExploreHighlightsResponse? _highlights;
  List<MomentCoverSummary> _moments = const [];
  ExploreDuplicatesSummaryResponse? _duplicates;
  ExplorePeopleSummaryResponse? _people;
  List<PlaceSummary> _places = const [];
  int? _totalPlacesCount;
  GearStatsSummary _gear = const GearStatsSummary();
  List<TagRecord> _topTags = const [];
  int? _totalTagsCount;
  bool _loading = true;
  String? _error;
  String? _lastSpaceId;
  bool _initialLoadDispatched = false;
  int _loadSeq = 0;
  StreamSubscription<SseEvent>? _sseSub;
  Timer? _fullReloadTimer;
  Timer? _peopleReloadTimer;
  Timer? _tagsReloadTimer;

  @override
  void initState() {
    super.initState();
    _sseSub = ref.read(sseProvider.notifier).events.listen((evt) {
      if (!mounted) return;
      final activeSpaceId = ref.read(spaceProvider).activeSpace?.id;
      if (evt.spaceId != null &&
          activeSpaceId != null &&
          evt.spaceId != activeSpaceId) {
        return;
      }
      if (evt.event == SseEventType.peopleUpdated) {
        _peopleReloadTimer?.cancel();
        _peopleReloadTimer = Timer(const Duration(milliseconds: 1200), () {
          if (!mounted) return;
          unawaited(_loadPeopleOnly());
        });
        return;
      }
      if (evt.event == SseEventType.tagUpdated) {
        _tagsReloadTimer?.cancel();
        _tagsReloadTimer = Timer(const Duration(milliseconds: 1200), () {
          if (!mounted) return;
          unawaited(_loadTagsOnly());
        });
        return;
      }
      final fullReload = evt.event == SseEventType.mediaUpdated ||
          evt.event == SseEventType.mediaDeleted ||
          evt.event == SseEventType.scanCompleted;
      if (!fullReload) return;
      _fullReloadTimer?.cancel();
      _fullReloadTimer = Timer(const Duration(milliseconds: 500), () {
        if (!mounted) return;
        _load(silent: true);
      });
    });
    final spaceState = ref.read(spaceProvider);
    final initialSpaceId = spaceState.activeSpace?.id;
    final cached = ref.read(exploreSessionProvider);
    if (cached.spaceId == initialSpaceId && cached.hasAnyData) {
      _applySessionSnapshot(cached);
      _loading = false;
    }
    if (initialSpaceId != null) {
      _lastSpaceId = initialSpaceId;
      _initialLoadDispatched = true;
      final hasCached = cached.spaceId == initialSpaceId && cached.hasAnyData;
      Future.microtask(() => _load(silent: hasCached));
    } else if (!spaceState.loading) {
      _initialLoadDispatched = true;
      Future.microtask(_load);
    }
  }

  void _applySessionSnapshot(ExploreSessionState s) {
    _highlights = s.highlights;
    _moments = s.moments;
    _duplicates = s.duplicates;
    _people = s.people;
    _places = s.places;
    _totalPlacesCount = s.totalPlacesCount;
    _gear = s.gear;
    _topTags = s.topTags;
    _totalTagsCount = s.totalTagsCount;
  }

  void _syncSession(
    String? spaceId,
    ExploreSessionState Function(ExploreSessionState current) updater,
  ) {
    ref.read(exploreSessionProvider.notifier).updateForSpace(spaceId, updater);
  }

  @override
  void dispose() {
    _sseSub?.cancel();
    _fullReloadTimer?.cancel();
    _peopleReloadTimer?.cancel();
    _tagsReloadTimer?.cancel();
    super.dispose();
  }

  Future<void> _loadPeopleOnly() async {
    final spaceId = _lastSpaceId;
    try {
      final api = ref.read(apiClientProvider);
      await api.ensureFreshSession();
      final res = await api.getExplorePeopleSummary();
      if (!mounted || spaceId != _lastSpaceId) return;
      setState(() {
        _people = res;
      });
      _syncSession(spaceId, (s) => s.copyWith(people: res));
    } catch (_) {
      // silent background refresh
    }
  }

  Future<void> _loadTagsOnly() async {
    final spaceId = _lastSpaceId;
    try {
      final api = ref.read(apiClientProvider);
      await api.ensureFreshSession();
      final res = await api.listTags(page: 1, limit: 20);
      if (!mounted || spaceId != _lastSpaceId) return;
      setState(() {
        _topTags = res.items;
        _totalTagsCount = res.total;
      });
      _syncSession(
        spaceId,
        (s) => s.copyWith(topTags: res.items, totalTagsCount: res.total),
      );
    } catch (_) {
      // silent background refresh
    }
  }

  Future<void> _load({bool silent = false}) async {
    final seq = ++_loadSeq;
    final spaceId = _lastSpaceId;
    if (!silent && _highlights == null) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final api = ref.read(apiClientProvider);
      await api.ensureFreshSession();
      if (!mounted || seq != _loadSeq) return;

      // Wave 1 (above-the-fold): dispatch highlights FIRST so fast/critical
      // sections render immediately without waiting behind below-the-fold gear/tags.
      final highlightsTask = api.getExploreHighlights();

      final duplicatesTask = api.getExploreDuplicatesSummary().then(
        (res) {
          if (!mounted || seq != _loadSeq) return;
          setState(() {
            _duplicates = res;
          });
          _syncSession(spaceId, (s) => s.copyWith(duplicates: res));
        },
        onError: (_) {},
      );

      final peopleTask = api.getExplorePeopleSummary().then(
        (res) {
          if (!mounted || seq != _loadSeq) return;
          setState(() {
            _people = res;
          });
          _syncSession(spaceId, (s) => s.copyWith(people: res));
        },
        onError: (_) {},
      );

      final placesTask = api.listPlaces(page: 1, limit: 12).then(
        (res) {
          if (!mounted || seq != _loadSeq) return;
          setState(() {
            _places = res.items;
            _totalPlacesCount = res.total;
          });
          _syncSession(
            spaceId,
            (s) => s.copyWith(places: res.items, totalPlacesCount: res.total),
          );
        },
        onError: (_) {},
      );

      final momentsTask = api.listMoments().then(
        (res) {
          if (!mounted || seq != _loadSeq) return;
          setState(() {
            _moments = res.moments;
          });
          _syncSession(spaceId, (s) => s.copyWith(moments: res.moments));
        },
        onError: (_) {},
      );

      final highlights = await highlightsTask;
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _highlights = highlights;
        _loading = false;
        _error = null;
      });
      _syncSession(spaceId, (s) => s.copyWith(highlights: highlights));

      // Wave 2 (below-the-fold): dispatch gear & tags after highlights resolves
      // so they never stall above-the-fold rendering on cold servers or mobile links.
      final gearTask = api.getExploreGear().then(
        (res) {
          if (!mounted || seq != _loadSeq) return;
          setState(() {
            _gear = res;
          });
          _syncSession(spaceId, (s) => s.copyWith(gear: res));
        },
        onError: (_) {},
      );

      final tagsTask = api.listTags(page: 1, limit: 20).then(
        (res) {
          if (!mounted || seq != _loadSeq) return;
          setState(() {
            _topTags = res.items;
            _totalTagsCount = res.total;
          });
          _syncSession(
            spaceId,
            (s) => s.copyWith(topTags: res.items, totalTagsCount: res.total),
          );
        },
        onError: (_) {},
      );

      if (silent) {
        await Future.wait([
          duplicatesTask,
          peopleTask,
          placesTask,
          momentsTask,
          gearTask,
          tagsTask,
        ]);
      } else {
        unawaited(duplicatesTask);
        unawaited(peopleTask);
        unawaited(placesTask);
        unawaited(momentsTask);
        unawaited(gearTask);
        unawaited(tagsTask);
      }
    } catch (e) {
      if (!mounted || seq != _loadSeq) return;
      if (_highlights != null && silent) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
        return;
      }
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _dismissMoment(MomentCoverSummary moment) async {
    final spaceId = _lastSpaceId;
    try {
      await ref.read(apiClientProvider).dismissMoment(moment.id);
      if (!mounted) return;
      final nextMoments = _moments.where((m) => m.id != moment.id).toList();
      setState(() {
        _moments = nextMoments;
      });
      _syncSession(spaceId, (s) => s.copyWith(moments: nextMoments));
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  IconData _topicIcon(MediaTopic topic) {
    switch (topic) {
      case MediaTopic.sphere360:
        return Icons.explore_outlined;
      case MediaTopic.panoramas:
        return Icons.panorama_wide_angle_outlined;
      case MediaTopic.raw:
        return Icons.camera_outlined;
      case MediaTopic.vertical:
      case MediaTopic.portraits:
        return Icons.stay_current_portrait_outlined;
      case MediaTopic.geotagged:
        return Icons.location_on_outlined;
      case MediaTopic.longExposure:
        return Icons.timer_outlined;
      case MediaTopic.night:
        return Icons.dark_mode_outlined;
      case MediaTopic.videos:
        return Icons.videocam_outlined;
    }
  }

  double? _parseLeadingDouble(String raw, {String? prefix, String? suffix}) {
    var clean = raw.trim();
    if (prefix != null && clean.toLowerCase().startsWith(prefix.toLowerCase())) {
      clean = clean.substring(prefix.length).trim();
    }
    if (suffix != null && clean.toLowerCase().endsWith(suffix.toLowerCase())) {
      clean = clean.substring(0, clean.length - suffix.length).trim();
    }
    return double.tryParse(clean);
  }

  int? _parseLeadingInt(String raw, {String? prefix}) {
    var clean = raw.trim();
    if (prefix != null && clean.toLowerCase().startsWith(prefix.toLowerCase())) {
      clean = clean.substring(prefix.length).trim();
    }
    return int.tryParse(clean);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);
    final spaceState = ref.watch(spaceProvider);
    final activeSpaceId = spaceState.activeSpace?.id;
    if (activeSpaceId != null && activeSpaceId != _lastSpaceId) {
      _lastSpaceId = activeSpaceId;
      _initialLoadDispatched = true;
      final cached = ref.read(exploreSessionProvider);
      if (cached.spaceId == activeSpaceId && cached.hasAnyData) {
        _applySessionSnapshot(cached);
        _error = null;
        _loading = false;
        Future.microtask(() => _load(silent: true));
      } else {
        _highlights = null;
        _moments = const [];
        _duplicates = null;
        _people = null;
        _places = const [];
        _totalPlacesCount = null;
        _gear = const GearStatsSummary();
        _topTags = const [];
        _totalTagsCount = null;
        _error = null;
        _loading = true;
        Future.microtask(_load);
      }
    } else if (!_initialLoadDispatched && !spaceState.loading) {
      _initialLoadDispatched = true;
      Future.microtask(_load);
    }

    final highlights = _highlights;
    if (_error != null && highlights == null && !_loading) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              _error ?? 'Failed to load Explore',
              style: TextStyle(color: p.danger),
            ),
            const SizedBox(height: 12),
            FilledButton(onPressed: _load, child: const Text('Retry')),
          ],
        ),
      );
    }

    final duplicates = _duplicates;
    final topPeople = _people?.topPeople ?? const <PersonSummaryRecord>[];
    final totalPeopleCount = _people?.totalPeopleCount ?? topPeople.length;
    final unassignedFacesCount = _people?.unassignedFacesCount ?? 0;
    final visibleTopics = (highlights?.topics ?? const <SmartTopicSummary>[])
        .where((t) => t.id != MediaTopic.videos && t.count > 0)
        .toList();

    return RefreshIndicator(
      onRefresh: () => _load(silent: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          // Zone 1: Quick Access Highlights (progressive skeleton while highlights loads)
          if (highlights == null) ...[
            const _ExploreSkeletonCard(height: 76),
            const SizedBox(height: 10),
            const _ExploreSkeletonCard(height: 76),
            const SizedBox(height: 10),
            const _ExploreSkeletonCard(height: 76),
          ] else ...[
            _HighlightCoverCard(
              title: 'Favorites',
              subtitle: '${highlights.totalFavorites} starred memories',
              icon: Icons.favorite,
              accentColor: p.danger,
              coverUrl: highlights.favoriteCoverId != null
                  ? api.buildThumbnailUrl(
                      highlights.favoriteCoverId!,
                      size: 'medium',
                    )
                  : null,
              coverCacheKey: highlights.favoriteCoverId != null
                  ? api.buildThumbnailCacheKey(
                      highlights.favoriteCoverId!,
                      size: 'medium',
                    )
                  : null,
              httpHeaders: api.authHeaders,
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const MediaCollectionScreen(
                      title: 'Favorites',
                      favoriteOnly: true,
                      emptyTitle: 'No favorites yet',
                      emptyIcon: Icons.favorite_outline,
                    ),
                  ),
                );
              },
            ),
            const SizedBox(height: 10),
            _HighlightCoverCard(
              title: 'Top Rated (5 Stars)',
              subtitle: '${highlights.fiveStarCount} master shots',
              icon: Icons.star,
              accentColor: p.warning,
              coverUrl: highlights.topRatedCoverId != null
                  ? api.buildThumbnailUrl(
                      highlights.topRatedCoverId!,
                      size: 'medium',
                    )
                  : null,
              coverCacheKey: highlights.topRatedCoverId != null
                  ? api.buildThumbnailCacheKey(
                      highlights.topRatedCoverId!,
                      size: 'medium',
                    )
                  : null,
              httpHeaders: api.authHeaders,
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const MediaCollectionScreen(
                      title: 'Top Rated (5 Stars)',
                      minRating: 5,
                      emptyTitle: 'No 5-star photos yet',
                      emptyIcon: Icons.star_outline,
                    ),
                  ),
                );
              },
            ),
            const SizedBox(height: 10),
            _HighlightCoverCard(
              title: 'Motion & Videos',
              subtitle: '${highlights.totalVideos} video recordings',
              icon: Icons.play_arrow_rounded,
              accentColor: p.accent,
              coverUrl: highlights.videoCoverId != null
                  ? api.buildThumbnailUrl(
                      highlights.videoCoverId!,
                      size: 'medium',
                    )
                  : null,
              coverCacheKey: highlights.videoCoverId != null
                  ? api.buildThumbnailCacheKey(
                      highlights.videoCoverId!,
                      size: 'medium',
                    )
                  : null,
              httpHeaders: api.authHeaders,
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const ExploreTopicScreen(
                      title: 'Motion & Videos',
                      topic: MediaTopic.videos,
                    ),
                  ),
                );
              },
            ),
          ],

          // Zone 2: Moments Carousel
          if (_moments.isNotEmpty) ...[
            const SizedBox(height: 24),
            _SectionHeader(
              icon: Icons.auto_awesome_outlined,
              title: 'Moments (${_moments.length})',
            ),
            const SizedBox(height: 10),
            SizedBox(
              height: 184,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _moments.length,
                separatorBuilder: (_, _) => const SizedBox(width: 10),
                itemBuilder: (ctx, idx) {
                  final m = _moments[idx];
                  final aspect = (m.coverAspectRatio ?? 1.2).clamp(0.8, 1.55);
                  final width = 184.0 * aspect;
                  return SizedBox(
                    width: width,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(16),
                      onTap: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => MomentDetailScreen(moment: m),
                          ),
                        );
                      },
                      child: Card(
                        clipBehavior: Clip.antiAlias,
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            CachedNetworkImage(
                              imageUrl: api.buildThumbnailUrl(
                                m.coverMediaId,
                                size: 'medium',
                              ),
                              cacheKey: api.buildThumbnailCacheKey(
                                m.coverMediaId,
                                size: 'medium',
                              ),
                              httpHeaders: api.authHeaders,
                              memCacheWidth: 640,
                              fit: BoxFit.cover,
                            ),
                            Container(
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  begin: Alignment.topCenter,
                                  end: Alignment.bottomCenter,
                                  colors: [
                                    Colors.black.withValues(alpha: 0.15),
                                    Colors.black.withValues(alpha: 0.8),
                                  ],
                                ),
                              ),
                            ),
                            Positioned(
                              top: 8,
                              left: 8,
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 3,
                                ),
                                decoration: BoxDecoration(
                                  color: Colors.black.withValues(alpha: 0.58),
                                  borderRadius: BorderRadius.circular(999),
                                ),
                                child: Text(
                                  m.kind.label,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 10,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ),
                            Positioned(
                              top: 4,
                              right: 4,
                              child: IconButton(
                                visualDensity: VisualDensity.compact,
                                tooltip: 'Dismiss moment',
                                icon: const Icon(
                                  Icons.close,
                                  size: 16,
                                  color: Colors.white70,
                                ),
                                onPressed: () => _dismissMoment(m),
                              ),
                            ),
                            Positioned(
                              left: 12,
                              right: 12,
                              bottom: 10,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    m.title,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    '${m.subtitle} · ${m.itemCount}',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      color: Colors.white70,
                                      fontSize: 11,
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

          // Duplicate Finder & Storage Cleanup Banner
          const SizedBox(height: 20),
          Card(
            child: InkWell(
              borderRadius: BorderRadius.circular(16),
              onTap: () async {
                await Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const DuplicatesScreen(),
                  ),
                );
                if (mounted) _load(silent: true);
              },
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        color: p.accent.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(
                        Icons.copy_all_outlined,
                        color: p.accent,
                        size: 20,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Duplicate Finder & Cleanup',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w700,
                              color: p.contentPrimary,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            (duplicates?.duplicateGroupsCount ?? 0) > 0
                                ? '${duplicates!.duplicateGroupsCount} group(s) · reclaim ${formatDuplicateBytes(duplicates.duplicateReclaimableBytes)}'
                                : 'Review exact duplicates and burst shots',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 11.5,
                              color: p.contentMuted,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Icon(Icons.chevron_right, color: p.contentSubtle),
                  ],
                ),
              ),
            ),
          ),

          // Zone 3: People & Faces
          if (topPeople.isNotEmpty || unassignedFacesCount > 0) ...[
            const SizedBox(height: 24),
            _SectionHeader(
              icon: Icons.person_outline,
              title: 'People & Faces ($totalPeopleCount)',
              trailing: TextButton(
                onPressed: () async {
                  await Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const ExplorePeopleScreen(),
                    ),
                  );
                  if (mounted) unawaited(_loadPeopleOnly());
                },
                child: const Text('View all'),
              ),
            ),
            if (unassignedFacesCount > 0) ...[
              const SizedBox(height: 6),
              Align(
                alignment: Alignment.centerLeft,
                child: ActionChip(
                  avatar: Icon(
                    Icons.person_search_outlined,
                    size: 16,
                    color: p.accent,
                  ),
                  label: Text(
                    'Review $unassignedFacesCount unassigned face(s)',
                  ),
                  onPressed: () async {
                    await Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const UnassignedFacesScreen(),
                      ),
                    );
                    if (mounted) unawaited(_loadPeopleOnly());
                  },
                ),
              ),
            ],
            if (topPeople.isNotEmpty) ...[
              const SizedBox(height: 10),
              SizedBox(
                height: 106,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: topPeople.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 12),
                  itemBuilder: (ctx, idx) {
                    final person = topPeople[idx];
                    final label = person.name ?? 'Unnamed';
                    return SizedBox(
                      width: 76,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: () async {
                          await Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) =>
                                  PersonDetailScreen(person: person),
                            ),
                          );
                          if (mounted) unawaited(_loadPeopleOnly());
                        },
                        child: Column(
                          children: [
                            CircleAvatar(
                              radius: 30,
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
                              '${person.mediaCount}',
                              style: TextStyle(
                                fontSize: 10,
                                color: p.contentMuted,
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
            ],
          ],

          // Zone 4: Formats & Metadata Topics
          if (visibleTopics.isNotEmpty) ...[
            const SizedBox(height: 24),
            const _SectionHeader(
              icon: Icons.tune_outlined,
              title: 'Formats & Metadata Topics',
            ),
            const SizedBox(height: 10),
            GridView.builder(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              itemCount: visibleTopics.length,
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                mainAxisSpacing: 10,
                crossAxisSpacing: 10,
                childAspectRatio: 1.38,
              ),
              itemBuilder: (ctx, idx) {
                final topic = visibleTopics[idx];
                return InkWell(
                  borderRadius: BorderRadius.circular(16),
                  onTap: () {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => ExploreTopicScreen(
                          title: topic.title,
                          topic: topic.id,
                        ),
                      ),
                    );
                  },
                  child: Card(
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Container(
                                padding: const EdgeInsets.all(7),
                                decoration: BoxDecoration(
                                  color: p.accent.withValues(alpha: 0.14),
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Icon(
                                  _topicIcon(topic.id),
                                  size: 18,
                                  color: p.accent,
                                ),
                              ),
                              Text(
                                '${topic.count}',
                                style: TextStyle(
                                  fontFamily: 'monospace',
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: p.accent,
                                ),
                              ),
                            ],
                          ),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                topic.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontWeight: FontWeight.w700,
                                  color: p.contentPrimary,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                topic.description,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 11,
                                  color: p.contentMuted,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
          ],

          // Zone 5: Places & Photo Map
          const SizedBox(height: 24),
          _SectionHeader(
            icon: Icons.place_outlined,
            title:
                'Places${_places.isNotEmpty ? ' (${_totalPlacesCount ?? _places.length})' : ''}',
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextButton.icon(
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const MapScreen(),
                      ),
                    );
                  },
                  icon: const Icon(Icons.map_outlined, size: 16),
                  label: const Text('Map'),
                ),
                if (_places.isNotEmpty)
                  TextButton(
                    onPressed: () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => const ExplorePlacesScreen(),
                        ),
                      );
                    },
                    child: const Text('View all'),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          if (_places.isEmpty)
            Card(
              child: ListTile(
                leading: CircleAvatar(
                  backgroundColor: p.accent.withValues(alpha: 0.14),
                  child: Icon(Icons.map_outlined, color: p.accent),
                ),
                title: const Text('Photo Map'),
                subtitle: const Text('Browse geotagged photos on the map'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(builder: (_) => const MapScreen()),
                  );
                },
              ),
            )
          else
            SizedBox(
              height: 132,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _places.length,
                separatorBuilder: (_, _) => const SizedBox(width: 10),
                itemBuilder: (ctx, idx) {
                  final place = _places[idx];
                  return SizedBox(
                    width: 130,
                    child: InkWell(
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
                                    top: 6,
                                    right: 6,
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 6,
                                        vertical: 2,
                                      ),
                                      decoration: BoxDecoration(
                                        color:
                                            Colors.black.withValues(alpha: 0.65),
                                        borderRadius:
                                            BorderRadius.circular(999),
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
                                    place.state != null &&
                                            place.state!.isNotEmpty &&
                                            place.state != place.city
                                        ? '${place.state}, ${place.country}'
                                        : place.country,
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

          // Zone 6: Equipment & Gear Lab
          if (_gear.cameras.isNotEmpty ||
              _gear.lenses.isNotEmpty ||
              _gear.focalLengths.isNotEmpty ||
              _gear.apertures.isNotEmpty ||
              _gear.isos.isNotEmpty) ...[
            const SizedBox(height: 24),
            const _SectionHeader(
              icon: Icons.camera_alt_outlined,
              title: 'Equipment & Gear Lab',
            ),
            const SizedBox(height: 10),
            if (_gear.cameras.isNotEmpty) ...[
              Text(
                'Cameras',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: p.contentSecondary,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: _gear.cameras.map((c) {
                  return _WebGearPill(
                    icon: Icons.photo_camera_outlined,
                    label: c.label,
                    count: c.count,
                    onTap: () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => MediaCollectionScreen(
                            title: c.label,
                            cameraModel: c.label,
                          ),
                        ),
                      );
                    },
                  );
                }).toList(),
              ),
              const SizedBox(height: 14),
            ],
            if (_gear.lenses.isNotEmpty) ...[
              Text(
                'Lenses',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: p.contentSecondary,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: _gear.lenses.map((l) {
                  return _WebGearPill(
                    icon: Icons.camera_outlined,
                    label: l.label,
                    count: l.count,
                    onTap: () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => MediaCollectionScreen(
                            title: l.label,
                            lensModel: l.label,
                          ),
                        ),
                      );
                    },
                  );
                }).toList(),
              ),
              const SizedBox(height: 14),
            ],
            if (_gear.focalLengths.isNotEmpty ||
                _gear.apertures.isNotEmpty ||
                _gear.isos.isNotEmpty)
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: p.borderSubtle),
                ),
                child: Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final f in _gear.focalLengths)
                      _WebSpecChip(
                        label: f.label,
                        count: f.count,
                        onTap: () {
                          final val =
                              _parseLeadingDouble(f.label, suffix: 'mm');
                          if (val == null) return;
                          Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) => MediaCollectionScreen(
                                title: f.label,
                                focalLength: val,
                              ),
                            ),
                          );
                        },
                      ),
                    for (final a in _gear.apertures)
                      _WebSpecChip(
                        label: a.label,
                        count: a.count,
                        onTap: () {
                          final val =
                              _parseLeadingDouble(a.label, prefix: 'f/');
                          if (val == null) return;
                          Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) => MediaCollectionScreen(
                                title: a.label,
                                aperture: val,
                              ),
                            ),
                          );
                        },
                      ),
                    for (final iso in _gear.isos)
                      _WebSpecChip(
                        label: iso.label,
                        count: iso.count,
                        onTap: () {
                          final val =
                              _parseLeadingInt(iso.label, prefix: 'ISO ');
                          if (val == null) return;
                          Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) => MediaCollectionScreen(
                                title: iso.label,
                                iso: val,
                              ),
                            ),
                          );
                        },
                      ),
                  ],
                ),
              ),
          ],

          // Zone 7: Top Tags
          if (_topTags.isNotEmpty) ...[
            const SizedBox(height: 24),
            _SectionHeader(
              icon: Icons.label_outline,
              title: 'Tags (${_totalTagsCount ?? _topTags.length})',
              trailing: TextButton(
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const ExploreTagsScreen(),
                    ),
                  );
                },
                child: const Text('View all'),
              ),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: _topTags.map((tag) {
                return _WebTagPill(
                  name: tag.name,
                  count: tag.mediaCount,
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
                );
              }).toList(),
            ),
          ],

          // Zone 8: Rating Explorer
          if (highlights != null && highlights.ratingDistribution.isNotEmpty) ...[
            const SizedBox(height: 24),
            const _SectionHeader(
              icon: Icons.star_outline,
              title: 'Rating Explorer',
            ),
            const SizedBox(height: 10),
            Row(
              children: [5, 4, 3, 2, 1].map((stars) {
                var count = 0;
                for (final entry in highlights.ratingDistribution) {
                  if (entry.rating == stars) {
                    count = entry.count;
                    break;
                  }
                }
                return Expanded(
                  child: Padding(
                    padding: EdgeInsets.only(right: stars == 1 ? 0 : 6),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(12),
                      onTap: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => MediaCollectionScreen(
                              title: '$stars Star${stars > 1 ? 's' : ''}',
                              rating: stars,
                              emptyTitle: 'No $stars-star media yet',
                              emptyIcon: Icons.star_outline,
                            ),
                          ),
                        );
                      },
                      child: Card(
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          child: Column(
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Icon(Icons.star, size: 13, color: p.warning),
                                  const SizedBox(width: 2),
                                  Text(
                                    '$stars',
                                    style: TextStyle(
                                      fontWeight: FontWeight.w700,
                                      color: p.contentPrimary,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '$count',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: p.contentMuted,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
          ],
        ],
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader({
    required this.icon,
    required this.title,
    this.trailing,
  });

  final IconData icon;
  final String title;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Row(
      children: [
        Icon(icon, size: 16, color: p.accent),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            title.toUpperCase(),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              letterSpacing: 0.6,
              color: p.contentSubtle,
            ),
          ),
        ),
        ?trailing,
      ],
    );
  }
}

class _HighlightCoverCard extends StatelessWidget {
  const _HighlightCoverCard({
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.accentColor,
    required this.coverUrl,
    this.coverCacheKey,
    this.httpHeaders,
    required this.onTap,
  });

  final String title;
  final String subtitle;
  final IconData icon;
  final Color accentColor;
  final String? coverUrl;
  final String? coverCacheKey;
  final Map<String, String>? httpHeaders;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: onTap,
      child: Card(
        clipBehavior: Clip.antiAlias,
        child: SizedBox(
          height: 80,
          child: Stack(
            children: [
              if (coverUrl != null)
                Positioned(
                  top: 0,
                  bottom: 0,
                  right: 0,
                  width: 170,
                  child: ShaderMask(
                    shaderCallback: (bounds) => const LinearGradient(
                      begin: Alignment.centerRight,
                      end: Alignment.centerLeft,
                      colors: [
                        Color(0x88000000),
                        Color(0x33000000),
                        Colors.transparent,
                      ],
                    ).createShader(bounds),
                    blendMode: BlendMode.dstIn,
                    child: CachedNetworkImage(
                      imageUrl: coverUrl!,
                      cacheKey: coverCacheKey,
                      httpHeaders: httpHeaders,
                      memCacheWidth: 640,
                      fit: BoxFit.cover,
                    ),
                  ),
                ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14),
                child: Row(
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color: accentColor.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: accentColor.withValues(alpha: 0.35),
                        ),
                      ),
                      child: Icon(icon, color: accentColor, size: 22),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                              color: p.contentPrimary,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            subtitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 12,
                              color: p.contentMuted,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Icon(Icons.chevron_right, color: p.contentSubtle),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _WebGearPill extends StatelessWidget {
  const _WebGearPill({
    required this.icon,
    required this.label,
    required this.count,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: p.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: p.borderDefault),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 15, color: p.accent),
            const SizedBox(width: 7),
            Flexible(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: p.contentPrimary,
                ),
              ),
            ),
            const SizedBox(width: 6),
            Text(
              '$count',
              style: TextStyle(
                fontSize: 11,
                fontFamily: 'monospace',
                fontWeight: FontWeight.w700,
                color: p.accent,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _WebSpecChip extends StatelessWidget {
  const _WebSpecChip({
    required this.label,
    required this.count,
    required this.onTap,
  });

  final String label;
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(8),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: p.canvas,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: p.borderDefault),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '$label: ',
              style: TextStyle(
                fontFamily: 'monospace',
                fontSize: 11,
                color: p.contentPrimary,
              ),
            ),
            Text(
              '$count',
              style: TextStyle(
                fontFamily: 'monospace',
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: p.accent,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _WebTagPill extends StatelessWidget {
  const _WebTagPill({
    required this.name,
    required this.count,
    required this.onTap,
  });

  final String name;
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        decoration: BoxDecoration(
          color: p.surface,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: p.borderDefault),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '#$name',
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w500,
                color: p.contentSecondary,
              ),
            ),
            const SizedBox(width: 6),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
              decoration: BoxDecoration(
                color: p.canvas,
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                '$count',
                style: TextStyle(
                  fontSize: 10,
                  color: p.contentSubtle,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ExploreSkeletonCard extends StatelessWidget {
  const _ExploreSkeletonCard({required this.height});

  final double height;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Container(
      height: height,
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: p.borderSubtle),
      ),
    );
  }
}
