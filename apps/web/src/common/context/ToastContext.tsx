import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Check, AlertCircle, Info, AlertTriangle, X } from "lucide-react";

export type ToastType = "success" | "error" | "info" | "warning";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
  action?: ToastAction;
  duration?: number;
}

export interface ToastOptions {
  type?: ToastType;
  title: string;
  description?: string;
  action?: ToastAction;
  duration?: number;
}

interface ToastContextType {
  toast: (options: ToastOptions) => void;
  success: (title: string, description?: string, action?: ToastAction) => void;
  error: (title: string, description?: string, action?: ToastAction) => void;
  info: (title: string, description?: string, action?: ToastAction) => void;
  warning: (title: string, description?: string, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

const ToastCard: React.FC<{
  item: ToastItem;
  onDismiss: (id: string) => void;
}> = ({ item, onDismiss }) => {
  const [isExiting, setIsExiting] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const duration = item.duration ?? 4500;
  const [progress, setProgress] = useState(100);
  const startTimeRef = useRef(Date.now());
  const remainingRef = useRef(duration);

  const handleDismiss = useCallback(() => {
    setIsExiting(true);
    setTimeout(() => {
      onDismiss(item.id);
    }, 250);
  }, [item.id, onDismiss]);

  useEffect(() => {
    if (isPaused) {
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startTimeRef.current));
      return;
    }

    startTimeRef.current = Date.now();
    const interval = 50;

    const timer = setInterval(() => {
      const elapsed = Date.now() - startTimeRef.current;
      const currentRemaining = Math.max(0, remainingRef.current - elapsed);
      const percentage = (currentRemaining / duration) * 100;
      setProgress(percentage);

      if (currentRemaining <= 0) {
        clearInterval(timer);
        handleDismiss();
      }
    }, interval);

    return () => clearInterval(timer);
  }, [isPaused, duration, handleDismiss]);

  const isSuccess = item.type === "success";
  const isError = item.type === "error";
  const isWarning = item.type === "warning";
  const isCompact = !item.description && !item.action;

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      role="alert"
      className={`pointer-events-auto relative overflow-hidden border border-border-default bg-elevated/95 backdrop-blur-xl shadow-2xl flex transition-all duration-250 ease-out transform ${
        isCompact
          ? "items-center gap-2.5 rounded-full py-2 pl-2.5 pr-3 max-w-full"
          : "items-start gap-3 rounded-2xl p-3.5 pr-3 w-full"
      } ${
        isExiting
          ? "opacity-0 translate-y-2 scale-95"
          : "opacity-100 translate-y-0 scale-100 animate-in fade-in slide-in-from-bottom-2 duration-150"
      }`}
    >
      {/* Circular Semantic Icon */}
      <div
        className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 ${
          isSuccess
            ? "bg-success-subtle text-success"
            : isError
            ? "bg-danger-subtle text-danger"
            : isWarning
            ? "bg-warning-subtle text-warning"
            : "bg-accent-subtle text-accent"
        }`}
      >
        {isSuccess && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
        {isError && <AlertCircle className="w-3.5 h-3.5 stroke-[2.2]" />}
        {isWarning && <AlertTriangle className="w-3.5 h-3.5 stroke-[2.2]" />}
        {!isSuccess && !isError && !isWarning && <Info className="w-3.5 h-3.5 stroke-[2.2]" />}
      </div>

      {/* Content */}
      <div className={`min-w-0 ${isCompact ? "" : "flex-1 pt-0.5"}`}>
        <div
          className={`text-xs font-semibold text-content-primary leading-snug tracking-tight ${
            isCompact ? "truncate max-w-[260px] sm:max-w-[300px]" : ""
          }`}
        >
          {item.title}
        </div>
        {item.description && (
          <div className="text-[11px] text-content-secondary leading-relaxed mt-0.5">
            {item.description}
          </div>
        )}
      </div>

      {/* Action button if supplied */}
      {item.action && (
        <button
          type="button"
          onClick={() => {
            item.action?.onClick();
            handleDismiss();
          }}
          className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-surface-hover hover:bg-muted text-accent border border-border-subtle hover:border-border-hover transition-colors shrink-0 mt-0.5 cursor-pointer"
        >
          {item.action.label}
        </button>
      )}

      {/* Close button */}
      <button
        type="button"
        onClick={handleDismiss}
        className={`text-content-muted hover:text-content-primary p-1 rounded-full hover:bg-surface-hover transition-colors cursor-pointer shrink-0 ${
          isCompact ? "" : "mt-0.5"
        }`}
        title="Dismiss notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      {/* Subtle progress strip for rich card toasts */}
      {!isCompact && (
        <div className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-border-subtle/60 overflow-hidden">
          <div
            className={`h-full opacity-75 transition-[width] linear ${
              isSuccess
                ? "bg-success"
                : isError
                ? "bg-danger"
                : isWarning
                ? "bg-warning"
                : "bg-accent"
            }`}
            style={{
              width: `${progress}%`,
              transitionDuration: isPaused ? "0ms" : "50ms",
            }}
          />
        </div>
      )}
    </div>
  );
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    ({ type = "info", title, description, action, duration }: ToastOptions) => {
      const id = Math.random().toString(36).slice(2, 9);
      setToasts((prev) => [...prev, { id, type, title, description, action, duration }]);
    },
    []
  );

  const success = useCallback(
    (title: string, description?: string, action?: ToastAction) =>
      toast({ type: "success", title, description, action }),
    [toast]
  );
  const error = useCallback(
    (title: string, description?: string, action?: ToastAction) =>
      toast({ type: "error", title, description, action }),
    [toast]
  );
  const info = useCallback(
    (title: string, description?: string, action?: ToastAction) =>
      toast({ type: "info", title, description, action }),
    [toast]
  );
  const warning = useCallback(
    (title: string, description?: string, action?: ToastAction) =>
      toast({ type: "warning", title, description, action }),
    [toast]
  );

  return (
    <ToastContext.Provider value={{ toast, success, error, info, warning }}>
      {children}
      {typeof document !== "undefined" &&
        createPortal(
          <div
            aria-live="polite"
            className="fixed bottom-5 right-5 z-100 flex flex-col items-end gap-2 max-w-[calc(100vw-2.5rem)] sm:max-w-sm w-full pointer-events-none"
          >
            {toasts.map((t) => (
              <ToastCard key={t.id} item={t} onDismiss={removeToast} />
            ))}
          </div>,
          document.body
        )}
    </ToastContext.Provider>
  );
};

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return context;
}
