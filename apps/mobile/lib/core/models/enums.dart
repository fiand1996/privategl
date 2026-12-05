// Mirrors packages/contracts/src/enums.ts

enum UserRole {
  admin('admin'),
  user('user');

  const UserRole(this.value);
  final String value;

  static UserRole fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => UserRole.user,
      );
}

enum UserStatus {
  active('active'),
  suspended('suspended');

  const UserStatus(this.value);
  final String value;

  static UserStatus fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => UserStatus.active,
      );
}

enum SpaceRole {
  owner('owner'),
  editor('editor'),
  viewer('viewer');

  const SpaceRole(this.value);
  final String value;

  static SpaceRole fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => SpaceRole.viewer,
      );
}

enum MediaType {
  photo('photo'),
  video('video');

  const MediaType(this.value);
  final String value;

  static MediaType fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => MediaType.photo,
      );
}

enum MediaTimelineView {
  library('library'),
  archive('archive'),
  trash('trash');

  const MediaTimelineView(this.value);
  final String value;
}

enum AlbumType {
  directory('directory'),
  virtual('virtual'),
  smart('smart');

  const AlbumType(this.value);
  final String value;

  static AlbumType fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => AlbumType.virtual,
      );
}

enum AlbumSortBy {
  createdAt('createdAt', 'Newest First'),
  name('name', 'Name (A-Z)'),
  updatedAt('updatedAt', 'Recently Updated');

  const AlbumSortBy(this.value, this.label);
  final String value;
  final String label;
}

enum SortOrder {
  asc('asc'),
  desc('desc');

  const SortOrder(this.value);
  final String value;
}

enum MediaTopic {
  panoramas('panoramas'),
  sphere360('sphere-360'),
  vertical('vertical'),
  portraits('portraits'),
  raw('raw'),
  geotagged('geotagged'),
  longExposure('long-exposure'),
  night('night'),
  videos('videos');

  const MediaTopic(this.value);
  final String value;

  static MediaTopic? fromValue(String? raw) {
    for (final v in values) {
      if (v.value == raw) return v;
    }
    return null;
  }
}

enum MediaSearchType {
  context('context', 'Context'),
  filename('filename', 'File Name'),
  description('description', 'Description'),
  path('path', 'Full Path'),
  semantic('semantic', 'Visual / ML');

  const MediaSearchType(this.value, this.label);
  final String value;
  final String label;
}

enum DateGrouping {
  day('day'),
  month('month'),
  year('year');

  const DateGrouping(this.value);
  final String value;
}

enum ScanStatus {
  idle('idle'),
  scanning('scanning'),
  completed('completed'),
  failed('failed');

  const ScanStatus(this.value);
  final String value;

  static ScanStatus fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => ScanStatus.idle,
      );
}

enum ScanType {
  incremental('incremental'),
  full('full');

  const ScanType(this.value);
  final String value;
}

enum MomentKind {
  onThisDay('on_this_day', 'On This Day'),
  trip('trip', 'Trip'),
  monthlyHighlight('monthly_highlight', 'Highlight'),
  recentHighlight('recent_highlight', 'Recent');

  const MomentKind(this.value, this.label);
  final String value;
  final String label;

  static MomentKind fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => MomentKind.recentHighlight,
      );
}

enum SpaceMlPreset {
  off('off'),
  photography('photography'),
  documents('documents'),
  illustration('illustration'),
  custom('custom');

  const SpaceMlPreset(this.value);
  final String value;

  static SpaceMlPreset fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => SpaceMlPreset.off,
      );
}

enum FolderSortOption {
  nameAsc('name-asc', 'Name (A-Z)'),
  nameDesc('name-desc', 'Name (Z-A)'),
  newest('newest', 'Newest First'),
  largest('largest', 'Largest First');

  const FolderSortOption(this.value, this.label);
  final String value;
  final String label;
}
