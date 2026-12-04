import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'network/api_client.dart';
import 'storage/local_database.dart';
import 'storage/secure_store.dart';
import 'upload/upload_queue_service.dart';

final secureStorageProvider = Provider<SecureTokenStorage>((ref) {
  return SecureTokenStorage();
});

final localDatabaseProvider = Provider<LocalDatabase>((ref) {
  return LocalDatabase();
});

final authExpiredSignalProvider = NotifierProvider<AuthExpiredNotifier, int>(
  AuthExpiredNotifier.new,
);

class AuthExpiredNotifier extends Notifier<int> {
  @override
  int build() => 0;

  void notifyExpired() => state = state + 1;
}

final apiClientProvider = Provider<PrivateGlApiClient>((ref) {
  final storage = ref.read(secureStorageProvider);
  return PrivateGlApiClient(
    storage: storage,
    onAuthExpired: () =>
        ref.read(authExpiredSignalProvider.notifier).notifyExpired(),
  );
});

final uploadQueueProvider =
    NotifierProvider<UploadQueueNotifier, UploadQueueState>(
  UploadQueueNotifier.new,
);
