import React, { createContext, useCallback, useContext, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { MediaItemRecord } from "@repo/contracts";

interface PendingAssistantPayload {
  nonce: number;
  media: MediaItemRecord[];
  prompt?: string;
}

interface AssistantDrawerContextType {
  isOpen: boolean;
  isOnAssistantPage: boolean;
  pendingPayload: PendingAssistantPayload | null;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  openWithMedia: (items: MediaItemRecord[], prompt?: string) => void;
  consumePendingPayload: () => void;
}

const AssistantDrawerContext = createContext<
  AssistantDrawerContextType | undefined
>(undefined);

export const AssistantDrawerProvider: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [pendingPayload, setPendingPayload] =
    useState<PendingAssistantPayload | null>(null);

  const isOnAssistantPage = location.pathname.startsWith("/assistant");

  const openDrawer = useCallback(() => {
    if (!isOnAssistantPage) {
      setIsOpen(true);
    }
  }, [isOnAssistantPage]);

  const closeDrawer = useCallback(() => {
    setIsOpen(false);
  }, []);

  const toggleDrawer = useCallback(() => {
    if (!isOnAssistantPage) {
      setIsOpen((prev) => !prev);
    }
  }, [isOnAssistantPage]);

  const openWithMedia = useCallback(
    (items: MediaItemRecord[], prompt?: string) => {
      const sliced = items.slice(0, 6);
      setPendingPayload({
        nonce: Date.now(),
        media: sliced,
        prompt,
      });

      if (location.pathname.startsWith("/search")) {
        setIsOpen(false);
        navigate("/assistant");
      } else if (!location.pathname.startsWith("/assistant")) {
        setIsOpen(true);
      }
    },
    [location.pathname, navigate]
  );

  const consumePendingPayload = useCallback(() => {
    setPendingPayload(null);
  }, []);

  return (
    <AssistantDrawerContext.Provider
      value={{
        isOpen,
        isOnAssistantPage,
        pendingPayload,
        openDrawer,
        closeDrawer,
        toggleDrawer,
        openWithMedia,
        consumePendingPayload,
      }}
    >
      {children}
    </AssistantDrawerContext.Provider>
  );
};

export function useAssistantDrawer(): AssistantDrawerContextType {
  const ctx = useContext(AssistantDrawerContext);
  if (!ctx) {
    throw new Error(
      "useAssistantDrawer must be used within AssistantDrawerProvider"
    );
  }
  return ctx;
}
