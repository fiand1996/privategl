import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AssistantActionDecision,
  AssistantActionStatus,
  AssistantActionType,
  AssistantConversationRecord,
  AssistantDeploymentMode,
  AssistantMessageRecord,
  AssistantMessageRole,
  AssistantProposedAction,
  AssistantStatusResponse,
  AssistantStreamEvent,
  AssistantStreamEventType,
  AssistantToolCallStatus,
  AssistantToolInvocation,
  MediaItemRecord,
  MediaQueryInput,
  MediaTimelineView,
  SpaceRole,
  UserRole,
} from "@repo/contracts";
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  Cloud,
  Compass,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  PanelLeft,
  Pencil,
  RotateCcw,
  Send,
  Settings,
  Shield,
  Sparkles,
  Square,
  Trash2,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useToast } from "../../common/context/ToastContext";
import { api } from "../../common/lib/api-client";
import { useAssistantDrawer } from "../../context/AssistantDrawerContext";
import { useAuth } from "../../context/AuthContext";
import { useSpace } from "../../context/SpaceContext";
import {
  DEFAULT_SEARCH_FILTERS,
  buildSearchQueryParams,
} from "../search/types";
import { MediaTypeBadge } from "../photos/components/HoverMediaPreview";
import { LightboxModal } from "../photos/LightboxModal";
import { SpaceAssistantPolicyModal } from "../spaces/components/SpaceAssistantPolicyModal";
import { MarkdownMessage } from "./components/MarkdownMessage";
import { MediaAttachmentPickerModal } from "./components/MediaAttachmentPickerModal";
import { useAssistantPageContext } from "./hooks/useAssistantPageContext";

const STARTER_PROMPTS = [
  "Summarize my gallery stats, top cameras, and places",
  "Find my favorite photos from this year",
  "Search documents or receipts containing text",
  "Find portrait or night photos and suggest an album",
];

const TOOL_DISPLAY_LABELS: Record<string, string> = {
  search_media: "Searching gallery",
  find_similar_media: "Finding similar items",
  find_duplicates: "Checking duplicates",
  get_gallery_summary: "Gallery overview",
  list_people: "Checking people",
  list_tags: "Checking tags",
  list_albums: "Checking albums",
  get_album_media: "Loading album",
  get_media_details: "Reading details",
  propose_create_virtual_album: "Album proposal",
  propose_create_smart_album: "Smart album proposal",
  propose_update_album: "Album update",
  propose_delete_album: "Album removal",
  propose_add_tags: "Tag update",
  propose_remove_tags: "Tag removal",
  propose_tag_people: "People tagging",
  propose_update_media_metadata: "Metadata update",
  propose_set_favorite: "Favorite update",
  propose_set_rating: "Rating update",
  propose_archive_media: "Archive update",
  propose_trash_media: "Trash update",
};

