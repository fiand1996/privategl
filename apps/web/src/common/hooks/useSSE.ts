import { useState, useEffect, useRef, useCallback } from "react";
import { SseEventType, type SseMessage } from "@repo/contracts";
import { getStoredToken } from "../lib/api-client";

export interface UseSseOptions {
  enabled?: boolean;
  onMessage?: (message: SseMessage) => void;
  onEvent?: Partial<Record<SseEventType, (data: unknown) => void>>;
}

interface SharedSseSubscriber {
  onOpen: () => void;
  onError: () => void;
  onMessage: (evtType: SseEventType | null, message: SseMessage) => void;
}

// Single shared EventSource per browser tab avoids exhausting HTTP/1.1 connection limits
// when multiple views, layout chrome, and modals subscribe simultaneously.
class SharedSseHub {
  private eventSource: EventSource | null = null;
  private activeToken: string | null = null;
  private isConnected = false;
  private subscribers = new Set<SharedSseSubscriber>();

  public subscribe(sub: SharedSseSubscriber): () => void {
    this.subscribers.add(sub);
    this.ensureConnected();
    if (this.isConnected) {
      sub.onOpen();
    }

    return () => {
      this.subscribers.delete(sub);
      if (this.subscribers.size === 0) {
        this.close();
      }
    };
  }

  public reconnect(): void {
    if (this.subscribers.size === 0) return;
    this.close();
    this.ensureConnected();
  }

  private ensureConnected(): void {
    const token = getStoredToken();
    if (this.eventSource && this.activeToken === token) {
      return;
    }
    this.close();

    this.activeToken = token;
    const url = `/api/v1/events${token ? `?token=${encodeURIComponent(token)}` : ""}`;
    const es = new EventSource(url);
    this.eventSource = es;

    es.onopen = () => {
      this.isConnected = true;
      for (const sub of this.subscribers) {
        sub.onOpen();
      }
    };

    es.onerror = () => {
      this.isConnected = false;
      for (const sub of this.subscribers) {
        sub.onError();
      }
    };

    es.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as SseMessage;
        for (const sub of this.subscribers) {
          sub.onMessage(null, parsed);
        }
      } catch {
        // ignore parse error
      }
    };

    for (const evtType of Object.values(SseEventType)) {
      es.addEventListener(evtType, (event: MessageEvent) => {
        try {
          const parsed = JSON.parse(event.data) as SseMessage;
          for (const sub of this.subscribers) {
            sub.onMessage(evtType, parsed);
          }
        } catch {
          // ignore parse error
        }
      });
    }
  }

  private close(): void {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.activeToken = null;
    this.isConnected = false;
  }
}

const sharedSseHub = new SharedSseHub();

if (typeof window !== "undefined") {
  window.addEventListener("privategl:token-refreshed", () => {
    sharedSseHub.reconnect();
  });
}

export function useSSE(options: UseSseOptions = {}) {
  const { enabled = true, onMessage, onEvent } = options;
  const [isConnected, setIsConnected] = useState(false);
  const [events, setEvents] = useState<SseMessage[]>([]);

  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) {
      setIsConnected(false);
      return;
    }

    const unsubscribe = sharedSseHub.subscribe({
      onOpen: () => setIsConnected(true),
      onError: () => setIsConnected(false),
      onMessage: (evtType, parsed) => {
        setEvents((prev) => [parsed, ...prev.slice(0, 49)]);
        onMessageRef.current?.(parsed);
        if (evtType) {
          const handler = onEventRef.current?.[evtType];
          if (handler) {
            handler(parsed.data);
          }
        }
      },
    });

    return () => {
      unsubscribe();
      setIsConnected(false);
    };
  }, [enabled]);

  const clearEvents = useCallback(() => {
    setEvents([]);
  }, []);

  const reconnect = useCallback(() => {
    if (enabled) {
      sharedSseHub.reconnect();
    }
  }, [enabled]);

  return {
    isConnected,
    events,
    clearEvents,
    reconnect,
  };
}
