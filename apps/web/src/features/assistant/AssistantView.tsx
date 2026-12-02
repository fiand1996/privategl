import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AssistantActionDecision,
  AssistantConversationRecord,
  AssistantMessageRecord,
  AssistantMessageRole,
  AssistantProposedAction,
  AssistantStatusResponse,
  AssistantStreamEvent,
  AssistantStreamEventType,
  MediaItemRecord,
  SpaceRole,
  UserRole,
} from "@repo/contracts";
import { Bot, Shield, Sparkles } from "lucide-react";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useToast } from "../../common/context/ToastContext";
import { api } from "../../common/lib/api-client";
import { useAssistantDrawer } from "../../context/AssistantDrawerContext";
import { useAuth } from "../../context/AuthContext";
import { useSpace } from "../../context/SpaceContext";
import { LightboxModal } from "../photos/LightboxModal";
import { SpaceAssistantPolicyModal } from "../spaces/components/SpaceAssistantPolicyModal";
import { AssistantComposer } from "./components/AssistantComposer";
import { AssistantHeader } from "./components/AssistantHeader";
import { AssistantHistorySidebar } from "./components/AssistantHistorySidebar";
import { AssistantMessageItem } from "./components/AssistantMessageItem";
import { MediaAttachmentPickerModal } from "./components/MediaAttachmentPickerModal";
import { useAssistantPageContext } from "./hooks/useAssistantPageContext";
import {
  FailedTurnPayload,
  STARTER_PROMPTS,
  UiAssistantMessage,
  upsertToolInvocation,
} from "./utils/assistantFormatters";

interface AssistantViewProps {
  variant?: "page" | "drawer";
  onClose?: () => void;
  onExpand?: () => void;
}

