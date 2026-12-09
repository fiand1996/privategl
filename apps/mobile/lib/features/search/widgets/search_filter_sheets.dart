import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/models/album_models.dart';
import '../../../core/models/enums.dart';
import '../../../core/models/explore_models.dart';
import '../../../core/models/search_models.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/app_tokens.dart';
import '../search_filter_state.dart';

IconData searchTypeIcon(MediaSearchType type) => switch (type) {
      MediaSearchType.context => Icons.auto_awesome_outlined,
      MediaSearchType.filename => Icons.description_outlined,
      MediaSearchType.description => Icons.notes_outlined,
      MediaSearchType.path => Icons.account_tree_outlined,
      MediaSearchType.semantic => Icons.image_search_outlined,
    };

Future<MediaSearchType?> showSearchTypeSheet(
  BuildContext context, {
  required MediaSearchType current,
  MlEngineStatusResponse? mlStatus,
}) {
  return showModalBottomSheet<MediaSearchType>(
    context: context,
    showDragHandle: true,
    useSafeArea: true,
    builder: (ctx) {
      final p = ctx.palette;
      return SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          children: [
            Text(
              'Search Mode',
              style: TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.w700,
                color: p.contentPrimary,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              'Choose which fields keywords match',
              style: TextStyle(fontSize: 12, color: p.contentMuted),
            ),
            const SizedBox(height: 12),
            for (final opt in MediaSearchType.values)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: InkWell(
                  borderRadius: BorderRadius.circular(14),
                  onTap: () => Navigator.of(ctx).pop(opt),
                  child: Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: opt == current
                          ? p.accent.withValues(alpha: 0.14)
                          : p.surface,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: opt == current ? p.accent : p.borderSubtle,
                      ),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          searchTypeIcon(opt),
                          size: 20,
                          color: opt == current ? p.accent : p.contentMuted,
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Text(
                                    opt.label,
                                    style: TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700,
                                      color: p.contentPrimary,
                                    ),
                                  ),
                                  if (opt == MediaSearchType.semantic &&
                                      mlStatus != null) ...[
                                    const SizedBox(width: 8),
                                    Builder(
                                      builder: (_) {
                                        final fallback = mlStatus.textFallback;
                                        final isLiteActive =
                                            fallback?.active ?? false;
                                        final isMismatch = !mlStatus.online &&
                                            (fallback?.online ?? false) &&
                                            !(fallback?.compatibleWithSpace ??
                                                true);
                                        final bgColor = !mlStatus.enabled
                                            ? p.muted
                                            : mlStatus.online
                                                ? p.success
                                                    .withValues(alpha: 0.16)
                                                : isLiteActive
                                                    ? p.info.withValues(
                                                        alpha: 0.16)
                                                    : p.warning.withValues(
                                                        alpha: 0.16);
                                        final fgColor = !mlStatus.enabled
                                            ? p.contentMuted
                                            : mlStatus.online
                                                ? p.success
                                                : isLiteActive
                                                    ? p.info
                                                    : p.warning;
                                        final label = !mlStatus.enabled
                                            ? 'Off'
                                            : mlStatus.online
                                                ? 'Ready'
                                                : isLiteActive
                                                    ? 'Lite'
                                                    : isMismatch
                                                        ? 'Mismatch'
                                                        : 'Offline';
                                        return Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 7,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: bgColor,
                                            borderRadius:
                                                BorderRadius.circular(999),
                                          ),
                                          child: Text(
                                            label,
                                            style: TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.w700,
                                              color: fgColor,
                                            ),
                                          ),
                                        );
                                      },
                                    ),
                                  ],
                                ],
                              ),
                              const SizedBox(height: 2),
                              Text(
                                opt == MediaSearchType.semantic &&
                                        mlStatus != null &&
                                        mlStatus.enabled &&
                                        !mlStatus.online
                                    ? (mlStatus.textFallback?.active == true
                                        ? 'Semantic text search active via Lite CPU fallback'
                                        : (mlStatus.textFallback?.online ==
                                                    true &&
                                                !(mlStatus.textFallback
                                                        ?.compatibleWithSpace ??
                                                    true))
                                            ? 'Fallback model does not match Space embeddings'
                                            : SearchFilterState.searchTypeHint(
                                                opt))
                                    : SearchFilterState.searchTypeHint(opt),
                                style: TextStyle(
                                  fontSize: 11,
                                  color: p.contentMuted,
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (opt == current)
                          Icon(Icons.check, size: 18, color: p.accent),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      );
    },
  );
}

