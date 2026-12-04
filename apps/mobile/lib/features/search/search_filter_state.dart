import '../../core/models/enums.dart';

enum SearchDatePreset {
  all('all', 'Date'),
  last30Days('last-30-days', 'Last 30 Days'),
  thisYear('this-year', 'This Year'),
  lastYear('last-year', 'Last Year'),
  custom('custom', 'Custom');

  const SearchDatePreset(this.value, this.label);
  final String value;
  final String label;
}

/// Complete Web-aligned Search filter model mirroring `SearchFilterState` in
/// `apps/web/src/features/search/types.ts`.
class SearchFilterState {
  const SearchFilterState({
    this.query = '',
    this.searchType = MediaSearchType.context,
    this.similarToId = '',
    this.similarToName = '',
    this.personIds = const [],
    this.datePreset = SearchDatePreset.all,
    this.customFrom = '',
    this.customTo = '',
    this.mediaType,
    this.cameraMake = '',
    this.cameraModel = '',
    this.lensModel = '',
    this.locationCountry = '',
    this.locationState = '',
    this.locationCity = '',
    this.favoriteOnly = false,
    this.hasOcr = false,
    this.libraryScope = MediaTimelineView.library,
  });

  final String query;
  final MediaSearchType searchType;
  final String similarToId;
  final String similarToName;
  final List<String> personIds;
  final SearchDatePreset datePreset;
  final String customFrom;
  final String customTo;
  final MediaType? mediaType;
  final String cameraMake;
  final String cameraModel;
  final String lensModel;
  final String locationCountry;
  final String locationState;
  final String locationCity;
  final bool favoriteOnly;
  final bool hasOcr;
  final MediaTimelineView libraryScope;

  bool get placeActive =>
      locationCountry.isNotEmpty ||
      locationState.isNotEmpty ||
      locationCity.isNotEmpty;

  int get advancedActiveCount {
    var count = 0;
    if (cameraMake.isNotEmpty) count++;
    if (cameraModel.isNotEmpty) count++;
    if (lensModel.isNotEmpty) count++;
    if (favoriteOnly) count++;
    if (hasOcr) count++;
    if (libraryScope != MediaTimelineView.library) count++;
    return count;
  }

  bool get hasAnyCriteria =>
      query.trim().isNotEmpty ||
      similarToId.isNotEmpty ||
      personIds.isNotEmpty ||
      datePreset != SearchDatePreset.all ||
      mediaType != null ||
      placeActive ||
      advancedActiveCount > 0;

  String get searchInputHint => switch (searchType) {
        MediaSearchType.context =>
          'Search photos, text in images, places, tags, people...',
        MediaSearchType.filename =>
          'Search by file name (e.g., IMG_2048, DSC_01)...',
        MediaSearchType.description => 'Search by photo title or description...',
        MediaSearchType.path => 'Search by folder name or disk path...',
        MediaSearchType.semantic =>
          'Describe a scene, meme, or object (e.g., sunset beach)...',
      };

  static String searchTypeHint(MediaSearchType type) => switch (type) {
        MediaSearchType.context =>
          'Title, caption, OCR text, filename, place, camera, tags & people',
        MediaSearchType.filename => 'Match exact or partial file name',
        MediaSearchType.description =>
          'Match custom title & description notes',
        MediaSearchType.path => 'Match directory path or folder name',
        MediaSearchType.semantic => 'Search visuals by natural language',
      };

  static String _toDateStr(DateTime date) {
    final y = date.year.toString();
    final m = date.month.toString().padLeft(2, '0');
    final d = date.day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }

  ({String? dateFrom, String? dateTo}) resolveDateRange() {
    final now = DateTime.now();
    return switch (datePreset) {
      SearchDatePreset.thisYear => (
          dateFrom: '${now.year}-01-01',
          dateTo: _toDateStr(now),
        ),
      SearchDatePreset.lastYear => (
          dateFrom: '${now.year - 1}-01-01',
          dateTo: '${now.year - 1}-12-31',
        ),
      SearchDatePreset.last30Days => (
          dateFrom: _toDateStr(now.subtract(const Duration(days: 30))),
          dateTo: _toDateStr(now),
        ),
      SearchDatePreset.custom => (
          dateFrom: customFrom.trim().isEmpty ? null : customFrom.trim(),
          dateTo: customTo.trim().isEmpty ? null : customTo.trim(),
        ),
      SearchDatePreset.all => (dateFrom: null, dateTo: null),
    };
  }

  Map<String, dynamic> toSmartAlbumRule() {
    final range = resolveDateRange();
    return <String, dynamic>{
      if (query.trim().isNotEmpty) 'search': query.trim(),
      if (query.trim().isNotEmpty && searchType != MediaSearchType.context)
        'searchType': searchType.value,
      if (favoriteOnly) 'favoriteOnly': true,
      if (hasOcr) 'hasOcr': true,
      if (mediaType != null) 'mediaType': mediaType!.value,
      if (personIds.isNotEmpty) 'personIds': personIds,
      if (cameraMake.isNotEmpty) 'cameraMake': cameraMake,
      if (cameraModel.isNotEmpty) 'cameraModel': cameraModel,
      if (lensModel.isNotEmpty) 'lensModel': lensModel,
      if (locationCountry.isNotEmpty) 'locationCountry': locationCountry,
      if (locationState.isNotEmpty) 'locationState': locationState,
      if (locationCity.isNotEmpty) 'locationCity': locationCity,
      if (range.dateFrom != null) 'dateFrom': range.dateFrom,
      if (range.dateTo != null) 'dateTo': range.dateTo,
      if (libraryScope == MediaTimelineView.archive) 'includeArchived': true,
    };
  }

  SearchFilterState copyWith({
    String? query,
    MediaSearchType? searchType,
    String? similarToId,
    String? similarToName,
    List<String>? personIds,
    SearchDatePreset? datePreset,
    String? customFrom,
    String? customTo,
    MediaType? mediaType,
    bool clearMediaType = false,
    String? cameraMake,
    String? cameraModel,
    String? lensModel,
    String? locationCountry,
    String? locationState,
    String? locationCity,
    bool? favoriteOnly,
    bool? hasOcr,
    MediaTimelineView? libraryScope,
  }) {
    return SearchFilterState(
      query: query ?? this.query,
      searchType: searchType ?? this.searchType,
      similarToId: similarToId ?? this.similarToId,
      similarToName: similarToName ?? this.similarToName,
      personIds: personIds ?? this.personIds,
      datePreset: datePreset ?? this.datePreset,
      customFrom: customFrom ?? this.customFrom,
      customTo: customTo ?? this.customTo,
      mediaType: clearMediaType ? null : (mediaType ?? this.mediaType),
      cameraMake: cameraMake ?? this.cameraMake,
      cameraModel: cameraModel ?? this.cameraModel,
      lensModel: lensModel ?? this.lensModel,
      locationCountry: locationCountry ?? this.locationCountry,
      locationState: locationState ?? this.locationState,
      locationCity: locationCity ?? this.locationCity,
      favoriteOnly: favoriteOnly ?? this.favoriteOnly,
      hasOcr: hasOcr ?? this.hasOcr,
      libraryScope: libraryScope ?? this.libraryScope,
    );
  }
}
