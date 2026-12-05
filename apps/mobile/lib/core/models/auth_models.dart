import 'enums.dart';

enum AppThemePreference {
  dark('dark', 'Dark'),
  light('light', 'Light'),
  system('system', 'System');

  const AppThemePreference(this.value, this.label);
  final String value;
  final String label;

  static AppThemePreference fromValue(String? raw) {
    return AppThemePreference.values.firstWhere(
      (e) => e.value == raw,
      orElse: () => AppThemePreference.dark,
    );
  }
}

enum AccentPresetOption {
  blue('blue', 'Blue'),
  cyan('cyan', 'Cyan'),
  emerald('emerald', 'Emerald'),
  indigo('indigo', 'Indigo'),
  violet('violet', 'Violet'),
  amber('amber', 'Amber'),
  rose('rose', 'Rose'),
  sage('sage', 'Sage'),
  monochrome('monochrome', 'Mono'),
  custom('custom', 'Custom');

  const AccentPresetOption(this.value, this.label);
  final String value;
  final String label;

  static AccentPresetOption fromValue(String? raw) {
    return AccentPresetOption.values.firstWhere(
      (e) => e.value == raw,
      orElse: () => AccentPresetOption.blue,
    );
  }
}

enum UiDensityOption {
  comfortable('comfortable', 'Comfortable'),
  compact('compact', 'Compact');

  const UiDensityOption(this.value, this.label);
  final String value;
  final String label;

  static UiDensityOption fromValue(String? raw) {
    return UiDensityOption.values.firstWhere(
      (e) => e.value == raw,
      orElse: () => UiDensityOption.comfortable,
    );
  }
}

class AppearanceSettingsModel {
  const AppearanceSettingsModel({
    this.theme = AppThemePreference.dark,
    this.accent = AccentPresetOption.blue,
    this.customAccent = '#4250af',
    this.density = UiDensityOption.comfortable,
  });

  static const defaults = AppearanceSettingsModel();

  final AppThemePreference theme;
  final AccentPresetOption accent;
  final String customAccent;
  final UiDensityOption density;

  factory AppearanceSettingsModel.fromJson(Map<String, dynamic> json) {
    final rawHex = json['customAccent'] as String?;
    final validHex = rawHex != null && RegExp(r'^#[\da-fA-F]{6}$').hasMatch(rawHex)
        ? rawHex
        : defaults.customAccent;
    return AppearanceSettingsModel(
      theme: AppThemePreference.fromValue(json['theme'] as String?),
      accent: AccentPresetOption.fromValue(json['accent'] as String?),
      customAccent: validHex,
      density: UiDensityOption.fromValue(json['density'] as String?),
    );
  }

  Map<String, dynamic> toJson() => {
        'theme': theme.value,
        'accent': accent.value,
        'customAccent': customAccent,
        'density': density.value,
      };

  AppearanceSettingsModel copyWith({
    AppThemePreference? theme,
    AccentPresetOption? accent,
    String? customAccent,
    UiDensityOption? density,
  }) {
    return AppearanceSettingsModel(
      theme: theme ?? this.theme,
      accent: accent ?? this.accent,
      customAccent: customAccent ?? this.customAccent,
      density: density ?? this.density,
    );
  }

  @override
  bool operator ==(Object other) {
    return identical(this, other) ||
        other is AppearanceSettingsModel &&
            other.theme == theme &&
            other.accent == accent &&
            other.customAccent.toLowerCase() == customAccent.toLowerCase() &&
            other.density == density;
  }

  @override
  int get hashCode =>
      Object.hash(theme, accent, customAccent.toLowerCase(), density);
}

class UserSessionRecord {
  const UserSessionRecord({
    required this.id,
    required this.deviceLabel,
    this.userAgent,
    this.ipAddress,
    required this.isCurrent,
    required this.lastActiveAt,
    required this.createdAt,
    required this.expiresAt,
  });

  final String id;
  final String deviceLabel;
  final String? userAgent;
  final String? ipAddress;
  final bool isCurrent;
  final DateTime? lastActiveAt;
  final DateTime? createdAt;
  final DateTime? expiresAt;

  factory UserSessionRecord.fromJson(Map<String, dynamic> json) {
    return UserSessionRecord(
      id: json['id'] as String,
      deviceLabel: json['deviceLabel'] as String? ?? 'Unknown device',
      userAgent: json['userAgent'] as String?,
      ipAddress: json['ipAddress'] as String?,
      isCurrent: json['isCurrent'] as bool? ?? false,
      lastActiveAt: DateTime.tryParse(json['lastActiveAt'] as String? ?? ''),
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? ''),
      expiresAt: DateTime.tryParse(json['expiresAt'] as String? ?? ''),
    );
  }
}

