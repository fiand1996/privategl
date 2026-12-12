import 'enums.dart';
import 'media_models.dart';

class SmartTopicSummary {
  const SmartTopicSummary({
    required this.id,
    required this.title,
    required this.description,
    required this.count,
  });

  final MediaTopic id;
  final String title;
  final String description;
  final int count;

  factory SmartTopicSummary.fromJson(Map<String, dynamic> json) {
    return SmartTopicSummary(
      id: MediaTopic.fromValue(json['id'] as String?) ?? MediaTopic.panoramas,
      title: json['title'] as String? ?? '',
      description: json['description'] as String? ?? '',
      count: (json['count'] as num?)?.toInt() ?? 0,
    );
  }
}

class PlaceSummary {
  const PlaceSummary({
    required this.city,
    this.state,
    required this.country,
    required this.label,
    required this.count,
    this.coverMediaId,
  });

  final String city;
  final String? state;
  final String country;
  final String label;
  final int count;
  final String? coverMediaId;

  factory PlaceSummary.fromJson(Map<String, dynamic> json) {
    return PlaceSummary(
      city: json['city'] as String? ?? '',
      state: json['state'] as String?,
      country: json['country'] as String? ?? '',
      label: json['label'] as String? ?? '',
      count: (json['count'] as num?)?.toInt() ?? 0,
      coverMediaId: json['coverMediaId'] as String?,
    );
  }
}

class GearCountEntry {
  const GearCountEntry({required this.label, required this.count});

  final String label;
  final int count;
}

class GearStatsSummary {
  const GearStatsSummary({
    this.cameras = const [],
    this.lenses = const [],
    this.focalLengths = const [],
    this.apertures = const [],
    this.isos = const [],
  });

  final List<GearCountEntry> cameras;
  final List<GearCountEntry> lenses;
  final List<GearCountEntry> focalLengths;
  final List<GearCountEntry> apertures;
  final List<GearCountEntry> isos;

  factory GearStatsSummary.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const GearStatsSummary();
    List<GearCountEntry> parse(String key, String labelKey) {
      return (json[key] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(
            (e) => GearCountEntry(
              label: e[labelKey] as String? ?? '',
              count: (e['count'] as num?)?.toInt() ?? 0,
            ),
          )
          .where((e) => e.label.isNotEmpty)
          .toList();
    }

    return GearStatsSummary(
      cameras: parse('cameras', 'camera'),
      lenses: parse('lenses', 'lens'),
      focalLengths: parse('focalLengths', 'range'),
      apertures: parse('apertures', 'aperture'),
      isos: parse('isos', 'range'),
    );
  }
}

class PersonSummaryRecord {
  const PersonSummaryRecord({
    required this.id,
    this.name,
    this.thumbnailMediaId,
    this.representativeFaceId,
    required this.mediaCount,
    this.updatedAt = '',
  });

  final String id;
  final String? name;
  final String? thumbnailMediaId;
  final String? representativeFaceId;
  final int mediaCount;
  final String updatedAt;

  factory PersonSummaryRecord.fromJson(Map<String, dynamic> json) {
    return PersonSummaryRecord(
      id: json['id'] as String,
      name: json['name'] as String?,
      thumbnailMediaId: json['thumbnailMediaId'] as String?,
      representativeFaceId: json['representativeFaceId'] as String?,
      mediaCount: (json['mediaCount'] as num?)?.toInt() ?? 0,
      updatedAt: json['updatedAt'] as String? ?? '',
    );
  }
}

class ExploreSummaryResponse {
  const ExploreSummaryResponse({
    required this.totalPhotos,
    required this.totalVideos,
    required this.totalFavorites,
    this.totalWithOcr = 0,
    this.favoriteCoverId,
    this.topRatedCoverId,
    this.videoCoverId,
    required this.totalAlbums,
    this.duplicateGroupsCount = 0,
    this.duplicateReclaimableBytes = 0,
    this.ratingDistribution = const [],
    required this.topics,
    required this.places,
    this.geotaggedPendingPlacesCount = 0,
    this.gear = const GearStatsSummary(),
    this.topTags = const [],
    this.topPeople = const [],
    this.totalTagsCount,
    this.totalPeopleCount,
    this.totalPlacesCount,
    this.unassignedFacesCount = 0,
  });

  final int totalPhotos;
  final int totalVideos;
  final int totalFavorites;
  final int totalWithOcr;
  final String? favoriteCoverId;
  final String? topRatedCoverId;
  final String? videoCoverId;
  final int totalAlbums;
  final int duplicateGroupsCount;
  final int duplicateReclaimableBytes;
  final List<({int rating, int count})> ratingDistribution;
  final List<SmartTopicSummary> topics;
  final List<PlaceSummary> places;
  final int geotaggedPendingPlacesCount;
  final GearStatsSummary gear;
  final List<TagRecord> topTags;
  final List<PersonSummaryRecord> topPeople;
  final int? totalTagsCount;
  final int? totalPeopleCount;
  final int? totalPlacesCount;
  final int unassignedFacesCount;

