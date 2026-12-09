import { MlEngineStatusResponse } from "@repo/contracts";
import { useEffect, useState } from "react";
import { api, getStoredSpaceId } from "../lib/api-client";

const ML_STATUS_CACHE_TTL_MS = 30_000;

interface CachedMlStatus {
  spaceId: string;
  data: MlEngineStatusResponse;
  fetchedAt: number;
}

let cachedEntry: CachedMlStatus | null = null;
let inflightSpaceId: string | null = null;
let inflightPromise: Promise<MlEngineStatusResponse | null> | null = null;

export function invalidateMlStatusCache(): void {
  cachedEntry = null;
}

export function fetchCachedMlStatus(
  spaceId: string,
  forceRefresh = false,
): Promise<MlEngineStatusResponse | null> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedEntry &&
    cachedEntry.spaceId === spaceId &&
    now - cachedEntry.fetchedAt < ML_STATUS_CACHE_TTL_MS
  ) {
    return Promise.resolve(cachedEntry.data);
  }

  if (!forceRefresh && inflightPromise && inflightSpaceId === spaceId) {
    return inflightPromise;
  }

  inflightSpaceId = spaceId;
  inflightPromise = api.ml
    .getStatus(forceRefresh)
    .then((data) => {
      cachedEntry = { spaceId, data, fetchedAt: Date.now() };
      return data;
    })
    .catch(() => null)
    .finally(() => {
      if (inflightSpaceId === spaceId) {
        inflightPromise = null;
        inflightSpaceId = null;
      }
    });

  return inflightPromise;
}

/**
 * Lightweight cached hook for reading `/ml/status` without spamming the server
 * when opening Lightbox or toggling media selection.
 */
export function useMlStatus(
  activeSpaceId?: string | null,
  enabled = true,
): MlEngineStatusResponse | null {
  const scope = activeSpaceId || getStoredSpaceId() || "default";
  const [status, setStatus] = useState<MlEngineStatusResponse | null>(() =>
    cachedEntry &&
    cachedEntry.spaceId === scope &&
    Date.now() - cachedEntry.fetchedAt < ML_STATUS_CACHE_TTL_MS
      ? cachedEntry.data
      : null,
  );

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetchCachedMlStatus(scope).then((res) => {
      if (!cancelled) setStatus(res);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, scope]);

  return status;
}
