import 'package:material_ui/material_ui.dart';
import '../../core/theme/app_tokens.dart';

class WebUnderlineTabItem<T> {
  const WebUnderlineTabItem({
    required this.value,
    required this.label,
    this.icon,
  });

  final T value;
  final String label;
  final IconData? icon;
}

/// Web-aligned underline tab bar with subtle bottom border and accent active
/// indicator/text.
class WebUnderlineTabBar<T> extends StatelessWidget {
  const WebUnderlineTabBar({
    super.key,
    required this.items,
    required this.selected,
    required this.onChanged,
  });

  final List<WebUnderlineTabItem<T>> items;
  final T selected;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Container(
      decoration: BoxDecoration(
        border: Border(
          bottom: BorderSide(color: p.borderDefault),
        ),
      ),
      child: Row(
        children: items.map((item) {
          final isActive = item.value == selected;
          final fg = isActive ? p.accent : p.contentSecondary;
          return Expanded(
            child: InkWell(
              onTap: () => onChanged(item.value),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 11, horizontal: 6),
                decoration: BoxDecoration(
                  border: Border(
                    bottom: BorderSide(
                      color: isActive ? p.accent : Colors.transparent,
                      width: 2,
                    ),
                  ),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    if (item.icon != null) ...[
                      Icon(item.icon, size: 15, color: fg),
                      const SizedBox(width: 6),
                    ],
                    Flexible(
                      child: Text(
                        item.label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight:
                              isActive ? FontWeight.w700 : FontWeight.w500,
                          color: fg,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        }).toList(),
      ),
    );
  }
}