Future<SearchFilterState?> showSearchPlaceSheet(
  BuildContext context, {
  required SearchFilterState current,
  required MediaLocationFilterOptionsResponse options,
}) {
  var country = current.locationCountry;
  var stateVal = current.locationState;
  var city = current.locationCity;

  return showModalBottomSheet<SearchFilterState>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setModalState) {
        final p = ctx.palette;
        final validStates = (country.isEmpty
                ? options.states
                : options.combinations
                    .where((c) =>
                        c.country == country && (c.state?.isNotEmpty ?? false))
                    .map((c) => c.state!)
                    .toSet())
            .toList()
          ..sort();

        final validCities = ((country.isEmpty && stateVal.isEmpty)
                ? options.cities
                : options.combinations
                    .where(
                      (c) =>
                          (country.isEmpty || c.country == country) &&
                          (stateVal.isEmpty || c.state == stateVal) &&
                          (c.city?.isNotEmpty ?? false),
                    )
                    .map((c) => c.city!)
                    .toSet())
            .toList()
          ..sort();

        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Icon(Icons.location_on_outlined,
                        size: 20, color: p.accent),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Filter by Place',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                          color: p.contentPrimary,
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: () {
                        setModalState(() {
                          country = '';
                          stateVal = '';
                          city = '';
                        });
                      },
                      child: const Text('Clear'),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                if (options.combinations.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 18),
                    child: Text(
                      'No reverse-geocoded places indexed yet.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: p.contentMuted),
                    ),
                  )
                else ...[
                  _FilterDropdownField(
                    fieldKey: ValueKey('country-$country'),
                    label: 'Country',
                    anyLabel: 'Any Country',
                    value: options.countries.contains(country) ? country : '',
                    options: options.countries,
                    onChanged: (next) {
                      setModalState(() {
                        country = next;
                        stateVal = '';
                        city = '';
                      });
                    },
                  ),
                  const SizedBox(height: 10),
                  _FilterDropdownField(
                    fieldKey: ValueKey('state-$country-$stateVal'),
                    label: 'State / Region',
                    anyLabel: 'Any State',
                    value: validStates.contains(stateVal) ? stateVal : '',
                    options: validStates,
                    onChanged: (next) {
                      setModalState(() {
                        stateVal = next;
                        city = '';
                      });
                    },
                  ),
                  const SizedBox(height: 10),
                  _FilterDropdownField(
                    fieldKey: ValueKey('city-$country-$stateVal-$city'),
                    label: 'City',
                    anyLabel: 'Any City',
                    value: validCities.contains(city) ? city : '',
                    options: validCities,
                    onChanged: (next) => setModalState(() => city = next),
                  ),
                ],
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () => Navigator.of(ctx).pop(
                    current.copyWith(
                      locationCountry: country,
                      locationState: stateVal,
                      locationCity: city,
                    ),
                  ),
                  child: const Text('Apply Place Filter'),
                ),
              ],
            ),
          ),
        );
      },
    ),
  );
}

