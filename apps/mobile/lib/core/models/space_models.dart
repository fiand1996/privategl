import 'enums.dart';

class SpaceMlConfig {
  const SpaceMlConfig({
    required this.preset,
    required this.enableSemanticSearch,
    required this.enableOcr,
    required this.enableFaceDetection,
    required this.enableIllustrationTagger,
    required this.enableAutoTags,
  });

  final SpaceMlPreset preset;
  final bool enableSemanticSearch;
  final bool enableOcr;
  final bool enableFaceDetection;
  final bool enableIllustrationTagger;
  final bool enableAutoTags;

  factory SpaceMlConfig.forPreset(
    SpaceMlPreset preset, {
    SpaceMlConfig? prev,
  }) {
    switch (preset) {
      case SpaceMlPreset.photography:
        return SpaceMlConfig(
          preset: preset,
          enableSemanticSearch: true,
          enableOcr: false,
          enableFaceDetection: true,
          enableIllustrationTagger: false,
          enableAutoTags: true,
        );
      case SpaceMlPreset.documents:
        return SpaceMlConfig(
          preset: preset,
          enableSemanticSearch: true,
          enableOcr: true,
          enableFaceDetection: false,
          enableIllustrationTagger: false,
          enableAutoTags: true,
        );
      case SpaceMlPreset.illustration:
        return SpaceMlConfig(
          preset: preset,
          enableSemanticSearch: true,
          enableOcr: false,
          enableFaceDetection: false,
          enableIllustrationTagger: true,
          enableAutoTags: false,
        );
      case SpaceMlPreset.custom:
        return SpaceMlConfig(
          preset: preset,
          enableSemanticSearch: prev?.enableSemanticSearch ?? true,
          enableOcr: prev?.enableOcr ?? false,
          enableFaceDetection: prev?.enableFaceDetection ?? false,
          enableIllustrationTagger: prev?.enableIllustrationTagger ?? false,
          enableAutoTags: prev?.enableAutoTags ?? false,
        );
      case SpaceMlPreset.off:
        return const SpaceMlConfig(
          preset: SpaceMlPreset.off,
          enableSemanticSearch: false,
          enableOcr: false,
          enableFaceDetection: false,
          enableIllustrationTagger: false,
          enableAutoTags: false,
        );
    }
  }

  SpaceMlConfig copyWith({
    SpaceMlPreset? preset,
    bool? enableSemanticSearch,
    bool? enableOcr,
    bool? enableFaceDetection,
    bool? enableIllustrationTagger,
    bool? enableAutoTags,
  }) {
    return SpaceMlConfig(
      preset: preset ?? this.preset,
      enableSemanticSearch: enableSemanticSearch ?? this.enableSemanticSearch,
      enableOcr: enableOcr ?? this.enableOcr,
      enableFaceDetection: enableFaceDetection ?? this.enableFaceDetection,
      enableIllustrationTagger:
          enableIllustrationTagger ?? this.enableIllustrationTagger,
      enableAutoTags: enableAutoTags ?? this.enableAutoTags,
    );
  }

  Map<String, dynamic> toJson() => {
        'preset': preset.value,
        'enableSemanticSearch': enableSemanticSearch,
        'enableOcr': enableOcr,
        'enableFaceDetection': enableFaceDetection,
        'enableIllustrationTagger': enableIllustrationTagger,
        'enableAutoTags': enableAutoTags,
      };

  factory SpaceMlConfig.fromJson(Map<String, dynamic> json) {
    return SpaceMlConfig(
      preset: SpaceMlPreset.fromValue(json['preset'] as String?),
      enableSemanticSearch: json['enableSemanticSearch'] as bool? ?? false,
      enableOcr: json['enableOcr'] as bool? ?? false,
      enableFaceDetection: json['enableFaceDetection'] as bool? ?? false,
      enableIllustrationTagger:
          json['enableIllustrationTagger'] as bool? ?? false,
      enableAutoTags: json['enableAutoTags'] as bool? ?? false,
    );
  }
}

class SpaceRecord {
  const SpaceRecord({
    required this.id,
    required this.name,
    this.description,
    required this.isDefault,
    required this.role,
    required this.libraryCount,
    required this.memberCount,
    required this.mlConfig,
  });

  final String id;
  final String name;
  final String? description;
  final bool isDefault;
  final SpaceRole role;
  final int libraryCount;
  final int memberCount;
  final SpaceMlConfig mlConfig;

  factory SpaceRecord.fromJson(Map<String, dynamic> json) {
    return SpaceRecord(
      id: json['id'] as String,
      name: json['name'] as String,
      description: json['description'] as String?,
      isDefault: json['isDefault'] as bool? ?? false,
      role: SpaceRole.fromValue(json['role'] as String?),
      libraryCount: (json['libraryCount'] as num?)?.toInt() ?? 0,
      memberCount: (json['memberCount'] as num?)?.toInt() ?? 0,
      mlConfig: json['mlConfig'] is Map<String, dynamic>
          ? SpaceMlConfig.fromJson(json['mlConfig'] as Map<String, dynamic>)
          : const SpaceMlConfig(
              preset: SpaceMlPreset.off,
              enableSemanticSearch: false,
              enableOcr: false,
              enableFaceDetection: false,
              enableIllustrationTagger: false,
              enableAutoTags: false,
            ),
    );
  }
}
