import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { CreateSpaceInput, SpaceRecord, UpdateSpaceInput } from "@repo/contracts";
import {
  api,
  getStoredSpaceId,
  setStoredSpaceId,
} from "../common/lib/api-client";
import { clearViewRestorationCache } from "../common/hooks/useViewRestoration";
import { useAuth } from "./AuthContext";

interface SpaceContextType {
  spaces: SpaceRecord[];
  activeSpace: SpaceRecord | null;
  activeSpaceId: string | null;
  isLoading: boolean;
  refreshSpaces: () => Promise<void>;
  selectSpace: (spaceId: string) => void;
  createSpace: (input: CreateSpaceInput) => Promise<SpaceRecord>;
  updateSpace: (id: string, input: UpdateSpaceInput) => Promise<SpaceRecord>;
  deleteSpace: (id: string) => Promise<void>;
}

const SpaceContext = createContext<SpaceContextType | undefined>(undefined);

function pickInitialSpace(list: SpaceRecord[]): SpaceRecord | null {
  if (list.length === 0) return null;
  const storedId = getStoredSpaceId();
  if (storedId) {
    const matched = list.find((s) => s.id === storedId);
    if (matched) return matched;
  }
  return list.find((s) => s.isDefault) || list[0];
}

export const SpaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const [spaces, setSpaces] = useState<SpaceRecord[]>([]);
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(() => getStoredSpaceId());
  const [isLoading, setIsLoading] = useState(true);

  const refreshSpaces = useCallback(async () => {
    if (!userId) {
      setSpaces([]);
      setActiveSpaceId(null);
      setStoredSpaceId(null);
      setIsLoading(false);
      return;
    }

    try {
      const list = await api.spaces.list();
      setSpaces(list);
      const picked = pickInitialSpace(list);
      const nextId = picked?.id || null;
      setStoredSpaceId(nextId);
      setActiveSpaceId(nextId);
    } catch {
      // Keep current list on transient failure
    } finally {
      setIsLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      setSpaces([]);
      setActiveSpaceId(null);
      setStoredSpaceId(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    void refreshSpaces();
  }, [userId, authLoading, refreshSpaces]);

  const selectSpace = useCallback(
    (spaceId: string) => {
      if (spaceId === activeSpaceId) return;
      clearViewRestorationCache();
      setStoredSpaceId(spaceId);
      setActiveSpaceId(spaceId);
      window.dispatchEvent(new Event("privategl:stats-dirty"));
    },
    [activeSpaceId]
  );

  const createSpace = useCallback(async (input: CreateSpaceInput) => {
    const created = await api.spaces.create(input);
    setSpaces((prev) => [...prev, created]);
    clearViewRestorationCache();
    setStoredSpaceId(created.id);
    setActiveSpaceId(created.id);
    window.dispatchEvent(new Event("privategl:stats-dirty"));
    return created;
  }, []);

  const updateSpace = useCallback(async (id: string, input: UpdateSpaceInput) => {
    const updated = await api.spaces.update(id, input);
    const list = await api.spaces.list();
    setSpaces(list);
    return updated;
  }, []);

  const deleteSpace = useCallback(
    async (id: string) => {
      await api.spaces.delete(id);
      const list = await api.spaces.list();
      setSpaces(list);
      if (activeSpaceId === id) {
        clearViewRestorationCache();
        const next = list.find((s) => s.isDefault) || list[0] || null;
        setStoredSpaceId(next?.id || null);
        setActiveSpaceId(next?.id || null);
        window.dispatchEvent(new Event("privategl:stats-dirty"));
      }
    },
    [activeSpaceId]
  );

  const activeSpace =
    spaces.find((s) => s.id === activeSpaceId) || pickInitialSpace(spaces);

  return (
    <SpaceContext.Provider
      value={{
        spaces,
        activeSpace,
        activeSpaceId: activeSpace?.id || activeSpaceId,
        isLoading,
        refreshSpaces,
        selectSpace,
        createSpace,
        updateSpace,
        deleteSpace,
      }}
    >
      {children}
    </SpaceContext.Provider>
  );
};

export function useSpace() {
  const ctx = useContext(SpaceContext);
  if (!ctx) {
    throw new Error("useSpace must be used within SpaceProvider");
  }
  return ctx;
}