Future<List<String>?> showSearchPeopleSheet(
  BuildContext context, {
  required PrivateGlApiClient api,
  required List<PersonSummaryRecord> people,
  required List<String> selectedPersonIds,
}) {
  final picked = selectedPersonIds.toSet();
  final filterCtrl = TextEditingController();

  return showModalBottomSheet<List<String>>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setModalState) {
        final p = ctx.palette;
        final q = filterCtrl.text.trim().toLowerCase();
        final filtered = q.isEmpty
            ? people
            : people
                .where((person) =>
                    (person.name ?? 'unnamed').toLowerCase().contains(q))
                .toList();

        return DraggableScrollableSheet(
          expand: false,
          initialChildSize: 0.65,
          maxChildSize: 0.9,
          minChildSize: 0.45,
          builder: (_, scrollCtrl) => Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 12, 8),
                child: Row(
                  children: [
                    Icon(Icons.people_outline, size: 20, color: p.accent),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Filter by People',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                          color: p.contentPrimary,
                        ),
                      ),
                    ),
                    if (picked.isNotEmpty)
                      TextButton(
                        onPressed: () => setModalState(() => picked.clear()),
                        child: Text('Clear (${picked.length})'),
                      ),
                    FilledButton(
                      onPressed: () =>
                          Navigator.of(ctx).pop(picked.toList()),
                      child: const Text('Apply'),
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: TextField(
                  controller: filterCtrl,
                  onChanged: (_) => setModalState(() {}),
                  decoration: const InputDecoration(
                    isDense: true,
                    hintText: 'Filter people by name...',
                    prefixIcon: Icon(Icons.search, size: 18),
                  ),
                ),
              ),
              const Divider(height: 1),
              Expanded(
                child: filtered.isEmpty
                    ? Center(
                        child: Text(
                          people.isEmpty
                              ? 'No people profiles yet'
                              : 'No matching people',
                          style: TextStyle(color: p.contentMuted),
                        ),
                      )
                    : ListView.separated(
                        controller: scrollCtrl,
                        itemCount: filtered.length,
                        separatorBuilder: (_, _) => const Divider(height: 1),
                        itemBuilder: (_, idx) {
                          final person = filtered[idx];
                          final isSelected = picked.contains(person.id);
                          return CheckboxListTile(
                            value: isSelected,
                            onChanged: (val) {
                              setModalState(() {
                                if (val == true) {
                                  picked.add(person.id);
                                } else {
                                  picked.remove(person.id);
                                }
                              });
                            },
                            secondary: CircleAvatar(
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
                                  ? Icon(Icons.person_outline,
                                      color: p.contentSubtle)
                                  : null,
                            ),
                            title: Text(person.name ?? 'Unnamed'),
                            subtitle: Text(
                              '${person.mediaCount} item${person.mediaCount == 1 ? '' : 's'}',
                              style: TextStyle(
                                fontSize: 12,
                                color: p.contentMuted,
                              ),
                            ),
                          );
                        },
                      ),
              ),
            ],
          ),
        );
      },
    ),
  ).whenComplete(filterCtrl.dispose);
}

Future<SearchFilterState?> showSearchDateSheet(
  BuildContext context, {
  required SearchFilterState current,
}) {
  var preset = current.datePreset;
  var customFrom = current.customFrom;
  var customTo = current.customTo;

  String fmt(DateTime dt) =>
      '${dt.year}-${dt.month.toString().padLeft(2, '0')}-${dt.day.toString().padLeft(2, '0')}';

  return showModalBottomSheet<SearchFilterState>(
    context: context,
    showDragHandle: true,
    useSafeArea: true,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setModalState) {
        final p = ctx.palette;
        Future<void> pickDate(bool isFrom) async {
          final now = DateTime.now();
          final initial = DateTime.tryParse(isFrom ? customFrom : customTo) ??
              now;
          final picked = await showDatePicker(
            context: ctx,
            initialDate: initial,
            firstDate: DateTime(1970),
            lastDate: DateTime(now.year + 2),
          );
          if (picked == null) return;
          setModalState(() {
            preset = SearchDatePreset.custom;
            if (isFrom) {
              customFrom = fmt(picked);
            } else {
              customTo = fmt(picked);
            }
          });
        }

        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Icon(Icons.calendar_today_outlined,
                        size: 18, color: p.accent),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Date Range',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                          color: p.contentPrimary,
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: () => Navigator.of(ctx).pop(
                        current.copyWith(
                          datePreset: SearchDatePreset.all,
                          customFrom: '',
                          customTo: '',
                        ),
                      ),
                      child: const Text('Clear'),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final entry in SearchDatePreset.values)
                      ChoiceChip(
                        label: Text(entry == SearchDatePreset.all
                            ? 'Any Date'
                            : entry.label),
                        selected: preset == entry,
                        onSelected: (_) {
                          setModalState(() => preset = entry);
                          if (entry != SearchDatePreset.custom) {
                            Navigator.of(ctx).pop(
                              current.copyWith(
                                datePreset: entry,
                                customFrom: '',
                                customTo: '',
                              ),
                            );
                          }
                        },
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => pickDate(true),
                        icon: const Icon(Icons.event_outlined, size: 16),
                        label: Text(
                          customFrom.isEmpty ? 'From Date' : customFrom,
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => pickDate(false),
                        icon: const Icon(Icons.event_outlined, size: 16),
                        label: Text(
                          customTo.isEmpty ? 'To Date' : customTo,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                FilledButton(
                  onPressed: () => Navigator.of(ctx).pop(
                    current.copyWith(
                      datePreset: preset,
                      customFrom: customFrom,
                      customTo: customTo,
                    ),
                  ),
                  child: const Text('Apply Date Filter'),
                ),
              ],
            ),
          ),
        );
      },
    ),
  );
}