  int get fiveStarCount {
    for (final entry in ratingDistribution) {
      if (entry.rating == 5) return entry.count;
    }
    return 0;
  }

  factory ExploreSummaryResponse.fromJson(Map<String, dynamic> json) {
    return ExploreSummaryResponse(
      totalPhotos: (json['totalPhotos'] as num?)?.toInt() ?? 0,
      totalVideos: (json['totalVideos'] as num?)?.toInt() ?? 0,
      totalFavorites: (json['totalFavorites'] as num?)?.toInt() ?? 0,
      totalWithOcr: (json['totalWithOcr'] as num?)?.toInt() ?? 0,
      favoriteCoverId: json['favoriteCoverId'] as String?,
      topRatedCoverId: json['topRatedCoverId'] as String?,
      videoCoverId: json['videoCoverId'] as String?,
      totalAlbums: (json['totalAlbums'] as num?)?.toInt() ?? 0,
      duplicateGroupsCount:
          (json['duplicateGroupsCount'] as num?)?.toInt() ?? 0,
      duplicateReclaimableBytes:
          (json['duplicateReclaimableBytes'] as num?)?.toInt() ?? 0,
      ratingDistribution: (json['ratingDistribution'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(
            (e) => (
              rating: (e['rating'] as num?)?.toInt() ?? 0,
              count: (e['count'] as num?)?.toInt() ?? 0,
            ),
          )
          .toList(),
      topics: (json['topics'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(SmartTopicSummary.fromJson)
          .toList(),
      places: (json['places'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(PlaceSummary.fromJson)
          .toList(),
      geotaggedPendingPlacesCount:
          (json['geotaggedPendingPlacesCount'] as num?)?.toInt() ?? 0,
      gear: GearStatsSummary.fromJson(json['gear'] as Map<String, dynamic>?),
      topTags: (json['topTags'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(TagRecord.fromJson)
          .toList(),
      topPeople: (json['topPeople'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(PersonSummaryRecord.fromJson)
          .toList(),
      totalTagsCount: (json['totalTagsCount'] as num?)?.toInt(),
      totalPeopleCount: (json['totalPeopleCount'] as num?)?.toInt(),
      totalPlacesCount: (json['totalPlacesCount'] as num?)?.toInt(),
      unassignedFacesCount:
          (json['unassignedFacesCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class MomentCoverSummary {
  const MomentCoverSummary({
    required this.id,
    required this.kind,
    required this.title,
    required this.subtitle,
    required this.coverMediaId,
    this.coverAspectRatio,
    required this.coverMediaType,
    required this.itemCount,
    required this.dateFrom,
    required this.dateTo,
    this.yearsAgo,
    this.locationLabel,
  });

  final String id;
  final MomentKind kind;
  final String title;
  final String subtitle;
  final String coverMediaId;
  final double? coverAspectRatio;
  final MediaType coverMediaType;
  final int itemCount;
  final String dateFrom;
  final String dateTo;
  final int? yearsAgo;
  final String? locationLabel;

  factory MomentCoverSummary.fromJson(Map<String, dynamic> json) {
    return MomentCoverSummary(
      id: json['id'] as String,
      kind: MomentKind.fromValue(json['kind'] as String?),
      title: json['title'] as String? ?? '',
      subtitle: json['subtitle'] as String? ?? '',
      coverMediaId: json['coverMediaId'] as String? ?? '',
      coverAspectRatio: (json['coverAspectRatio'] as num?)?.toDouble(),
      coverMediaType: MediaType.fromValue(json['coverMediaType'] as String?),
      itemCount: (json['itemCount'] as num?)?.toInt() ?? 0,
      dateFrom: json['dateFrom'] as String? ?? '',
      dateTo: json['dateTo'] as String? ?? '',
      yearsAgo: (json['yearsAgo'] as num?)?.toInt(),
      locationLabel: json['locationLabel'] as String?,
    );
  }
}

class MomentsListResponse {
  const MomentsListResponse({
    required this.moments,
    required this.dismissedCount,
  });

  final List<MomentCoverSummary> moments;
  final int dismissedCount;

  factory MomentsListResponse.fromJson(Map<String, dynamic> json) {
    return MomentsListResponse(
      moments: (json['moments'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MomentCoverSummary.fromJson)
          .toList(),
      dismissedCount: (json['dismissedCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class MomentDetailResponse {
  const MomentDetailResponse({
    required this.moment,
    required this.groups,
    this.nextCursor,
    required this.hasMore,
    required this.totalItems,
  });

  final MomentCoverSummary moment;
  final List<MediaTimelineGroup> groups;
  final String? nextCursor;
  final bool hasMore;
  final int totalItems;

  factory MomentDetailResponse.fromJson(Map<String, dynamic> json) {
    return MomentDetailResponse(
      moment: MomentCoverSummary.fromJson(
        json['moment'] as Map<String, dynamic>,
      ),
      groups: (json['groups'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MediaTimelineGroup.fromJson)
          .toList(),
      nextCursor: json['nextCursor'] as String?,
      hasMore: json['hasMore'] as bool? ?? false,
      totalItems: (json['totalItems'] as num?)?.toInt() ?? 0,
    );
  }
}

class DuplicateGroupRecord {
  const DuplicateGroupRecord({
    required this.hash,
    required this.sizeBytes,
    required this.reclaimableBytes,
    required this.count,
    required this.items,
  });

  final String hash;
  final int sizeBytes;
  final int reclaimableBytes;
  final int count;
  final List<MediaItemRecord> items;

  factory DuplicateGroupRecord.fromJson(Map<String, dynamic> json) {
    return DuplicateGroupRecord(
      hash: json['hash'] as String? ?? '',
      sizeBytes: (json['sizeBytes'] as num?)?.toInt() ?? 0,
      reclaimableBytes: (json['reclaimableBytes'] as num?)?.toInt() ?? 0,
      count: (json['count'] as num?)?.toInt() ?? 0,
      items: (json['items'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MediaItemRecord.fromJson)
          .toList(),
    );
  }
}

class DuplicatesResponse {
  const DuplicatesResponse({
    this.groups = const [],
    this.totalGroups = 0,
    this.totalDuplicateFiles = 0,
    this.totalReclaimableBytes = 0,
    this.unhashedCount = 0,
  });

  final List<DuplicateGroupRecord> groups;
  final int totalGroups;
  final int totalDuplicateFiles;
  final int totalReclaimableBytes;
  final int unhashedCount;

  factory DuplicatesResponse.fromJson(Map<String, dynamic> json) {
    return DuplicatesResponse(
      groups: (json['groups'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(DuplicateGroupRecord.fromJson)
          .toList(),
      totalGroups: (json['totalGroups'] as num?)?.toInt() ?? 0,
      totalDuplicateFiles: (json['totalDuplicateFiles'] as num?)?.toInt() ?? 0,
      totalReclaimableBytes:
          (json['totalReclaimableBytes'] as num?)?.toInt() ?? 0,
      unhashedCount: (json['unhashedCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class NearDuplicateGroupRecord {
  const NearDuplicateGroupRecord({
    required this.id,
    required this.kind,
    this.similarity,
    required this.reclaimableBytes,
    required this.count,
    required this.items,
  });

  final String id;
  final String kind;
  final double? similarity;
  final int reclaimableBytes;
  final int count;
  final List<MediaItemRecord> items;

  bool get isVisual => kind == 'visual';

  factory NearDuplicateGroupRecord.fromJson(Map<String, dynamic> json) {
    return NearDuplicateGroupRecord(
      id: json['id'] as String? ?? '',
      kind: json['kind'] as String? ?? 'burst',
      similarity: (json['similarity'] as num?)?.toDouble(),
      reclaimableBytes: (json['reclaimableBytes'] as num?)?.toInt() ?? 0,
      count: (json['count'] as num?)?.toInt() ?? 0,
      items: (json['items'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MediaItemRecord.fromJson)
          .toList(),
    );
  }
}

class NearDuplicatesResponse {
  const NearDuplicatesResponse({
    this.groups = const [],
    this.totalGroups = 0,
    this.totalExtraItems = 0,
    this.totalReclaimableBytes = 0,
    this.hasEmbeddings = false,
  });

  final List<NearDuplicateGroupRecord> groups;
  final int totalGroups;
  final int totalExtraItems;
  final int totalReclaimableBytes;
  final bool hasEmbeddings;

  factory NearDuplicatesResponse.fromJson(Map<String, dynamic> json) {
    return NearDuplicatesResponse(
      groups: (json['groups'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(NearDuplicateGroupRecord.fromJson)
          .toList(),
      totalGroups: (json['totalGroups'] as num?)?.toInt() ?? 0,
      totalExtraItems: (json['totalExtraItems'] as num?)?.toInt() ?? 0,
      totalReclaimableBytes:
          (json['totalReclaimableBytes'] as num?)?.toInt() ?? 0,
      hasEmbeddings: json['hasEmbeddings'] as bool? ?? false,
    );
  }
}

class BackfillHashesResult {
  const BackfillHashesResult({
    this.scannedCount = 0,
    this.updatedCount = 0,
    this.errorsCount = 0,
  });

  final int scannedCount;
  final int updatedCount;
  final int errorsCount;

  factory BackfillHashesResult.fromJson(Map<String, dynamic> json) {
    return BackfillHashesResult(
      scannedCount: (json['scannedCount'] as num?)?.toInt() ?? 0,
      updatedCount: (json['updatedCount'] as num?)?.toInt() ?? 0,
      errorsCount: (json['errorsCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class PixelDuplicateGroupRecord {
  const PixelDuplicateGroupRecord({
    required this.id,
    required this.perceptualHash,
    required this.similarity,
    required this.hammingDistance,
    required this.reclaimableBytes,
    required this.count,
    required this.items,
  });

  final String id;
  final String perceptualHash;
  final double similarity;
  final int hammingDistance;
  final int reclaimableBytes;
  final int count;
  final List<MediaItemRecord> items;

  factory PixelDuplicateGroupRecord.fromJson(Map<String, dynamic> json) {
    return PixelDuplicateGroupRecord(
      id: json['id'] as String? ?? '',
      perceptualHash: json['perceptualHash'] as String? ?? '',
      similarity: (json['similarity'] as num?)?.toDouble() ?? 1.0,
      hammingDistance: (json['hammingDistance'] as num?)?.toInt() ?? 0,
      reclaimableBytes: (json['reclaimableBytes'] as num?)?.toInt() ?? 0,
      count: (json['count'] as num?)?.toInt() ?? 0,
      items: (json['items'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MediaItemRecord.fromJson)
          .toList(),
    );
  }
}

class PixelDuplicatesResponse {
  const PixelDuplicatesResponse({
    this.groups = const [],
    this.totalGroups = 0,
    this.totalExtraItems = 0,
    this.totalReclaimableBytes = 0,
    this.unhashedCount = 0,
  });

  final List<PixelDuplicateGroupRecord> groups;
  final int totalGroups;
  final int totalExtraItems;
  final int totalReclaimableBytes;
  final int unhashedCount;

  factory PixelDuplicatesResponse.fromJson(Map<String, dynamic> json) {
    return PixelDuplicatesResponse(
      groups: (json['groups'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(PixelDuplicateGroupRecord.fromJson)
          .toList(),
      totalGroups: (json['totalGroups'] as num?)?.toInt() ?? 0,
      totalExtraItems: (json['totalExtraItems'] as num?)?.toInt() ?? 0,
      totalReclaimableBytes:
          (json['totalReclaimableBytes'] as num?)?.toInt() ?? 0,
      unhashedCount: (json['unhashedCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class BackfillPerceptualHashesResult {
  const BackfillPerceptualHashesResult({
    this.scannedCount = 0,
    this.updatedCount = 0,
    this.flatSkippedCount = 0,
    this.errorsCount = 0,
  });

  final int scannedCount;
  final int updatedCount;
  final int flatSkippedCount;
  final int errorsCount;

  factory BackfillPerceptualHashesResult.fromJson(Map<String, dynamic> json) {
    return BackfillPerceptualHashesResult(
      scannedCount: (json['scannedCount'] as num?)?.toInt() ?? 0,
      updatedCount: (json['updatedCount'] as num?)?.toInt() ?? 0,
      flatSkippedCount: (json['flatSkippedCount'] as num?)?.toInt() ?? 0,
      errorsCount: (json['errorsCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class DismissDuplicateGroupResponse {
  const DismissDuplicateGroupResponse({
    this.dismissedPairsCount = 0,
  });

  final int dismissedPairsCount;

  factory DismissDuplicateGroupResponse.fromJson(Map<String, dynamic> json) {
    return DismissDuplicateGroupResponse(
      dismissedPairsCount:
          (json['dismissedPairsCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class UnassignedFaceRecord {
  const UnassignedFaceRecord({
    required this.id,
    required this.mediaId,
    required this.filename,
    this.confidence,
    this.createdAt = '',
  });

  final String id;
  final String mediaId;
  final String filename;
  final double? confidence;
  final String createdAt;

  factory UnassignedFaceRecord.fromJson(Map<String, dynamic> json) {
    return UnassignedFaceRecord(
      id: json['id'] as String,
      mediaId: json['mediaId'] as String,
      filename: json['filename'] as String? ?? '',
      confidence: (json['confidence'] as num?)?.toDouble(),
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class UnassignedFacesPage {
  const UnassignedFacesPage({
    this.items = const [],
    this.total = 0,
    this.hasNext = false,
  });

  final List<UnassignedFaceRecord> items;
  final int total;
  final bool hasNext;
}
