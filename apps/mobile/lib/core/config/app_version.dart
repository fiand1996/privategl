import 'dart:io';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/auth_models.dart';

const String kMobileAppVersion = String.fromEnvironment(
  'APP_VERSION',
  defaultValue: '1.0.0',
);
const String kMobileBuildNumber = String.fromEnvironment(
  'APP_BUILD_NUMBER',
  defaultValue: '1',
);
const String kMinSupportedServerVersion = '0.6.0';
const String kGithubRepo = 'fiand1996/privategl';

const MethodChannel _appInfoChannel = MethodChannel('dev.privategl.mobile/app_info');

class ParsedSemver {
  const ParsedSemver({
    required this.major,
    required this.minor,
    required this.patch,
    this.prerelease,
  });

  final int major;
  final int minor;
  final int patch;
  final String? prerelease;
}

String normalizeSemverString(String raw) {
  return raw
      .trim()
      .replaceFirst(RegExp(r'^(?:mobile-|ml-)?v', caseSensitive: false), '');
}

ParsedSemver? parseSemver(String raw) {
  final cleaned = normalizeSemverString(raw);
  final match = RegExp(
    r'^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$',
  ).firstMatch(cleaned);
  if (match == null) return null;
  final major = int.tryParse(match.group(1)!);
  final minor = int.tryParse(match.group(2)!);
  final patch = int.tryParse(match.group(3)!);
  if (major == null || minor == null || patch == null) return null;
  return ParsedSemver(
    major: major,
    minor: minor,
    patch: patch,
    prerelease: match.group(4),
  );
}

bool isComparableVersion(String? raw) {
  if (raw == null || raw.trim().isEmpty) return false;
  final parsed = parseSemver(raw);
  if (parsed == null) return false;
  return !(parsed.major == 0 &&
      parsed.minor == 0 &&
      parsed.patch == 0 &&
      parsed.prerelease == null);
}

/// Returns >0 if `a > b`, <0 if `a < b`, 0 if equal (or unparseable fallback).
int compareSemver(String a, String b) {
  final pa = parseSemver(a);
  final pb = parseSemver(b);
  if (pa == null || pb == null) return 0;

  if (pa.major != pb.major) return pa.major - pb.major;
  if (pa.minor != pb.minor) return pa.minor - pb.minor;
  if (pa.patch != pb.patch) return pa.patch - pb.patch;

  if (pa.prerelease == null && pb.prerelease != null) return 1;
  if (pa.prerelease != null && pb.prerelease == null) return -1;
  if (pa.prerelease != null && pb.prerelease != null) {
    return pa.prerelease!.compareTo(pb.prerelease!);
  }
  return 0;
}

CompatibilityLevel evaluateVersionCompatibility({
  required String appVersion,
  HealthCheckStatus? serverHealth,
}) {
  if (serverHealth == null) {
    return CompatibilityLevel.unknown;
  }

  final minMobile = serverHealth.minMobileVersion;
  if (isComparableVersion(minMobile) &&
      isComparableVersion(appVersion) &&
      compareSemver(appVersion, minMobile!) < 0) {
    return CompatibilityLevel.mobileUpdateRequired;
  }

  if (isComparableVersion(serverHealth.version) &&
      compareSemver(serverHealth.version, kMinSupportedServerVersion) < 0) {
    return CompatibilityLevel.serverTooOld;
  }

  final recMobile = serverHealth.recommendedMobileVersion;
  if (isComparableVersion(recMobile) &&
      isComparableVersion(appVersion) &&
      compareSemver(appVersion, recMobile!) < 0) {
    return CompatibilityLevel.mobileUpdateRecommended;
  }

  return CompatibilityLevel.compatible;
}

Future<({String version, String buildNumber})> readNativeAppVersion() async {
  if (Platform.environment['FLUTTER_TEST'] == 'true') {
    return (version: kMobileAppVersion, buildNumber: kMobileBuildNumber);
  }
  try {
    final res = await _appInfoChannel.invokeMapMethod<String, dynamic>(
      'getAppVersion',
    );
    if (res != null) {
      final rawVersion = (res['version'] as String?)?.trim() ?? '';
      final rawBuild = (res['buildNumber'] as String?)?.trim() ?? '';
      return (
        version: rawVersion.isNotEmpty ? rawVersion : kMobileAppVersion,
        buildNumber: rawBuild.isNotEmpty ? rawBuild : kMobileBuildNumber,
      );
    }
  } catch (_) {
    // Fallback to compile-time defines in widget tests or non-Android targets.
  }
  return (version: kMobileAppVersion, buildNumber: kMobileBuildNumber);
}

Future<void> openExternalReleaseUrl(BuildContext context, String url) async {
  var opened = false;
  try {
    final res = await _appInfoChannel.invokeMethod<bool>(
      'openExternalUrl',
      {'url': url},
    );
    opened = res == true;
  } catch (_) {
    opened = false;
  }
  if (!opened) {
    await Clipboard.setData(ClipboardData(text: url));
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Release URL copied: $url')),
      );
    }
  }
}
