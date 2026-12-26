import { Keyboard, X } from "lucide-react";
import React from "react";

interface ShortcutItem {
  keys: string[];
  description: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Navigation & Slideshow",
    items: [
      { keys: ["←", "→"], description: "Previous / Next media" },
      { keys: ["Space", "S"], description: "Play or pause slideshow" },
      { keys: ["Esc"], description: "Close modal / Lightbox" },
    ],
  },
  {
    title: "View & Zoom",
    items: [
      { keys: ["I"], description: "Toggle Info & Details panel" },
      { keys: ["P"], description: "Toggle 360° sphere view (panoramas)" },
      { keys: ["+", "-"], description: "Zoom in / Zoom out photo" },
      { keys: ["0"], description: "Reset zoom to 100%" },
      { keys: ["?"], description: "Toggle keyboard shortcuts" },
    ],
  },
  {
    title: "Organization & Actions",
    items: [
      { keys: ["F"], description: "Toggle Favorite" },
      { keys: ["1 – 5"], description: "Set star rating (press again to clear)" },
      { keys: ["A"], description: "Archive / Unarchive media" },
      { keys: ["Del"], description: "Move media to Trash" },
    ],
  },
];

interface LightboxShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const LightboxShortcutsModal: React.FC<LightboxShortcutsModalProps> = ({
  isOpen,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-70 flex items-center justify-center bg-overlay p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-border-default bg-surface shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-subtle text-accent border border-accent-border">
              <Keyboard className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-content-primary">
                Keyboard Shortcuts
              </h3>
              <p className="text-[11px] text-content-muted">
                Quick controls while viewing media in Lightbox
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-full flex items-center justify-center text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            title="Close (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5 max-h-[75vh] overflow-y-auto">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2.5">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle">
                {group.title}
              </h4>
              <div className="space-y-1.5">
                {group.items.map((item) => (
                  <div
                    key={item.description}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-canvas/60 px-3 py-2"
                  >
                    <span className="text-xs text-content-secondary">
                      {item.description}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((keyLabel) => (
                        <kbd
                          key={keyLabel}
                          className="inline-flex min-w-6 items-center justify-center rounded-md border border-border-default bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-content-primary shadow-xs"
                        >
                          {keyLabel}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div className="space-y-2.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle">
              Mouse & Touch
            </h4>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-canvas/60 px-3 py-2">
                <span className="text-xs text-content-secondary">
                  Zoom at cursor position
                </span>
                <kbd className="inline-flex items-center justify-center rounded-md border border-border-default bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-content-primary shadow-xs">
                  Scroll
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-canvas/60 px-3 py-2">
                <span className="text-xs text-content-secondary">
                  Toggle 200% zoom
                </span>
                <kbd className="inline-flex items-center justify-center rounded-md border border-border-default bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-content-primary shadow-xs">
                  Double-click
                </kbd>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-canvas/60 px-3 py-2">
                <span className="text-xs text-content-secondary">
                  Pan zoomed photo
                </span>
                <kbd className="inline-flex items-center justify-center rounded-md border border-border-default bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-content-primary shadow-xs">
                  Drag
                </kbd>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
