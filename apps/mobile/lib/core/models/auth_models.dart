import 'enums.dart';

class AuthUser {
  const AuthUser({
    required this.id,
    required this.username,
    this.email,
    required this.role,
    required this.status,
    this.twoFactorEnabled = false,
  });

  final String id;
  final String username;
  final String? email;
  final UserRole role;
  final UserStatus status;
  final bool twoFactorEnabled;

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    return AuthUser(
      id: json['id'] as String,
      username: json['username'] as String,
      email: json['email'] as String?,
      role: UserRole.fromValue(json['role'] as String?),
      status: UserStatus.fromValue(json['status'] as String?),
      twoFactorEnabled: json['twoFactorEnabled'] as bool? ?? false,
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

class HealthCheckStatus {
  const HealthCheckStatus({
    required this.status,
    required this.version,
  });

  final String status;
  final String version;

  factory HealthCheckStatus.fromJson(Map<String, dynamic> json) {
    return HealthCheckStatus(
      status: json['status'] as String? ?? 'unknown',
      version: json['version'] as String? ?? '0.0.0',
    );
  }
}
