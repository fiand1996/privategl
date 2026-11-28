import type { Response } from "express";
import { SseEventType, type SseMessage } from "@repo/contracts";
import { createScopedLogger } from "../logger/index.js";

const log = createScopedLogger("SSE");

export interface SseClient {
  id: string;
  userId?: string;
  res: Response;
  connectedAt: Date;
}

class SseManager {
  private clients: Map<string, SseClient> = new Map();
  private broadcastListeners: Set<(event: SseEventType, data: unknown) => void> = new Set();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private messageCounter = 0;

  public onBroadcast(listener: (event: SseEventType, data: unknown) => void): () => void {
    this.broadcastListeners.add(listener);
    return () => {
      this.broadcastListeners.delete(listener);
    };
  }

  public notifySpaceMutation(spaceId?: string): void {
    for (const listener of this.broadcastListeners) {
      try {
        listener(SseEventType.MEDIA_UPDATED, spaceId ? { spaceId } : {});
      } catch {
        // Ignore internal cache invalidation listener errors
      }
    }
  }

  constructor() {
    this.startHeartbeat();
  }

  private startHeartbeat(): void {
    // Ping every 20 seconds to keep connection alive through proxies/NAT
    this.heartbeatTimer = setInterval(() => {
      this.broadcast(SseEventType.PING, { ping: true, clientCount: this.clients.size });
    }, 20_000);
  }

  public register(clientId: string, res: Response, userId?: string): () => void {
    const client: SseClient = {
      id: clientId,
      userId,
      res,
      connectedAt: new Date(),
    };

    this.clients.set(clientId, client);
    log.info({ clientId, userId, totalClients: this.clients.size }, "SSE client registered");

    // Send initial connected event
    this.sendToClient(clientId, SseEventType.SYSTEM_NOTICE, {
      message: "Connected to Server-Sent Events stream",
      clientId,
      activeClients: this.clients.size,
    });

    // Cleanup hook
    return () => {
      this.remove(clientId);
    };
  }

  public remove(clientId: string): void {
    if (this.clients.has(clientId)) {
      this.clients.delete(clientId);
      log.info({ clientId, totalClients: this.clients.size }, "SSE client disconnected");
    }
  }

  public broadcast<T>(event: SseEventType, data: T): void {
    this.messageCounter = (this.messageCounter + 1) % 1_000_000;
    const msgId = `${Date.now()}-${this.messageCounter}`;

    const payload: SseMessage<T> = {
      id: msgId,
      event,
      data,
      timestamp: new Date().toISOString(),
    };

    const formatted = `id: ${msgId}\nevent: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;

    for (const [clientId, client] of this.clients.entries()) {
      try {
        client.res.write(formatted);
      } catch (err: unknown) {
        log.warn({ clientId, err }, "Failed to write SSE to client, removing");
        this.remove(clientId);
      }
    }

    if (event !== SseEventType.PING) {
      for (const listener of this.broadcastListeners) {
        try {
          listener(event, data);
        } catch {
          // Ignore internal cache invalidation listener errors
        }
      }
    }
  }

  public sendToUser<T>(userId: string, event: SseEventType, data: T): void {
    this.messageCounter = (this.messageCounter + 1) % 1_000_000;
    const msgId = `${Date.now()}-${this.messageCounter}`;

    const payload: SseMessage<T> = {
      id: msgId,
      event,
      data,
      timestamp: new Date().toISOString(),
    };

    const formatted = `id: ${msgId}\nevent: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;

    for (const [clientId, client] of this.clients.entries()) {
      if (client.userId === userId) {
        try {
          client.res.write(formatted);
        } catch (err: unknown) {
          log.warn({ clientId, err }, "Failed to write SSE to user client");
          this.remove(clientId);
        }
      }
    }
  }

  public sendToClient<T>(clientId: string, event: SseEventType, data: T): void {
    const client = this.clients.get(clientId);
    if (!client) return;

    this.messageCounter = (this.messageCounter + 1) % 1_000_000;
    const msgId = `${Date.now()}-${this.messageCounter}`;

    const payload: SseMessage<T> = {
      id: msgId,
      event,
      data,
      timestamp: new Date().toISOString(),
    };

    const formatted = `id: ${msgId}\nevent: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;

    try {
      client.res.write(formatted);
    } catch {
      this.remove(clientId);
    }
  }

  public getActiveCount(): number {
    return this.clients.size;
  }

  public destroy(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const client of this.clients.values()) {
      try {
        client.res.end();
      } catch {
        // ignore already closed response streams
      }
    }
    this.clients.clear();
  }
}

export const sseManager = new SseManager();