Future<SearchFilterState?> showSearchMediaTypeSheet(
  BuildContext context, {
  required SearchFilterState current,
}) {
  return showModalBottomSheet<SearchFilterState>(
    context: context,
    showDragHandle: true,
    useSafeArea: true,
    builder: (ctx) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(
            leading: const Icon(Icons.perm_media_outlined),
            title: const Text('All Media'),
            trailing:
                current.mediaType == null ? const Icon(Icons.check) : null,
            onTap: () => Navigator.of(ctx).pop(
              current.copyWith(clearMediaType: true),
            ),
          ),
          ListTile(
            leading: const Icon(Icons.photo_outlined),
            title: const Text('Photos Only'),
            trailing: current.mediaType == MediaType.photo
                ? const Icon(Icons.check)
                : null,
            onTap: () => Navigator.of(ctx).pop(
              current.copyWith(mediaType: MediaType.photo),
            ),
          ),
          ListTile(
            leading: const Icon(Icons.videocam_outlined),
            title: const Text('Videos Only'),
            trailing: current.mediaType == MediaType.video
                ? const Icon(Icons.check)
                : null,
            onTap: () => Navigator.of(ctx).pop(
              current.copyWith(mediaType: MediaType.video),
            ),
          ),
          const SizedBox(height: 8),
        ],
      ),
    ),
  );
}

Future<SearchFilterState?> showSearchAdvancedSheet(
  BuildContext context, {
  required SearchFilterState current,
  required MediaGearFilterOptionsResponse gearOptions,
}) {
  var make = current.cameraMake;
  var model = current.cameraModel;
  var lens = current.lensModel;
  var favOnly = current.favoriteOnly;
  var hasOcr = current.hasOcr;
  var scope = current.libraryScope;

  return showModalBottomSheet<SearchFilterState>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setModalState) {
        final p = ctx.palette;
        final validModels = (make.isEmpty
                ? gearOptions.models
                : gearOptions.combinations
                    .where((c) =>
                        c.make == make && (c.model?.isNotEmpty ?? false))
                    .map((c) => c.model!)
                    .toSet())
            .toList()
          ..sort();

        final validLenses = ((make.isEmpty && model.isEmpty)
                ? gearOptions.lenses
                : gearOptions.combinations
                    .where(
                      (c) =>
                          (make.isEmpty || c.make == make) &&
                          (model.isEmpty || c.model == model) &&
                          (c.lens?.isNotEmpty ?? false),
                    )
                    .map((c) => c.lens!)
                    .toSet())
            .toList()
          ..sort();

        return SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Icon(Icons.tune_rounded, size: 20, color: p.accent),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Advanced Filters',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                          color: p.contentPrimary,
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: () {
                        setModalState(() {
                          make = '';
                          model = '';
                          lens = '';
                          favOnly = false;
                          hasOcr = false;
                          scope = MediaTimelineView.library;
                        });
                      },
                      child: const Text('Clear'),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                if (gearOptions.makes.isNotEmpty ||
                    gearOptions.models.isNotEmpty ||
                    gearOptions.lenses.isNotEmpty) ...[
                  _FilterDropdownField(
                    fieldKey: ValueKey('make-$make'),
                    label: 'Camera Make',
                    anyLabel: 'Any Make',
                    value: gearOptions.makes.contains(make) ? make : '',
                    options: gearOptions.makes,
                    onChanged: (next) {
                      setModalState(() {
                        make = next;
                        model = '';
                        lens = '';
                      });
                    },
                  ),
                  const SizedBox(height: 10),
                  _FilterDropdownField(
                    fieldKey: ValueKey('model-$make-$model'),
                    label: 'Camera Model',
                    anyLabel: 'Any Model',
                    value: validModels.contains(model) ? model : '',
                    options: validModels,
                    onChanged: (next) {
                      setModalState(() {
                        model = next;
                        lens = '';
                      });
                    },
                  ),
                  const SizedBox(height: 10),
                  _FilterDropdownField(
                    fieldKey: ValueKey('lens-$make-$model-$lens'),
                    label: 'Lens',
                    anyLabel: 'Any Lens',
                    value: validLenses.contains(lens) ? lens : '',
                    options: validLenses,
                    onChanged: (next) => setModalState(() => lens = next),
                  ),
                  const SizedBox(height: 10),
                ],
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Favorites Only'),
                  value: favOnly,
                  onChanged: (v) => setModalState(() => favOnly = v),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Documents & Text (OCR)'),
                  value: hasOcr,
                  onChanged: (v) => setModalState(() => hasOcr = v),
                ),
                const SizedBox(height: 8),
                Text(
                  'Search Scope',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: p.contentMuted,
                  ),
                ),
                const SizedBox(height: 8),
                SegmentedButton<MediaTimelineView>(
                  segments: const [
                    ButtonSegment(
                      value: MediaTimelineView.library,
                      label: Text('Library'),
                    ),
                    ButtonSegment(
                      value: MediaTimelineView.archive,
                      label: Text('Archive'),
                    ),
                    ButtonSegment(
                      value: MediaTimelineView.trash,
                      label: Text('Trash'),
                    ),
                  ],
                  selected: {scope},
                  onSelectionChanged: (sel) =>
                      setModalState(() => scope = sel.first),
                ),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: () => Navigator.of(ctx).pop(
                    current.copyWith(
                      cameraMake: make,
                      cameraModel: model,
                      lensModel: lens,
                      favoriteOnly: favOnly,
                      hasOcr: hasOcr,
                      libraryScope: scope,
                    ),
                  ),
                  child: const Text('Apply Filters'),
                ),
              ],
            ),
          ),
        );
      },
    ),
  );
}