class AuthUser {
  const AuthUser({
    required this.id,
    required this.username,
    this.email,
    required this.role,
    required this.status,
    this.twoFactorEnabled = false,
    this.appearance,
  });

  final String id;
  final String username;
  final String? email;
  final UserRole role;
  final UserStatus status;
  final bool twoFactorEnabled;
  final AppearanceSettingsModel? appearance;

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    final rawAppearance = json['appearance'];
    return AuthUser(
      id: json['id'] as String,
      username: json['username'] as String,
      email: json['email'] as String?,
      role: UserRole.fromValue(json['role'] as String?),
      status: UserStatus.fromValue(json['status'] as String?),
      twoFactorEnabled: json['twoFactorEnabled'] as bool? ?? false,
      appearance: rawAppearance is Map<String, dynamic>
          ? AppearanceSettingsModel.fromJson(rawAppearance)
          : null,
    );
  }
}

class LoginOutcome {
  const LoginOutcome({
    required this.requiresTwoFactor,
    this.challengeToken,
    this.token,
    this.refreshToken,
    this.user,
  });

  final bool requiresTwoFactor;
  final String? challengeToken;
  final String? token;
  final String? refreshToken;
  final AuthUser? user;

  factory LoginOutcome.fromJson(Map<String, dynamic> json) {
    final requires2fa = json['requiresTwoFactor'] as bool? ?? false;
    if (requires2fa) {
      return LoginOutcome(
        requiresTwoFactor: true,
        challengeToken: json['challengeToken'] as String?,
      );
    }
    return LoginOutcome(
      requiresTwoFactor: false,
      token: json['token'] as String?,
      refreshToken: json['refreshToken'] as String?,
      user: json['user'] is Map<String, dynamic>
          ? AuthUser.fromJson(json['user'] as Map<String, dynamic>)
          : null,
    );
  }
}

class OidcPublicConfig {
  const OidcPublicConfig({
    this.enabled = false,
    this.displayName = 'SSO',
  });

  final bool enabled;
  final String displayName;

  factory OidcPublicConfig.fromJson(Map<String, dynamic> json) {
    final name = (json['displayName'] as String?)?.trim();
    return OidcPublicConfig(
      enabled: json['enabled'] as bool? ?? false,
      displayName: (name != null && name.isNotEmpty) ? name : 'SSO',
    );
  }
}

enum CompatibilityLevel {
  compatible,
  mobileUpdateRecommended,
  mobileUpdateRequired,
  serverTooOld,
  unknown,
}

class MobileReleaseInfo {
  const MobileReleaseInfo({
    required this.tagName,
    required this.version,
    required this.releaseUrl,
    this.apkDownloadUrl,
    this.releaseName,
    this.publishedAt,
  });

  final String tagName;
  final String version;
  final String releaseUrl;
  final String? apkDownloadUrl;
  final String? releaseName;
  final String? publishedAt;

  Map<String, dynamic> toJson() => {
        'tagName': tagName,
        'version': version,
        'releaseUrl': releaseUrl,
        'apkDownloadUrl': apkDownloadUrl,
        'releaseName': releaseName,
        'publishedAt': publishedAt,
      };

  factory MobileReleaseInfo.fromJson(Map<String, dynamic> json) {
    return MobileReleaseInfo(
      tagName: json['tagName'] as String? ?? '',
      version: json['version'] as String? ?? '0.0.0',
      releaseUrl: json['releaseUrl'] as String? ?? '',
      apkDownloadUrl: json['apkDownloadUrl'] as String?,
      releaseName: json['releaseName'] as String?,
      publishedAt: json['publishedAt'] as String?,
    );
  }
}

class HealthCheckStatus {
  const HealthCheckStatus({
    required this.status,
    required this.version,
    this.apiVersion = 1,
    this.minMobileVersion,
    this.recommendedMobileVersion,
  });

  final String status;
  final String version;
  final int apiVersion;
  final String? minMobileVersion;
  final String? recommendedMobileVersion;

  factory HealthCheckStatus.fromJson(Map<String, dynamic> json) {
    return HealthCheckStatus(
      status: json['status'] as String? ?? 'unknown',
      version: json['version'] as String? ?? '0.0.0',
      apiVersion: (json['apiVersion'] as num?)?.toInt() ?? 1,
      minMobileVersion: json['minMobileVersion'] as String?,
      recommendedMobileVersion: json['recommendedMobileVersion'] as String?,
    );
  }
}
