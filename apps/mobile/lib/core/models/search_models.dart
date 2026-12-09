class GearFilterCombination {
  const GearFilterCombination({
    this.make,
    this.model,
    this.lens,
  });

  final String? make;
  final String? model;
  final String? lens;

  factory GearFilterCombination.fromJson(Map<String, dynamic> json) {
    return GearFilterCombination(
      make: json['make'] as String?,
      model: json['model'] as String?,
      lens: json['lens'] as String?,
    );
  }
}

class MediaGearFilterOptionsResponse {
  const MediaGearFilterOptionsResponse({
    this.makes = const [],
    this.models = const [],
    this.lenses = const [],
    this.combinations = const [],
  });

  final List<String> makes;
  final List<String> models;
  final List<String> lenses;
  final List<GearFilterCombination> combinations;

  factory MediaGearFilterOptionsResponse.fromJson(Map<String, dynamic> json) {
    return MediaGearFilterOptionsResponse(
      makes: (json['makes'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      models: (json['models'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      lenses: (json['lenses'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      combinations: (json['combinations'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(GearFilterCombination.fromJson)
          .toList(),
    );
  }
}

class LocationFilterCombination {
  const LocationFilterCombination({
    this.country,
    this.state,
    this.city,
  });

  final String? country;
  final String? state;
  final String? city;

  factory LocationFilterCombination.fromJson(Map<String, dynamic> json) {
    return LocationFilterCombination(
      country: json['country'] as String?,
      state: json['state'] as String?,
      city: json['city'] as String?,
    );
  }
}

class MediaLocationFilterOptionsResponse {
  const MediaLocationFilterOptionsResponse({
    this.countries = const [],
    this.states = const [],
    this.cities = const [],
    this.combinations = const [],
  });

  final List<String> countries;
  final List<String> states;
  final List<String> cities;
  final List<LocationFilterCombination> combinations;

  factory MediaLocationFilterOptionsResponse.fromJson(
    Map<String, dynamic> json,
  ) {
    return MediaLocationFilterOptionsResponse(
      countries: (json['countries'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      states: (json['states'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      cities: (json['cities'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      combinations: (json['combinations'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(LocationFilterCombination.fromJson)
          .toList(),
    );
  }
}

class MlQueueCounts {
  const MlQueueCounts({
    this.waiting = 0,
    this.active = 0,
    this.failed = 0,
  });

  final int waiting;
  final int active;
  final int failed;

  factory MlQueueCounts.fromJson(Map<String, dynamic> json) {
    return MlQueueCounts(
      waiting: (json['waiting'] as num?)?.toInt() ?? 0,
      active: (json['active'] as num?)?.toInt() ?? 0,
      failed: (json['failed'] as num?)?.toInt() ?? 0,
    );
  }
}

class MlSpaceStats {
  const MlSpaceStats({
    this.semanticEnabledInSpace = false,
    this.totalActiveMedia = 0,
    this.embeddedCount = 0,
    this.pendingCount = 0,
    this.facesEnabledInSpace = false,
    this.totalPhotosInSpace = 0,
    this.facesScannedCount = 0,
    this.facesPendingCount = 0,
    this.ocrEnabledInSpace = false,
    this.ocrScannedCount = 0,
    this.ocrPendingCount = 0,
    this.illustrationTaggerEnabledInSpace = false,
    this.illustrationTaggedCount = 0,
    this.illustrationPendingCount = 0,
    this.autoTagsEnabledInSpace = false,
    this.autoTaggedCount = 0,
    this.autoTagsPendingCount = 0,
  });

  final bool semanticEnabledInSpace;
  final int totalActiveMedia;
  final int embeddedCount;
  final int pendingCount;
  final bool facesEnabledInSpace;
  final int totalPhotosInSpace;
  final int facesScannedCount;
  final int facesPendingCount;
  final bool ocrEnabledInSpace;
  final int ocrScannedCount;
  final int ocrPendingCount;
  final bool illustrationTaggerEnabledInSpace;
  final int illustrationTaggedCount;
  final int illustrationPendingCount;
  final bool autoTagsEnabledInSpace;
  final int autoTaggedCount;
  final int autoTagsPendingCount;

  int get totalPending =>
      (semanticEnabledInSpace ? pendingCount : 0) +
      (facesEnabledInSpace ? facesPendingCount : 0) +
      (ocrEnabledInSpace ? ocrPendingCount : 0) +
      (illustrationTaggerEnabledInSpace ? illustrationPendingCount : 0) +
      (autoTagsEnabledInSpace ? autoTagsPendingCount : 0);

  factory MlSpaceStats.fromJson(Map<String, dynamic> json) {
    return MlSpaceStats(
      semanticEnabledInSpace:
          json['semanticEnabledInSpace'] as bool? ?? false,
      totalActiveMedia: (json['totalActiveMedia'] as num?)?.toInt() ?? 0,
      embeddedCount: (json['embeddedCount'] as num?)?.toInt() ?? 0,
      pendingCount: (json['pendingCount'] as num?)?.toInt() ?? 0,
      facesEnabledInSpace: json['facesEnabledInSpace'] as bool? ?? false,
      totalPhotosInSpace: (json['totalPhotosInSpace'] as num?)?.toInt() ?? 0,
      facesScannedCount: (json['facesScannedCount'] as num?)?.toInt() ?? 0,
      facesPendingCount: (json['facesPendingCount'] as num?)?.toInt() ?? 0,
      ocrEnabledInSpace: json['ocrEnabledInSpace'] as bool? ?? false,
      ocrScannedCount: (json['ocrScannedCount'] as num?)?.toInt() ?? 0,
      ocrPendingCount: (json['ocrPendingCount'] as num?)?.toInt() ?? 0,
      illustrationTaggerEnabledInSpace:
          json['illustrationTaggerEnabledInSpace'] as bool? ?? false,
      illustrationTaggedCount:
          (json['illustrationTaggedCount'] as num?)?.toInt() ?? 0,
      illustrationPendingCount:
          (json['illustrationPendingCount'] as num?)?.toInt() ?? 0,
      autoTagsEnabledInSpace:
          json['autoTagsEnabledInSpace'] as bool? ?? false,
      autoTaggedCount: (json['autoTaggedCount'] as num?)?.toInt() ?? 0,
      autoTagsPendingCount:
          (json['autoTagsPendingCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class MlTextFallbackStatus {
  const MlTextFallbackStatus({
    this.configured = false,
    this.serviceUrl,
    this.online = false,
    this.device,
    this.model,
    this.modelLoaded = false,
    this.active = false,
    this.compatibleWithSpace = true,
  });

  final bool configured;
  final String? serviceUrl;
  final bool online;
  final String? device;
  final String? model;
  final bool modelLoaded;
  final bool active;
  final bool compatibleWithSpace;

  factory MlTextFallbackStatus.fromJson(Map<String, dynamic> json) {
    return MlTextFallbackStatus(
      configured: json['configured'] as bool? ?? false,
      serviceUrl: json['serviceUrl'] as String?,
      online: json['online'] as bool? ?? false,
      device: json['device'] as String?,
      model: json['model'] as String?,
      modelLoaded: json['modelLoaded'] as bool? ?? false,
      active: json['active'] as bool? ?? false,
      compatibleWithSpace: json['compatibleWithSpace'] as bool? ?? true,
    );
  }
}

class MlEngineStatusResponse {
  const MlEngineStatusResponse({
    this.enabled = false,
    this.autoProcess = false,
    this.online = false,
    this.semanticSearchAvailable = false,
    this.textFallback,
    this.device,
    this.gpuName,
    this.vramAllocatedMb,
    this.vramTotalMb,
    this.model,
    this.modelLoaded = false,
    this.queuePaused = false,
    this.queueCounts = const MlQueueCounts(),
    this.spaceStats = const MlSpaceStats(),
  });

  final bool enabled;
  final bool autoProcess;
  final bool online;
  final bool semanticSearchAvailable;
  final MlTextFallbackStatus? textFallback;
  final String? device;
  final String? gpuName;
  final int? vramAllocatedMb;
  final int? vramTotalMb;
  final String? model;
  final bool modelLoaded;
  final bool queuePaused;
  final MlQueueCounts queueCounts;
  final MlSpaceStats spaceStats;

  factory MlEngineStatusResponse.fromJson(Map<String, dynamic> json) {
    final online = json['online'] as bool? ?? false;
    final enabled = json['enabled'] as bool? ?? false;
    final textFallback = json['textFallback'] is Map<String, dynamic>
        ? MlTextFallbackStatus.fromJson(
            json['textFallback'] as Map<String, dynamic>,
          )
        : null;
    final semanticAvailable = json['semanticSearchAvailable'] as bool? ??
        (enabled && (online || (textFallback?.active ?? false)));

    return MlEngineStatusResponse(
      enabled: enabled,
      autoProcess: json['autoProcess'] as bool? ?? false,
      online: online,
      semanticSearchAvailable: semanticAvailable,
      textFallback: textFallback,
      device: json['device'] as String?,
      gpuName: json['gpuName'] as String?,
      vramAllocatedMb: (json['vramAllocatedMb'] as num?)?.toInt(),
      vramTotalMb: (json['vramTotalMb'] as num?)?.toInt(),
      model: json['model'] as String?,
      modelLoaded: json['modelLoaded'] as bool? ?? false,
      queuePaused: json['queuePaused'] as bool? ?? false,
      queueCounts: json['queueCounts'] is Map<String, dynamic>
          ? MlQueueCounts.fromJson(json['queueCounts'] as Map<String, dynamic>)
          : const MlQueueCounts(),
      spaceStats: json['spaceStats'] is Map<String, dynamic>
          ? MlSpaceStats.fromJson(json['spaceStats'] as Map<String, dynamic>)
          : const MlSpaceStats(),
    );
  }
}
