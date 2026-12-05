import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../features/auth/auth_provider.dart';
import '../models/sse_models.dart';
import '../providers.dart';

class SseState {
  const SseState({
    this.connected = false,
    this.activeScans = const {},
  });

  final bool connected;
  final Map<String, ScanProgressSnapshot> activeScans;

  ScanProgressSnapshot? activeScanForSpace(String? spaceId) {
    for (final scan in activeScans.values) {
      if (scan.isFinished) continue;
      if (spaceId == null || scan.spaceId == null || scan.spaceId == spaceId) {
        return scan;
      }
    }
    return null;
  }

  SseState copyWith({
    bool? connected,
    Map<String, ScanProgressSnapshot>? activeScans,
  }) {
    return SseState(
      connected: connected ?? this.connected,
      activeScans: activeScans ?? this.activeScans,
    );
  }
}

final sseProvider = NotifierProvider<SseNotifier, SseState>(SseNotifier.new);

class SseNotifier extends Notifier<SseState> with WidgetsBindingObserver {
  final _eventsController = StreamController<SseEvent>.broadcast();
  final Map<String, Timer> _scanClearTimers = {};

  StreamSubscription<String>? _lineSub;
  CancelToken? _cancelToken;
  Timer? _reconnectTimer;
  bool _appActive = true;
  bool _connecting = false;
  int _retryAttempt = 0;
  int _connSeq = 0;

  static const _backoffSeconds = [2, 4, 8, 15, 30];

  Stream<SseEvent> get events => _eventsController.stream;

  @override
  SseState build() {
    WidgetsBinding.instance.addObserver(this);

    ref.listen<AuthState>(authProvider, (prev, next) {
      if (next.phase == AuthPhase.authenticated) {
        if (prev?.phase != AuthPhase.authenticated ||
            prev?.serverUrl != next.serverUrl ||
            prev?.user?.id != next.user?.id) {
          _retryAttempt = 0;
          _disconnect(clearScans: true);
          _ensureConnected();
        }
      } else {
        _disconnect(clearScans: true);
      }
    });

    ref.onDispose(() {
      WidgetsBinding.instance.removeObserver(this);
      _disconnect(clearScans: false, updateState: false);
      for (final timer in _scanClearTimers.values) {
        timer.cancel();
      }
      _scanClearTimers.clear();
      _eventsController.close();
    });

    final auth = ref.read(authProvider);
    final api = ref.read(apiClientProvider);
    if (auth.phase == AuthPhase.authenticated && api.supportsSse) {
      Future.microtask(_ensureConnected);
    }

    return const SseState();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _appActive = true;
      _retryAttempt = 0;
      _ensureConnected();
    } else if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.detached ||
        state == AppLifecycleState.hidden) {
      _appActive = false;
      _disconnect(clearScans: false);
    }
  }

  void reconnectNow() {
    _retryAttempt = 0;
    _disconnect(clearScans: false);
    _ensureConnected();
  }

  bool get _canConnect {
    if (!_appActive) return false;
    final auth = ref.read(authProvider);
    final api = ref.read(apiClientProvider);
    return auth.phase == AuthPhase.authenticated && api.supportsSse;
  }

  Future<void> _ensureConnected() async {
    if (!_canConnect || _connecting || _lineSub != null) return;

    final api = ref.read(apiClientProvider);
    final seq = ++_connSeq;
    _connecting = true;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;

    final cancelToken = CancelToken();
    _cancelToken = cancelToken;

    try {
      final lineStream = await api.openSseLines(cancelToken);
      if (seq != _connSeq || !_canConnect) {
        cancelToken.cancel('superseded');
        return;
      }

      final parser = SseFrameParser();
      _connecting = false;
      state = state.copyWith(connected: true);

      _lineSub = lineStream.listen(
        (line) {
          if (seq != _connSeq) return;
          final evt = parser.addLine(line);
          if (evt == null) return;
          _retryAttempt = 0;
          _handleEvent(evt);
        },
        onError: (_) {
          if (seq != _connSeq) return;
          _cleanupActiveStream();
          _scheduleReconnect();
        },
        onDone: () {
          if (seq != _connSeq) return;
          _cleanupActiveStream();
          _scheduleReconnect();
        },
        cancelOnError: true,
      );
    } catch (_) {
      if (seq != _connSeq) return;
      _cleanupActiveStream();
      _scheduleReconnect();
    }
  }

  void _handleEvent(SseEvent evt) {
    switch (evt.event) {
      case SseEventType.ping:
        return;
      case SseEventType.scanProgress:
        final snap = ScanProgressSnapshot.fromJson(evt.data);
        if (snap.libraryId.isNotEmpty) {
          _scanClearTimers.remove(snap.libraryId)?.cancel();
          final next = Map<String, ScanProgressSnapshot>.from(state.activeScans)
            ..[snap.libraryId] = snap;
          state = state.copyWith(activeScans: next);
        }
      case SseEventType.scanCompleted:
      case SseEventType.scanFailed:
        final snap = ScanProgressSnapshot.fromJson(evt.data);
        if (snap.libraryId.isNotEmpty) {
          final next = Map<String, ScanProgressSnapshot>.from(state.activeScans)
            ..[snap.libraryId] = snap;
          state = state.copyWith(activeScans: next);
          _scanClearTimers.remove(snap.libraryId)?.cancel();
          _scanClearTimers[snap.libraryId] = Timer(
            const Duration(seconds: 4),
            () {
              _scanClearTimers.remove(snap.libraryId);
              final updated =
                  Map<String, ScanProgressSnapshot>.from(state.activeScans)
                    ..remove(snap.libraryId);
              state = state.copyWith(activeScans: updated);
            },
          );
        }
      default:
        break;
    }

    if (!_eventsController.isClosed) {
      _eventsController.add(evt);
    }
  }

  void _cleanupActiveStream() {
    _connecting = false;
    _lineSub?.cancel();
    _lineSub = null;
    if (_cancelToken != null && !_cancelToken!.isCancelled) {
      _cancelToken!.cancel('closed');
    }
    _cancelToken = null;
    if (state.connected) {
      state = state.copyWith(connected: false);
    }
  }

  void _disconnect({required bool clearScans, bool updateState = true}) {
    _connSeq++;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _connecting = false;
    _lineSub?.cancel();
    _lineSub = null;
    if (_cancelToken != null && !_cancelToken!.isCancelled) {
      _cancelToken!.cancel('disconnected');
    }
    _cancelToken = null;
    if (clearScans) {
      for (final timer in _scanClearTimers.values) {
        timer.cancel();
      }
      _scanClearTimers.clear();
    }
    if (updateState) {
      state = SseState(
        connected: false,
        activeScans: clearScans ? const {} : state.activeScans,
      );
    }
  }

  void _scheduleReconnect() {
    if (!_canConnect) return;
    _reconnectTimer?.cancel();
    final idx = _retryAttempt.clamp(0, _backoffSeconds.length - 1);
    final delaySec = _backoffSeconds[idx];
    _retryAttempt = (_retryAttempt + 1).clamp(0, _backoffSeconds.length);
    _reconnectTimer = Timer(Duration(seconds: delaySec), _ensureConnected);
  }
}
