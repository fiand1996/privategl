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