function formatToolDisplayLabel(toolName: string): string {
  const mapped = TOOL_DISPLAY_LABELS[toolName];
  if (mapped) return mapped;
  const cleaned = toolName.replace(/^propose_/, "").replace(/_/g, " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : "Gallery step";
}

function upsertToolInvocation(
  list: AssistantToolInvocation[],
  incoming: AssistantToolInvocation
): AssistantToolInvocation[] {
  const idx = list.findIndex((t) => t.id === incoming.id);
  if (idx < 0) return [...list, incoming];
  const next = [...list];
  next[idx] = incoming;
  return next;
}

function buildDeepLinkFromQuery(
  query?: MediaQueryInput | null
): { label: string; to: string } | null {
  if (!query) return null;
  if (query.albumId) {
    return { label: "Open Album", to: `/albums/${query.albumId}` };
  }
  if (query.topic) {
    return {
      label: "Open Topic",
      to: `/explore/curated?type=topic&value=${encodeURIComponent(query.topic)}`,
    };
  }
  if (query.tagId) {
    return {
      label: "Open Tag",
      to: `/explore/curated?type=tag&value=${encodeURIComponent(query.tagId)}`,
    };
  }

  const hasDates = Boolean(query.dateFrom || query.dateTo);
  const params = buildSearchQueryParams({
    ...DEFAULT_SEARCH_FILTERS,
    query: query.search ?? "",
    searchType: query.searchType ?? "context",
    similarToId: query.similarToId ?? "",
    personIds: query.personIds ?? (query.personId ? [query.personId] : []),
    datePreset: hasDates ? "custom" : "all",
    customFrom: query.dateFrom ?? "",
    customTo: query.dateTo ?? "",
    mediaMode: query.mediaType ?? "all",
    cameraMake: query.cameraMake ?? "",
    cameraModel: query.cameraModel ?? "",
    lensModel: query.lensModel ?? "",
    locationCountry: query.locationCountry ?? "",
    locationState: query.locationState ?? "",
    locationCity: query.locationCity ?? "",
    favoriteOnly: Boolean(query.favoriteOnly),
    hasOcr: Boolean(query.hasOcr),
    libraryScope: query.view ?? MediaTimelineView.LIBRARY,
  });

  const qs = params.toString();
  if (!qs) return null;
  return { label: "Open in Search", to: `/search?${qs}` };
}

interface FailedTurnPayload {
  userMessageId: string;
  assistantMessageId: string;
  text: string;
  attachedMedia: MediaItemRecord[];
  errorMessage: string;
}

type UiAssistantMessage = AssistantMessageRecord & {
  errorMessage?: string;
  failedTurn?: FailedTurnPayload;
};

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
    if (!text || streaming || !status?.configured || !status.enabledInSpace) {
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

  return (
    <div className="flex h-full overflow-hidden bg-canvas relative">
      {/* Conversation History Sidebar */}
      <aside
        className={`${
          isDrawer
            ? "absolute inset-y-0 left-0 z-30"
            : "fixed inset-y-0 left-0 z-30 md:static md:translate-x-0"
        } w-64 shrink-0 border-r border-border-default bg-surface flex flex-col transition-transform duration-200 ${
          mobileSidebarOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        }`}
      >
        <div className="p-3 border-b border-border-subtle flex items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            onClick={startNewChat}
            disabled={streaming}
            className="flex-1 justify-start"
          >
            <MessageSquarePlus className="h-4 w-4" />
            New Chat
          </Button>
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            className={`${
              isDrawer ? "" : "md:hidden"
            } p-1.5 rounded-lg text-content-muted hover:text-content-primary hover:bg-surface-hover cursor-pointer`}
            aria-label="Close history"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {loadingInit ? (
            <div className="space-y-2 p-2">
              <Skeleton className="h-9 rounded-xl" />
              <Skeleton className="h-9 rounded-xl" />
              <Skeleton className="h-9 rounded-xl" />
            </div>
          ) : conversations.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-content-subtle">
              No conversations in this Space yet.
            </div>
          ) : (
            conversations.map((conv) => {
              const active = conv.id === activeConversationId;
              return (
                <div
                  key={conv.id}
                  className={`group flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs transition-colors ${
                    active
                      ? "bg-accent-subtle text-accent font-semibold"
                      : "text-content-secondary hover:bg-surface-hover hover:text-content-primary"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void openConversation(conv.id)}
                    className="flex-1 min-w-0 text-left truncate cursor-pointer"
                    title={conv.title}
                  >
                    {conv.title}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTarget(conv);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-content-muted hover:text-danger hover:bg-danger-subtle transition-opacity cursor-pointer"
                    title="Delete conversation"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className={
            isDrawer
              ? "absolute inset-0 z-20 bg-overlay"
              : "fixed inset-0 z-20 bg-overlay md:hidden"
          }
        />
      )}

      {/* Main Chat Pane */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* Header */}
        <header className="shrink-0 border-b border-border-default bg-surface/60 backdrop-blur-md px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className={`${
                isDrawer ? "" : "md:hidden"
              } p-1.5 rounded-lg text-content-secondary hover:bg-surface-hover cursor-pointer`}
              aria-label="Open conversations"
            >
              <PanelLeft className="h-4.5 w-4.5" />
            </button>
            <div className="h-8 w-8 rounded-xl bg-accent-subtle text-accent flex items-center justify-center shrink-0">
              <Bot className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-sm font-bold text-content-primary">
                  AI Assistant
                </h1>
                {!isDrawer && activeSpace && (
                  <Badge variant="outline">{activeSpace.name}</Badge>
                )}
                {effectiveProvider && (
                  <Badge
                    variant={
                      effectiveProvider.deploymentMode ===
                      AssistantDeploymentMode.LOCAL
                        ? "success"
                        : "info"
                    }
                    className={isDrawer ? "max-w-[180px]" : undefined}
                  >
                    {effectiveProvider.deploymentMode ===
                    AssistantDeploymentMode.LOCAL ? (
                      <Cpu className="h-3 w-3 shrink-0" />
                    ) : (
                      <Cloud className="h-3 w-3 shrink-0" />
                    )}
                    <span className="truncate">
                      {effectiveProvider.name} · {effectiveProvider.model}
                    </span>
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {status && status.availableProviders.length > 1 && (
              <select
                value={effectiveProvider?.id ?? ""}
                onChange={(e) => setSelectedProviderId(e.target.value)}
                disabled={streaming}
                className="bg-canvas border border-border-default rounded-full px-3 py-1 text-xs text-content-primary focus:outline-none focus:border-accent max-w-[160px]"
                aria-label="Select AI Provider"
              >
                {status.availableProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.model})
                  </option>
                ))}
              </select>
            )}

            {isSpaceOwner && (
              <Button
                type="button"
                size={isDrawer ? "icon" : "sm"}
                variant={isDrawer ? "ghost" : "outline"}
                onClick={() => setPolicyModalOpen(true)}
                title="Space AI Assistant Policy"
              >
                <Shield className="h-3.5 w-3.5" />
                {!isDrawer && <span>Space Policy</span>}
              </Button>
            )}

            {isAdmin && (
              <Button
                type="button"
                size={isDrawer ? "icon" : "sm"}
                variant="ghost"
                onClick={() => {
                  onClose?.();
                  navigate("/admin?tab=assistant");
                }}
                title="Manage AI Providers"
              >
                <Settings className="h-3.5 w-3.5" />
                {!isDrawer && <span>Providers</span>}
              </Button>
            )}

            {isDrawer && onExpand && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={onExpand}
                title="Open full page"
                aria-label="Open full page"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            )}

            {isDrawer && onClose && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={onClose}
                title="Close assistant"
                aria-label="Close assistant"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </header>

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
                    ? () => {
                        onClose?.();
                        navigate("/admin?tab=assistant");
                      }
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
              messages.map((msg) => {
                const isUser = msg.role === AssistantMessageRole.USER;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-2 ${
                      isUser ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed space-y-3 ${
                        isUser
                          ? msg.errorMessage
                            ? "bg-accent/85 text-accent-foreground ring-1 ring-danger/60"
                            : "bg-accent text-accent-foreground"
                          : msg.errorMessage
                            ? "bg-surface border border-danger-border text-content-primary"
                            : "bg-surface border border-border-default text-content-primary"
                      }`}
                    >
                      {/* Attached Media on User Turn */}
                      {msg.attachedMedia && msg.attachedMedia.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {msg.attachedMedia.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                setLightboxCollection(msg.attachedMedia ?? [item]);
                                setLightboxPhoto(item);
                              }}
                              className="relative h-14 w-14 overflow-hidden rounded-xl border border-border-strong bg-muted cursor-pointer"
                              title={item.filename}
                            >
                              <img
                                src={api.photos.getThumbnailUrl(
                                  item.id,
                                  "small",
                                  item.updatedAt
                                )}
                                alt={item.filename}
                                className="h-full w-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Tool Status Pills */}
                      {!isUser && msg.toolCalls && msg.toolCalls.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {msg.toolCalls.map((tool) => (
                            <Badge
                              key={tool.id}
                              variant={
                                tool.status === AssistantToolCallStatus.FAILED
                                  ? "danger"
                                  : tool.status ===
                                      AssistantToolCallStatus.COMPLETED
                                    ? "success"
                                    : "info"
                              }
                            >
                              {tool.status === AssistantToolCallStatus.RUNNING ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : tool.status ===
                                AssistantToolCallStatus.FAILED ? (
                                <AlertCircle className="h-3 w-3" />
                              ) : (
                                <Wrench className="h-3 w-3" />
                              )}
                              <span>
                                {formatToolDisplayLabel(tool.toolName)}
                                {tool.status === AssistantToolCallStatus.RUNNING &&
                                !tool.summary
                                  ? "..."
                                  : ""}
                              </span>
                              {tool.summary && (
                                <span className="opacity-80">
                                  · {tool.summary}
                                </span>
                              )}
                            </Badge>
                          ))}
                        </div>
                      )}

                      {/* Message Text */}
                      {msg.content ? (
                        isUser ? (
                          <div className="whitespace-pre-wrap break-words">
                            {msg.content}
                          </div>
                        ) : (
                          <MarkdownMessage content={msg.content} />
                        )
                      ) : (
                        !isUser &&
                        streaming && (
                          <div className="flex items-center gap-2 text-xs text-content-muted">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Thinking...</span>
                          </div>
                        )
                      )}

                      {/* Error Notice on Failed Assistant Turn */}
                      {!isUser && msg.errorMessage && (
                        <div className="rounded-xl border border-danger-border bg-danger-subtle px-3 py-2 text-xs text-danger flex items-start gap-2">
                          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                          <span className="break-words">{msg.errorMessage}</span>
                        </div>
                      )}

                      {/* Matched Media Grid */}
                      {!isUser &&
                        msg.matchedMedia &&
                        msg.matchedMedia.length > 0 && (
                          <div className="space-y-2 pt-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-content-muted">
                                Matched Media ({msg.matchedMedia.length})
                              </span>
                              {(() => {
                                const deepLink = buildDeepLinkFromQuery(
                                  msg.matchedQuery
                                );
                                if (!deepLink) return null;
                                return (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose?.();
                                      navigate(deepLink.to);
                                    }}
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline cursor-pointer"
                                  >
                                    <span>{deepLink.label}</span>
                                    <ExternalLink className="h-3 w-3" />
                                  </button>
                                );
                              })()}
                            </div>
                            <div
                              className={
                                isDrawer
                                  ? "grid grid-cols-3 gap-2"
                                  : "grid grid-cols-3 sm:grid-cols-6 gap-2"
                              }
                            >
                              {msg.matchedMedia.map((item) => (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => {
                                    setLightboxCollection(
                                      msg.matchedMedia ?? [item]
                                    );
                                    setLightboxPhoto(item);
                                  }}
                                  className="group relative aspect-square overflow-hidden rounded-xl border border-border-subtle bg-muted hover:border-accent transition-all cursor-pointer"
                                  title={item.filename}
                                >
                                  <img
                                    src={api.photos.getThumbnailUrl(
                                      item.id,
                                      "small",
                                      item.updatedAt
                                    )}
                                    alt={item.filename}
                                    loading="lazy"
                                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-200"
                                  />
                                  <MediaTypeBadge item={item} variant="grid" />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                      {/* Proposed Actions */}
                      {!isUser &&
                        msg.proposedActions &&
                        msg.proposedActions.length > 0 && (
                          <div className="space-y-2 pt-1">
                            {msg.proposedActions.map((action) => {
                              const pending =
                                action.status === AssistantActionStatus.PENDING;
                              const busy = confirmingActionId === action.id;
                              return (
                                <div
                                  key={action.id}
                                  className="rounded-xl border border-border-default bg-canvas p-3 flex flex-wrap items-center justify-between gap-3"
                                >
                                  <div className="space-y-1 min-w-0">
                                    <div className="text-xs font-semibold text-content-primary">
                                      {action.summary}
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <Badge
                                        variant={
                                          action.status ===
                                          AssistantActionStatus.CONFIRMED
                                            ? "success"
                                            : action.status ===
                                                AssistantActionStatus.REJECTED
                                              ? "outline"
                                              : action.status ===
                                                  AssistantActionStatus.FAILED
                                                ? "danger"
                                                : "warning"
                                        }
                                      >
                                        {action.status}
                                      </Badge>
                                      {action.errorMessage && (
                                        <span className="text-[11px] text-danger">
                                          {action.errorMessage}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {pending && (
                                    <div className="flex items-center gap-2 shrink-0">
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        disabled={busy}
                                        onClick={() =>
                                          void handleActionDecision(
                                            msg,
                                            action,
                                            AssistantActionDecision.REJECT
                                          )
                                        }
                                      >
                                        <XCircle className="h-3.5 w-3.5" />
                                        Reject
                                      </Button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant={
                                          action.type ===
                                            AssistantActionType.DELETE_ALBUM ||
                                          (action.payload.type ===
                                            AssistantActionType.TRASH_MEDIA &&
                                            action.payload.isTrashed)
                                            ? "danger"
                                            : "primary"
                                        }
                                        isLoading={busy}
                                        onClick={() =>
                                          void handleActionDecision(
                                            msg,
                                            action,
                                            AssistantActionDecision.CONFIRM
                                          )
                                        }
                                      >
                                        <Check className="h-3.5 w-3.5" />
                                        {action.type ===
                                        AssistantActionType.DELETE_ALBUM
                                          ? "Confirm Delete"
                                          : action.payload.type ===
                                              AssistantActionType.TRASH_MEDIA
                                            ? action.payload.isTrashed
                                              ? "Confirm Trash"
                                              : "Confirm Restore"
                                            : "Confirm"}
                                      </Button>
                                    </div>
                                  )}
                                  {action.status ===
                                    AssistantActionStatus.CONFIRMED && (
                                    <div className="flex items-center gap-2 shrink-0">
                                      {(() => {
                                        const albumId =
                                          confirmedAlbumIds[action.id] ??
                                          (action.payload.type ===
                                          AssistantActionType.UPDATE_ALBUM
                                            ? action.payload.albumId
                                            : undefined);
                                        if (!albumId) return null;
                                        return (
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            onClick={() => {
                                              onClose?.();
                                              navigate(`/albums/${albumId}`);
                                            }}
                                          >
                                            <ExternalLink className="h-3 w-3" />
                                            Open Album
                                          </Button>
                                        );
                                      })()}
                                      <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                    </div>
                    {isUser && msg.errorMessage && (
                      <div className="flex items-center gap-1.5 text-[11px] text-danger px-1">
                        <AlertCircle className="h-3 w-3 shrink-0" />
                        <span>Not sent — failed to get response</span>
                      </div>
                    )}
                    {!isUser && msg.failedTurn && (
                      <div className="flex flex-wrap items-center gap-1.5 px-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            streaming ||
                            !status?.configured ||
                            !status.enabledInSpace
                          }
                          onClick={() =>
                            void handleSend(
                              msg.failedTurn!.text,
                              msg.failedTurn!.attachedMedia,
                              msg.failedTurn!
                            )
                          }
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Retry
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={streaming}
                          onClick={() => handleEditFailedTurn(msg.failedTurn!)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={streaming}
                          onClick={() => removeFailedTurn(msg.failedTurn!)}
                        >
                          <X className="h-3.5 w-3.5" />
                          Dismiss
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="shrink-0 border-t border-border-default bg-surface/60 backdrop-blur-md px-4 py-3">
          <div className="max-w-4xl mx-auto space-y-2.5">
            {isDrawer && detectedPageContext && pageContextLabel && (
              <div className="flex items-center justify-between gap-2">
                {activePageContext ? (
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] text-content-secondary max-w-full">
                    <Compass className="h-3 w-3 text-accent shrink-0" />
                    <span className="truncate">
                      Context: <strong className="font-medium text-content-primary">{pageContextLabel}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setDismissedContextRoute(pageContextRouteKey)}
                      className="text-content-muted hover:text-content-primary cursor-pointer ml-0.5"
                      title="Ignore current page context"
                      aria-label="Ignore current page context"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDismissedContextRoute(null)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-border-default px-2.5 py-1 text-[11px] text-content-muted hover:text-content-primary hover:border-border-hover cursor-pointer"
                  >
                    <Compass className="h-3 w-3 shrink-0" />
                    <span>Include page context ({pageContextLabel})</span>
                  </button>
                )}
              </div>
            )}
            {attachedMedia.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {attachedMedia.map((item) => (
                  <div
                    key={item.id}
                    className="relative group h-12 w-12 rounded-xl overflow-hidden border border-border-default bg-muted"
                  >
                    <img
                      src={api.photos.getThumbnailUrl(
                        item.id,
                        "small",
                        item.updatedAt
                      )}
                      alt={item.filename}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setAttachedMedia((prev) =>
                          prev.filter((m) => m.id !== item.id)
                        )
                      }
                      className="absolute top-0.5 right-0.5 rounded-full bg-overlay p-0.5 text-media-badge-foreground opacity-80 hover:opacity-100 cursor-pointer"
                      aria-label={`Remove ${item.filename}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2">
              <Button
                type="button"
                size="icon"
                variant="outline"
                disabled={streaming || !status?.configured || !status.enabledInSpace}
                onClick={() => setPickerOpen(true)}
                title="Attach Space media as context"
              >
                <ImagePlus className="h-4 w-4" />
              </Button>

              {canUseVision && (
                <Button
                  type="button"
                  size="icon"
                  variant={includeVision ? "subtle" : "outline"}
                  disabled={streaming}
                  onClick={() => setIncludeVision((v) => !v)}
                  title={
                    includeVision
                      ? "Vision enabled (thumbnails attached will be sent)"
                      : "Vision off (metadata & OCR only)"
                  }
                >
                  {includeVision ? (
                    <Eye className="h-4 w-4" />
                  ) : (
                    <EyeOff className="h-4 w-4" />
                  )}
                </Button>
              )}

              <textarea
                ref={textareaRef}
                rows={1}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                disabled={
                  streaming || !status?.configured || !status.enabledInSpace
                }
                placeholder={
                  status?.configured && status.enabledInSpace
                    ? "Ask about your photos, OCR text, cameras, places, or ask to organize an album..."
                    : "Configure a provider to start chatting..."
                }
                className="flex-1 resize-none rounded-2xl border border-border-default bg-canvas px-4 py-2.5 text-sm text-content-primary placeholder:text-content-muted focus:outline-none focus:border-accent disabled:opacity-50 max-h-36"
              />

              {streaming ? (
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={
                    !prompt.trim() ||
                    !status?.configured ||
                    !status.enabledInSpace
                  }
                  onClick={() => void handleSend()}
                >
                  <Send className="h-4 w-4" />
                  Send
                </Button>
              )}
            </div>
          </div>
        </div>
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