Future<AlbumRecord?> showSaveSmartAlbumFromSearchDialog(
  BuildContext context, {
  required PrivateGlApiClient api,
  required SearchFilterState filters,
}) async {
  final nameCtrl = TextEditingController(
    text: filters.query.trim().isNotEmpty ? filters.query.trim() : '',
  );
  final descCtrl = TextEditingController();

  final confirmed = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Save as Smart Album'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: nameCtrl,
            autofocus: true,
            textCapitalization: TextCapitalization.words,
            decoration: const InputDecoration(
              labelText: 'Album name',
              hintText: 'e.g. Kyoto Trips, Documents...',
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: descCtrl,
            decoration: const InputDecoration(
              labelText: 'Description (optional)',
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () {
            if (nameCtrl.text.trim().isEmpty) return;
            Navigator.of(ctx).pop(true);
          },
          child: const Text('Save'),
        ),
      ],
    ),
  );

  final name = nameCtrl.text.trim();
  final desc = descCtrl.text.trim();
  nameCtrl.dispose();
  descCtrl.dispose();
  if (confirmed != true || name.isEmpty) return null;

  return api.createAlbum(
    name: name,
    description: desc.isEmpty ? null : desc,
    smartQuery: filters.toSmartAlbumRule(),
  );
}

class _FilterDropdownField extends StatelessWidget {
  const _FilterDropdownField({
    required this.fieldKey,
    required this.label,
    required this.anyLabel,
    required this.value,
    required this.options,
    required this.onChanged,
  });

  final Key fieldKey;
  final String label;
  final String anyLabel;
  final String value;
  final List<String> options;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return DropdownButtonFormField<String>(
      key: fieldKey,
      isExpanded: true,
      initialValue: value,
      decoration: InputDecoration(labelText: label),
      items: [
        DropdownMenuItem(
          value: '',
          child: Text(
            anyLabel,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ),
        for (final opt in options)
          DropdownMenuItem(
            value: opt,
            child: Text(
              opt,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
      ],
      onChanged: (next) => onChanged(next ?? ''),
    );
  }
}
