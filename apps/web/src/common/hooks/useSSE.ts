import { useState, useEffect, useRef, useCallback } from "react";
import { SseEventType, type SseMessage } from "@repo/contracts";
import { getStoredToken } from "../lib/api-client";

export interface UseSseOptions {
  enabled?: boolean;
  onMessage?: (message: SseMessage) => void;
  onEvent?: Partial<Record<SseEventType, (data: unknown) => void>>;
}

export function useSSE(options: UseSseOptions = {}) {
  const { enabled = true, onMessage, onEvent } = options;
  const [isConnected, setIsConnected] = useState(false);
  const [events, setEvents] = useState<SseMessage[]>([]);
  const eventSourceRef = useRef<EventSource | null>(null);

  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const connect = useCallback(() => {
    if (!enabled) return;
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    const token = getStoredToken();
    const url = `/api/v1/events${token ? `?token=${encodeURIComponent(token)}` : ""}`;
    const es = new EventSource(url);
    eventSourceRef.current = es;

    es.onopen = () => {
      setIsConnected(true);
    };

    es.onerror = () => {
      setIsConnected(false);
      // EventSource automatically handles reconnecting
    };

    // Generic message handler (SSE default event)
    es.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as SseMessage;
        setEvents((prev) => [parsed, ...prev.slice(0, 49)]); // Keep last 50
        onMessageRef.current?.(parsed);
      } catch {
        // ignore parse error
      }
    };

    // Specific event listeners for all typed events
    const eventTypes = Object.values(SseEventType);
    for (const evtType of eventTypes) {
      es.addEventListener(evtType, (event: MessageEvent) => {
        try {
          const parsed = JSON.parse(event.data) as SseMessage;
          setEvents((prev) => [parsed, ...prev.slice(0, 49)]);
          onMessageRef.current?.(parsed);

          const handler = onEventRef.current?.[evtType as SseEventType];
          if (handler) {
            handler(parsed.data);
          }
        } catch {
          // ignore parse error
        }
      });
    }
  }, [enabled]);

  useEffect(() => {
    connect();

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      setIsConnected(false);
    };
  }, [connect]);

  const clearEvents = useCallback(() => {
    setEvents([]);
  }, []);

  return {
    isConnected,
    events,
    clearEvents,
    reconnect: connect,
  };
}
