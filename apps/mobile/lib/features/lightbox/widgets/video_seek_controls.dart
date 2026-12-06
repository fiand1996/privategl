import 'package:material_ui/material_ui.dart';

import '../../../core/theme/app_tokens.dart';

String formatVideoDuration(Duration duration) {
  final totalSeconds = duration.inSeconds < 0 ? 0 : duration.inSeconds;
  final hours = totalSeconds ~/ 3600;
  final minutes = (totalSeconds % 3600) ~/ 60;
  final seconds = totalSeconds % 60;
  if (hours > 0) {
    return '$hours:${minutes.toString().padLeft(2, '0')}:${seconds.toString().padLeft(2, '0')}';
  }
  return '$minutes:${seconds.toString().padLeft(2, '0')}';
}

class VideoSeekControls extends StatelessWidget {
  const VideoSeekControls({
    super.key,
    required this.position,
    required this.duration,
    required this.isPlaying,
    required this.isMuted,
    required this.onPlayPause,
    required this.onToggleMute,
    required this.onSeekStart,
    required this.onSeekChanged,
    required this.onSeekEnd,
  });

  final Duration position;
  final Duration duration;
  final bool isPlaying;
  final bool isMuted;
  final VoidCallback onPlayPause;
  final VoidCallback onToggleMute;
  final ValueChanged<double> onSeekStart;
  final ValueChanged<double> onSeekChanged;
  final ValueChanged<double> onSeekEnd;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final durationMs = duration.inMilliseconds;
    final canSeek = durationMs > 0;
    final maxVal = canSeek ? durationMs.toDouble() : 1.0;
    final currentVal =
        canSeek ? position.inMilliseconds.clamp(0, durationMs).toDouble() : 0.0;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.72),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: Colors.white.withValues(alpha: 0.14)),
      ),
      child: Row(
        children: [
          IconButton(
            tooltip: isPlaying ? 'Pause' : 'Play',
            onPressed: onPlayPause,
            iconSize: 22,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
            icon: Icon(
              isPlaying ? Icons.pause_rounded : Icons.play_arrow_rounded,
              color: Colors.white,
            ),
          ),
          Text(
            formatVideoDuration(position),
            style: const TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w500,
              color: Colors.white,
            ),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: SliderTheme(
              data: SliderTheme.of(context).copyWith(
                trackHeight: 3,
                thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 6),
                overlayShape: const RoundSliderOverlayShape(overlayRadius: 12),
                activeTrackColor: p.accent,
                inactiveTrackColor: Colors.white.withValues(alpha: 0.28),
                thumbColor: p.accent,
                overlayColor: p.accent.withValues(alpha: 0.24),
                disabledActiveTrackColor: Colors.white.withValues(alpha: 0.24),
                disabledInactiveTrackColor: Colors.white.withValues(alpha: 0.16),
                disabledThumbColor: Colors.white.withValues(alpha: 0.45),
              ),
              child: Slider(
                min: 0.0,
                max: maxVal,
                value: currentVal,
                onChangeStart: canSeek ? onSeekStart : null,
                onChanged: canSeek ? onSeekChanged : null,
                onChangeEnd: canSeek ? onSeekEnd : null,
              ),
            ),
          ),
          const SizedBox(width: 4),
          Text(
            formatVideoDuration(duration),
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w500,
              color: Colors.white.withValues(alpha: 0.78),
            ),
          ),
          IconButton(
            tooltip: isMuted ? 'Unmute' : 'Mute',
            onPressed: onToggleMute,
            iconSize: 20,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 34, minHeight: 34),
            icon: Icon(
              isMuted ? Icons.volume_off_rounded : Icons.volume_up_rounded,
              color: Colors.white,
            ),
          ),
        ],
      ),
    );
  }
}
