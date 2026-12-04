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

class MlEngineStatusResponse {
  const MlEngineStatusResponse({
    this.enabled = false,
    this.autoProcess = false,
    this.online = false,
  });

  final bool enabled;
  final bool autoProcess;
  final bool online;

  factory MlEngineStatusResponse.fromJson(Map<String, dynamic> json) {
    return MlEngineStatusResponse(
      enabled: json['enabled'] as bool? ?? false,
      autoProcess: json['autoProcess'] as bool? ?? false,
      online: json['online'] as bool? ?? false,
    );
  }
}
