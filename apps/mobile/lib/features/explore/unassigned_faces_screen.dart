import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/models/enums.dart';
import '../../core/models/explore_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../lightbox/lightbox_screen.dart';
import '../spaces/space_provider.dart';

class UnassignedFacesScreen extends ConsumerStatefulWidget {
  const UnassignedFacesScreen({super.key});

  @override
  ConsumerState<UnassignedFacesScreen> createState() =>
      _UnassignedFacesScreenState();
}

class _UnassignedFacesScreenState extends ConsumerState<UnassignedFacesScreen> {
  final _scrollCtrl = ScrollController();
  List<UnassignedFaceRecord> _faces = const [];
  int _page = 1;
  int _total = 0;
  bool _hasNext = false;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _scrollCtrl.addListener(_onScroll);
    Future.microtask(() => _load(append: false));
  }

  @override
  void dispose() {
    _scrollCtrl
      ..removeListener(_onScroll)
      ..dispose();
    super.dispose();
  }

  void _onScroll() {
    if (!_scrollCtrl.hasClients || _loadingMore || !_hasNext) return;
    if (_scrollCtrl.position.pixels >=
        _scrollCtrl.position.maxScrollExtent - 300) {
      _load(append: true);
    }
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
      final res = await ref
          .read(apiClientProvider)
          .listUnassignedFaces(page: nextPage, limit: 60);
      if (!mounted) return;
      setState(() {
        _faces = append ? [..._faces, ...res.items] : res.items;
        _total = res.total;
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

  Future<void> _openFaceSheet(UnassignedFaceRecord face) async {
    final role = ref.read(spaceProvider).activeSpace?.role;
    final canEdit = role != null && role != SpaceRole.viewer;

    final handled = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => _AssignUnassignedFaceSheet(
        face: face,
        canEdit: canEdit,
      ),
    );
    if (handled == true && mounted) {
      setState(() {
        _faces = _faces.where((e) => e.id != face.id).toList();
        if (_total > 0) _total--;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Unassigned Faces',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
            ),
            Text(
              '$_total awaiting review',
              style: TextStyle(fontSize: 11.5, color: p.contentMuted),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            icon: const Icon(Icons.refresh),
            onPressed: () => _load(append: false),
          ),
        ],
      ),
      body: _loading && _faces.isEmpty
          ? const Center(child: CircularProgressIndicator())
          : _error != null && _faces.isEmpty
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
              : _faces.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.check_circle_outline,
                              size: 40,
                              color: p.success,
                            ),
                            const SizedBox(height: 10),
                            Text(
                              'All detected faces have been assigned!',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 13.5,
                                color: p.contentMuted,
                              ),
                            ),
                          ],
                        ),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: () => _load(append: false),
                      child: GridView.builder(
                        controller: _scrollCtrl,
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.fromLTRB(12, 12, 12, 24),
                        gridDelegate:
                            const SliverGridDelegateWithFixedCrossAxisCount(
                          crossAxisCount: 3,
                          mainAxisSpacing: 10,
                          crossAxisSpacing: 10,
                          childAspectRatio: 0.82,
                        ),
                        itemCount: _faces.length + (_loadingMore ? 1 : 0),
                        itemBuilder: (ctx, idx) {
                          if (idx >= _faces.length) {
                            return const Center(
                              child: CircularProgressIndicator(),
                            );
                          }
                          final face = _faces[idx];
                          return InkWell(
                            borderRadius: BorderRadius.circular(14),
                            onTap: () => _openFaceSheet(face),
                            child: Card(
                              child: Padding(
                                padding: const EdgeInsets.all(8),
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Expanded(
                                      child: ClipOval(
                                        child: AspectRatio(
                                          aspectRatio: 1,
                                          child: CachedNetworkImage(
                                            imageUrl:
                                                api.buildFaceCropUrl(face.id),
                                            cacheKey:
                                                api.buildFaceCropCacheKey(
                                              face.id,
                                            ),
                                            httpHeaders: api.authHeaders,
                                            fit: BoxFit.cover,
                                            placeholder: (_, _) => Container(
                                              color: p.surface,
                                            ),
                                            errorWidget: (_, _, _) => Container(
                                              color: p.surface,
                                              alignment: Alignment.center,
                                              child: Icon(
                                                Icons.face_outlined,
                                                color: p.contentSubtle,
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(height: 6),
                                    Text(
                                      face.filename,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 10.5,
                                        color: p.contentSecondary,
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
    );
  }
}

class _AssignUnassignedFaceSheet extends ConsumerStatefulWidget {
  const _AssignUnassignedFaceSheet({
    required this.face,
    required this.canEdit,
  });

  final UnassignedFaceRecord face;
  final bool canEdit;

  @override
  ConsumerState<_AssignUnassignedFaceSheet> createState() =>
      _AssignUnassignedFaceSheetState();
}

class _AssignUnassignedFaceSheetState
    extends ConsumerState<_AssignUnassignedFaceSheet> {
  final _nameOrSearchCtrl = TextEditingController();
  Timer? _debounce;
  List<PersonSummaryRecord> _people = const [];
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadPeople);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _nameOrSearchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadPeople() async {
    setState(() => _loading = true);
    try {
      final page = await ref.read(apiClientProvider).listPeople(
            page: 1,
            limit: 40,
            search: _nameOrSearchCtrl.text.trim(),
          );
      if (mounted) {
        setState(() {
          _people = page.items;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _assign({String? personId, String? newName}) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await ref.read(apiClientProvider).assignExistingFace(
            widget.face.id,
            personId: personId,
            newPersonName: newName,
          );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _dismissFace() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await ref.read(apiClientProvider).removePersonFace(widget.face.id);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _openSourcePhoto() async {
    try {
      final item =
          await ref.read(apiClientProvider).getMediaById(widget.face.mediaId);
      if (!mounted) return;
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => LightboxScreen(items: [item], initialIndex: 0),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);
    final query = _nameOrSearchCtrl.text.trim();

    return SizedBox(
      height: MediaQuery.sizeOf(context).height * 0.78,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    ClipOval(
                      child: SizedBox(
                        width: 48,
                        height: 48,
                        child: CachedNetworkImage(
                          imageUrl: api.buildFaceCropUrl(widget.face.id),
                          cacheKey: api.buildFaceCropCacheKey(widget.face.id),
                          httpHeaders: api.authHeaders,
                          fit: BoxFit.cover,
                          placeholder: (_, _) => Container(color: p.surface),
                          errorWidget: (_, _, _) => Icon(
                            Icons.face_outlined,
                            color: p.contentSubtle,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            widget.face.filename,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              color: p.contentPrimary,
                            ),
                          ),
                          TextButton.icon(
                            onPressed: _openSourcePhoto,
                            style: TextButton.styleFrom(
                              visualDensity: VisualDensity.compact,
                              padding: EdgeInsets.zero,
                              minimumSize: const Size(0, 28),
                            ),
                            icon: const Icon(Icons.photo_outlined, size: 15),
                            label: const Text('Open Source Photo'),
                          ),
                        ],
                      ),
                    ),
                    if (widget.canEdit)
                      IconButton(
                        tooltip: 'Dismiss face',
                        onPressed: _busy ? null : _dismissFace,
                        icon: Icon(Icons.delete_outline, color: p.danger),
                      ),
                  ],
                ),
                if (widget.canEdit) ...[
                  const SizedBox(height: 10),
                  TextField(
                    controller: _nameOrSearchCtrl,
                    onChanged: (_) {
                      setState(() {});
                      _debounce?.cancel();
                      _debounce =
                          Timer(const Duration(milliseconds: 250), _loadPeople);
                    },
                    decoration: const InputDecoration(
                      isDense: true,
                      hintText: 'Search person or enter new name...',
                      prefixIcon: Icon(Icons.search, size: 18),
                    ),
                  ),
                  if (query.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    FilledButton.tonalIcon(
                      onPressed:
                          _busy ? null : () => _assign(newName: query),
                      icon: const Icon(Icons.person_add_alt_1_outlined, size: 17),
                      label: Text('Create & Assign "$query"'),
                    ),
                  ],
                ],
              ],
            ),
          ),
          if (widget.canEdit)
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _people.isEmpty
                      ? Center(
                          child: Text(
                            'No matching people found',
                            style: TextStyle(color: p.contentMuted),
                          ),
                        )
                      : ListView.separated(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 6,
                          ),
                          itemCount: _people.length,
                          separatorBuilder: (_, _) => const Divider(height: 1),
                          itemBuilder: (ctx, idx) {
                            final person = _people[idx];
                            final label = person.name ?? 'Unnamed';
                            return ListTile(
                              leading: CircleAvatar(
                                backgroundColor: p.muted,
                                backgroundImage: person.thumbnailMediaId != null
                                    ? CachedNetworkImageProvider(
                                        api.buildPersonAvatarUrl(
                                          person.id,
                                          cacheKey:
                                              person.representativeFaceId ??
                                                  person.updatedAt,
                                        ),
                                        cacheKey: api.buildPersonAvatarCacheKey(
                                          person.id,
                                          cacheKey:
                                              person.representativeFaceId ??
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
                              title: Text(label),
                              subtitle: Text('${person.mediaCount} photos'),
                              onTap: _busy
                                  ? null
                                  : () => _assign(personId: person.id),
                            );
                          },
                        ),
            ),
        ],
      ),
    );
  }
}