export const AssistantView: React.FC<AssistantViewProps> = ({
  variant = "page",
  onClose,
  onExpand,
}) => {
  const isDrawer = variant === "drawer";
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeSpace, activeSpaceId } = useSpace();
  const { pendingPayload, consumePendingPayload } = useAssistantDrawer();
  const { success: toastSuccess, error: toastError } = useToast();

  const isAdmin = user?.role === UserRole.ADMIN;
  const isSpaceOwner = activeSpace?.role === SpaceRole.OWNER;

  const [status, setStatus] = useState<AssistantStatusResponse | null>(null);
  const [conversations, setConversations] = useState<AssistantConversationRecord[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiAssistantMessage[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingConversation, setLoadingConversation] = useState(false);

  const [selectedProviderId, setSelectedProviderId] = useState<string>("");
  const [includeVision, setIncludeVision] = useState(false);
  const [attachedMedia, setAttachedMedia] = useState<MediaItemRecord[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [policyModalOpen, setPolicyModalOpen] = useState(false);

  const [prompt, setPrompt] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] =
    useState<AssistantConversationRecord | null>(null);
  const [deletingConv, setDeletingConv] = useState(false);
  const [confirmingActionId, setConfirmingActionId] = useState<string | null>(null);
  const [confirmedAlbumIds, setConfirmedAlbumIds] = useState<
    Record<string, string>
  >({});

  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(null);
  const [lightboxCollection, setLightboxCollection] = useState<MediaItemRecord[]>([]);
  const [dismissedContextRoute, setDismissedContextRoute] = useState<string | null>(
    null
  );
  const {
    pageContext: detectedPageContext,
    label: pageContextLabel,
    routeKey: pageContextRouteKey,
  } = useAssistantPageContext(isDrawer);
  const activePageContext =
    dismissedContextRoute === pageContextRouteKey ? null : detectedPageContext;

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const loadWorkspace = useCallback(async () => {
    setLoadingInit(true);
    try {
      const [statusRes, convRes] = await Promise.all([
        api.assistant.getStatus(),
        api.assistant.listConversations(),
      ]);
      setStatus(statusRes);
      setConversations(convRes);
      setSelectedProviderId(statusRes.activeProvider?.id ?? "");
      setIncludeVision(
        Boolean(
          statusRes.spacePolicy.allowVisionImages &&
            statusRes.activeProvider?.capabilities.supportsVision &&
            statusRes.activeProvider?.privacy.allowVisionImages
        )
      );
    } catch (err) {
      toastError(
        "Failed to load AI Assistant",
        err instanceof Error ? err.message : "Unknown error"
      );
    } finally {
      setLoadingInit(false);
    }
  }, [toastError]);

  useEffect(() => {
    abortRef.current?.abort();
    setActiveConversationId(null);
    setMessages([]);
    setAttachedMedia([]);
    void loadWorkspace();
  }, [activeSpaceId, loadWorkspace]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  useEffect(() => {
    if (!pendingPayload) return;
    if (pendingPayload.media.length > 0) {
      setAttachedMedia((prev) => {
        const merged = [...prev];
        for (const item of pendingPayload.media) {
          if (!merged.some((m) => m.id === item.id) && merged.length < 6) {
            merged.push(item);
          }
        }
        return merged;
      });
    }
    if (pendingPayload.prompt) {
      setPrompt(pendingPayload.prompt);
    }
    consumePendingPayload();
  }, [pendingPayload, consumePendingPayload]);

  const effectiveProvider = useMemo(() => {
    if (!status) return null;
    if (selectedProviderId) {
      return (
        status.availableProviders.find((p) => p.id === selectedProviderId) ??
        status.activeProvider
      );
    }
    return status.activeProvider;
  }, [status, selectedProviderId]);

  const canUseVision = Boolean(
    status?.spacePolicy.allowVisionImages &&
      effectiveProvider?.capabilities.supportsVision &&
      effectiveProvider?.privacy.allowVisionImages
  );
  const canSend = Boolean(status?.configured && status.enabledInSpace);

  const openConversation = async (id: string) => {
    if (streaming) return;
    setActiveConversationId(id);
    setMobileSidebarOpen(false);
    setLoadingConversation(true);
    try {
      const detail = await api.assistant.getConversation(id);
      setMessages(detail.messages);
    } catch (err) {
      toastError(
        "Failed to open conversation",
        err instanceof Error ? err.message : "Unknown error"
      );
    } finally {
      setLoadingConversation(false);
    }
  };

  const startNewChat = () => {
    if (streaming) return;
    setActiveConversationId(null);
    setMessages([]);
    setAttachedMedia([]);
    setMobileSidebarOpen(false);
  };

  const handleConfirmDeleteConversation = async () => {
    if (!deleteTarget) return;
    setDeletingConv(true);
    try {
      await api.assistant.deleteConversation(deleteTarget.id);
      setConversations((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      if (activeConversationId === deleteTarget.id) {
        setActiveConversationId(null);
        setMessages([]);
      }
      setDeleteTarget(null);
      toastSuccess("Conversation deleted");
    } catch (err) {
      toastError(
        "Failed to delete conversation",
        err instanceof Error ? err.message : "Unknown error"
      );
    } finally {
      setDeletingConv(false);
    }
  };

  const removeFailedTurn = useCallback((failedTurn: FailedTurnPayload) => {
    setMessages((prev) =>
      prev.filter(
        (m) =>
          m.id !== failedTurn.userMessageId &&
          m.id !== failedTurn.assistantMessageId
      )
    );
  }, []);

  const handleEditFailedTurn = useCallback(
    (failedTurn: FailedTurnPayload) => {
      if (streaming) return;
      removeFailedTurn(failedTurn);
      setPrompt(failedTurn.text);
      setAttachedMedia(failedTurn.attachedMedia);
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    },
    [removeFailedTurn, streaming]
  );

  const handleSend = async (
    overrideText?: string,
    overrideAttached?: MediaItemRecord[],
    replaceTurn?: FailedTurnPayload
  ) => {
    const text = (overrideText ?? prompt).trim();
    if (!text || streaming || !canSend) {
      return;
    }

    const tempUserId = `temp-user-${Date.now()}`;
    const tempAssistantId = `temp-assistant-${Date.now()}`;
    const currentAttached = overrideAttached
      ? [...overrideAttached]
      : [...attachedMedia];
    const nowIso = new Date().toISOString();
    let streamedAssistantMsgId: string | null = null;
    let completed = false;
    let streamErrorMessage: string | null = null;

    if (!replaceTurn) {
      setPrompt("");
      setAttachedMedia([]);
    }
    setStreaming(true);

    setMessages((prev) => {
      const base = replaceTurn
        ? prev.filter(
            (m) =>
              m.id !== replaceTurn.userMessageId &&
              m.id !== replaceTurn.assistantMessageId
          )
        : prev;
      return [
        ...base,
        {
          id: tempUserId,
          conversationId: activeConversationId ?? "",
          role: AssistantMessageRole.USER,
          content: text,
          attachedMediaIds: currentAttached.map((m) => m.id),
          attachedMedia: currentAttached,
          createdAt: nowIso,
        },
        {
          id: tempAssistantId,
          conversationId: activeConversationId ?? "",
          role: AssistantMessageRole.ASSISTANT,
          content: "",
          toolCalls: [],
          proposedActions: [],
          createdAt: nowIso,
        },
      ];
    });

    const markTurnFailed = (errMsg: string) => {
      const failedTurn: FailedTurnPayload = {
        userMessageId: tempUserId,
        assistantMessageId: streamedAssistantMsgId ?? tempAssistantId,
        text,
        attachedMedia: currentAttached,
        errorMessage: errMsg,
      };
      setMessages((prev) =>
        prev.map((m) =>
          m.id === tempUserId ||
          m.id === tempAssistantId ||
          (streamedAssistantMsgId && m.id === streamedAssistantMsgId)
            ? {
                ...m,
                errorMessage: errMsg,
                failedTurn,
              }
            : m
        )
      );
    };

    const controller = new AbortController();
    abortRef.current = controller;

    const handleStreamEvent = (evt: AssistantStreamEvent) => {
      switch (evt.event) {
        case AssistantStreamEventType.CONVERSATION_CREATED: {
          setActiveConversationId(evt.conversation.id);
          setConversations((prev) => [
            evt.conversation,
            ...prev.filter((c) => c.id !== evt.conversation.id),
          ]);
          break;
        }
        case AssistantStreamEventType.TEXT_DELTA: {
          streamedAssistantMsgId = evt.messageId;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId || m.id === evt.messageId
                ? {
                    ...m,
                    id: evt.messageId,
                    conversationId: evt.conversationId,
                    content: m.content + evt.delta,
                  }
                : m
            )
          );
          break;
        }
        case AssistantStreamEventType.TOOL_STATUS: {
          streamedAssistantMsgId = evt.messageId;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId || m.id === evt.messageId
                ? {
                    ...m,
                    id: evt.messageId,
                    conversationId: evt.conversationId,
                    toolCalls: upsertToolInvocation(m.toolCalls ?? [], evt.tool),
                  }
                : m
            )
          );
          break;
        }
        case AssistantStreamEventType.MEDIA_RESULTS: {
          streamedAssistantMsgId = evt.messageId;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId || m.id === evt.messageId
                ? {
                    ...m,
                    id: evt.messageId,
                    conversationId: evt.conversationId,
                    matchedMedia: evt.items,
                    matchedQuery: evt.query ?? null,
                  }
                : m
            )
          );
          break;
        }
        case AssistantStreamEventType.PROPOSED_ACTION: {
          streamedAssistantMsgId = evt.messageId;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId || m.id === evt.messageId
                ? {
                    ...m,
                    id: evt.messageId,
                    conversationId: evt.conversationId,
                    proposedActions: [
                      ...(m.proposedActions ?? []).filter(
                        (a) => a.id !== evt.action.id
                      ),
                      evt.action,
                    ],
                  }
                : m
            )
          );
          break;
        }
        case AssistantStreamEventType.DONE: {
          completed = true;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId || m.id === evt.message.id
                ? evt.message
                : m
            )
          );
          setActiveConversationId(evt.conversationId);
          void api.assistant
            .listConversations()
            .then(setConversations)
            .catch(() => {});
          break;
        }
        case AssistantStreamEventType.ERROR: {
          streamErrorMessage = evt.message;
          toastError("Assistant error", evt.message);
          markTurnFailed(evt.message);
          break;
        }
      }
    };

    try {
      await api.assistant.streamChat(
        {
          conversationId: activeConversationId ?? undefined,
          message: text,
          providerId: effectiveProvider?.id,
          attachedMediaIds: currentAttached.map((m) => m.id),
          includeVision: canUseVision ? includeVision : false,
          ...(activePageContext ? { pageContext: activePageContext } : {}),
        },
        {
          onEvent: handleStreamEvent,
          signal: controller.signal,
        }
      );
    } catch (err) {
      if (controller.signal.aborted) {
        if (!completed && !streamErrorMessage) {
          markTurnFailed("Response generation was stopped.");
        }
      } else if (!streamErrorMessage) {
        const message =
          err instanceof Error ? err.message : "Failed to get assistant response";
        toastError("Assistant request failed", message);
        markTurnFailed(message);
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const handleActionDecision = async (
    message: AssistantMessageRecord,
    action: AssistantProposedAction,
    decision: AssistantActionDecision
  ) => {
    setConfirmingActionId(action.id);
    try {
      const res = await api.assistant.confirmAction({
        conversationId: message.conversationId,
        messageId: message.id,
        actionId: action.id,
        decision,
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === message.id
            ? {
                ...m,
                proposedActions: (m.proposedActions ?? []).map((a) =>
                  a.id === action.id ? res.action : a
                ),
              }
            : m
        )
      );

      if (res.createdAlbumId) {
        const createdId = res.createdAlbumId;
        setConfirmedAlbumIds((prev) => ({
          ...prev,
          [action.id]: createdId,
        }));
      }

      if (decision === AssistantActionDecision.CONFIRM) {
        toastSuccess("Action applied", res.action.summary);
      } else {
        toastSuccess("Action rejected");
      }
    } catch (err) {
      toastError(
        "Failed to process action",
        err instanceof Error ? err.message : "Unknown error"
      );
    } finally {
      setConfirmingActionId(null);
    }
  };

  const handleNavigateRoute = (to: string) => {
    onClose?.();
    navigate(to);
  };

  return (
    <div className="flex h-full overflow-hidden bg-canvas relative">
      <AssistantHistorySidebar
        isDrawer={isDrawer}
        mobileSidebarOpen={mobileSidebarOpen}
        loadingInit={loadingInit}
        streaming={streaming}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onStartNewChat={startNewChat}
        onCloseSidebar={() => setMobileSidebarOpen(false)}
        onSelectConversation={(id) => void openConversation(id)}
        onRequestDeleteConversation={setDeleteTarget}
      />

      {/* Main Chat Pane */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        <AssistantHeader
          isDrawer={isDrawer}
          spaceName={activeSpace?.name}
          status={status}
          effectiveProvider={effectiveProvider}
          streaming={streaming}
          isSpaceOwner={isSpaceOwner}
          isAdmin={isAdmin}
          onOpenSidebar={() => setMobileSidebarOpen(true)}
          onSelectProvider={setSelectedProviderId}
          onOpenPolicyModal={() => setPolicyModalOpen(true)}
          onNavigateAdminProviders={() =>
            handleNavigateRoute("/admin?tab=assistant")
          }
          onExpand={onExpand}
          onClose={onClose}
        />

        {/* Messages / Empty State */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          <div className="max-w-4xl mx-auto space-y-5">
            {loadingInit || loadingConversation ? (
              <div className="space-y-4">
                <Skeleton className="h-16 w-2/3 rounded-2xl ml-auto" />
                <Skeleton className="h-32 w-3/4 rounded-2xl" />
              </div>
            ) : !status?.enabledInSpace ? (
              <EmptyState
                icon={<Shield className="h-6 w-6" />}
                title="AI Assistant is disabled in this Space"
                description="The Space owner has disabled AI Assistant access for this Space."
                actionLabel={isSpaceOwner ? "Open Space Policy" : undefined}
                onAction={
                  isSpaceOwner ? () => setPolicyModalOpen(true) : undefined
                }
              />
            ) : !status?.configured ? (
              <EmptyState
                icon={<Bot className="h-6 w-6" />}
                title="No AI Assistant provider configured"
                description="Connect a local model server (such as Ollama or LM Studio) or an external API provider to start asking questions about your gallery."
                actionLabel={isAdmin ? "Configure AI Providers" : undefined}
                onAction={
                  isAdmin
                    ? () => handleNavigateRoute("/admin?tab=assistant")
                    : undefined
                }
              />
            ) : messages.length === 0 ? (
              <div className="py-10 space-y-6">
                <div className="text-center space-y-2 max-w-lg mx-auto">
                  <div className="mx-auto h-12 w-12 rounded-2xl bg-accent-subtle text-accent flex items-center justify-center">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <h2 className="text-lg font-bold text-content-primary">
                    Ask anything about your gallery
                  </h2>
                  <p className="text-xs text-content-muted">
                    Search by scene, date, location, camera gear, OCR text, or people—and confirm suggested albums or tags before any change is applied.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-2xl mx-auto">
                  {STARTER_PROMPTS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => void handleSend(starter)}
                      className="text-left rounded-2xl border border-border-default bg-surface hover:bg-surface-hover hover:border-border-hover px-4 py-3 text-xs font-medium text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <AssistantMessageItem
                  key={msg.id}
                  msg={msg}
                  isDrawer={isDrawer}
                  streaming={streaming}
                  canSend={canSend}
                  confirmingActionId={confirmingActionId}
                  confirmedAlbumIds={confirmedAlbumIds}
                  onOpenLightbox={(item, collection) => {
                    setLightboxCollection(collection);
                    setLightboxPhoto(item);
                  }}
                  onNavigateLink={handleNavigateRoute}
                  onActionDecision={(m, action, decision) =>
                    void handleActionDecision(m, action, decision)
                  }
                  onRetryFailedTurn={(failedTurn) =>
                    void handleSend(
                      failedTurn.text,
                      failedTurn.attachedMedia,
                      failedTurn
                    )
                  }
                  onEditFailedTurn={handleEditFailedTurn}
                  onDismissFailedTurn={removeFailedTurn}
                />
              ))
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        <AssistantComposer
          isDrawer={isDrawer}
          detectedPageContext={detectedPageContext}
          activePageContext={activePageContext}
          pageContextLabel={pageContextLabel}
          pageContextRouteKey={pageContextRouteKey}
          onDismissPageContext={setDismissedContextRoute}
          attachedMedia={attachedMedia}
          onRemoveAttachedMedia={(mediaId) =>
            setAttachedMedia((prev) => prev.filter((m) => m.id !== mediaId))
          }
          onOpenPicker={() => setPickerOpen(true)}
          canUseVision={canUseVision}
          includeVision={includeVision}
          onToggleVision={() => setIncludeVision((v) => !v)}
          prompt={prompt}
          onPromptChange={setPrompt}
          textareaRef={textareaRef}
          streaming={streaming}
          canSend={canSend}
          onSend={() => void handleSend()}
          onStop={() => abortRef.current?.abort()}
        />
      </div>

      {/* Media Picker Modal */}
      <MediaAttachmentPickerModal
        isOpen={pickerOpen}
        selectedItems={attachedMedia}
        onClose={() => setPickerOpen(false)}
        onConfirm={setAttachedMedia}
      />

      {/* Space Policy Modal */}
      <SpaceAssistantPolicyModal
        isOpen={policyModalOpen}
        spaceId={activeSpaceId}
        spaceName={activeSpace?.name}
        onClose={() => setPolicyModalOpen(false)}
        onSaved={() => void loadWorkspace()}
      />

      {/* Delete Conversation Confirm */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!deletingConv) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDeleteConversation()}
        title="Delete conversation?"
        description={`Delete "${deleteTarget?.title}"? Gallery media items are unaffected.`}
        confirmLabel="Delete"
        isDestructive
        isLoading={deletingConv}
      />

      {/* Lightbox */}
      {lightboxPhoto && (
        <LightboxModal
          photo={lightboxPhoto}
          allPhotos={lightboxCollection}
          onClose={() => setLightboxPhoto(null)}
          onNavigate={(photo) => setLightboxPhoto(photo)}
          onPhotoUpdated={(updated) => {
            setLightboxPhoto(updated);
            setLightboxCollection((prev) =>
              prev.map((p) => (p.id === updated.id ? updated : p))
            );
          }}
          onPhotoRemoved={(removedId) => {
            setLightboxCollection((prev) =>
              prev.filter((p) => p.id !== removedId)
            );
            setLightboxPhoto(null);
          }}
        />
      )}
    </div>
  );
};
