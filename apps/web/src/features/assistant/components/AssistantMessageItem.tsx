import {
  AssistantActionDecision,
  AssistantActionStatus,
  AssistantActionType,
  AssistantMessageRecord,
  AssistantMessageRole,
  AssistantProposedAction,
  AssistantToolCallStatus,
  MediaItemRecord,
} from "@repo/contracts";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Pencil,
  RotateCcw,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import React from "react";
import { Badge } from "../../../common/components/ui/Badge";
import { Button } from "../../../common/components/ui/Button";
import { api } from "../../../common/lib/api-client";
import { MediaTypeBadge } from "../../photos/components/HoverMediaPreview";
import {
  FailedTurnPayload,
  UiAssistantMessage,
  buildDeepLinkFromQuery,
  formatToolDisplayLabel,
} from "../utils/assistantFormatters";
import { MarkdownMessage } from "./MarkdownMessage";

interface AssistantMessageItemProps {
  msg: UiAssistantMessage;
  isDrawer: boolean;
  streaming: boolean;
  canSend: boolean;
  confirmingActionId: string | null;
  confirmedAlbumIds: Record<string, string>;
  onOpenLightbox: (item: MediaItemRecord, collection: MediaItemRecord[]) => void;
  onNavigateLink: (to: string) => void;
  onActionDecision: (
    message: AssistantMessageRecord,
    action: AssistantProposedAction,
    decision: AssistantActionDecision
  ) => void;
  onRetryFailedTurn: (failedTurn: FailedTurnPayload) => void;
  onEditFailedTurn: (failedTurn: FailedTurnPayload) => void;
  onDismissFailedTurn: (failedTurn: FailedTurnPayload) => void;
}

export const AssistantMessageItem: React.FC<AssistantMessageItemProps> = ({
  msg,
  isDrawer,
  streaming,
  canSend,
  confirmingActionId,
  confirmedAlbumIds,
  onOpenLightbox,
  onNavigateLink,
  onActionDecision,
  onRetryFailedTurn,
  onEditFailedTurn,
  onDismissFailedTurn,
}) => {
  const isUser = msg.role === AssistantMessageRole.USER;
  const deepLink = buildDeepLinkFromQuery(msg.matchedQuery);

  return (
    <div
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
                onClick={() =>
                  onOpenLightbox(item, msg.attachedMedia ?? [item])
                }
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
                    : tool.status === AssistantToolCallStatus.COMPLETED
                      ? "success"
                      : "info"
                }
              >
                {tool.status === AssistantToolCallStatus.RUNNING ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : tool.status === AssistantToolCallStatus.FAILED ? (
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
                  <span className="opacity-80">· {tool.summary}</span>
                )}
              </Badge>
            ))}
          </div>
        )}

        {/* Message Text */}
        {msg.content ? (
          isUser ? (
            <div className="whitespace-pre-wrap break-words">{msg.content}</div>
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
        {!isUser && msg.matchedMedia && msg.matchedMedia.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-content-muted">
                Matched Media ({msg.matchedMedia.length})
              </span>
              {deepLink && (
                <button
                  type="button"
                  onClick={() => onNavigateLink(deepLink.to)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline cursor-pointer"
                >
                  <span>{deepLink.label}</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              )}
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
                  onClick={() =>
                    onOpenLightbox(item, msg.matchedMedia ?? [item])
                  }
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
        {!isUser && msg.proposedActions && msg.proposedActions.length > 0 && (
          <div className="space-y-2 pt-1">
            {msg.proposedActions.map((action) => {
              const pending = action.status === AssistantActionStatus.PENDING;
              const busy = confirmingActionId === action.id;
              const albumId =
                confirmedAlbumIds[action.id] ??
                (action.payload.type === AssistantActionType.UPDATE_ALBUM
                  ? action.payload.albumId
                  : undefined);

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
                          action.status === AssistantActionStatus.CONFIRMED
                            ? "success"
                            : action.status === AssistantActionStatus.REJECTED
                              ? "outline"
                              : action.status === AssistantActionStatus.FAILED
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
                        disabled={busy || streaming}
                        title={
                          streaming
                            ? "Wait for the assistant response to finish"
                            : undefined
                        }
                        onClick={() =>
                          onActionDecision(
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
                          action.type === AssistantActionType.DELETE_ALBUM ||
                          (action.payload.type ===
                            AssistantActionType.TRASH_MEDIA &&
                            action.payload.isTrashed)
                            ? "danger"
                            : "primary"
                        }
                        disabled={busy || streaming}
                        isLoading={busy}
                        title={
                          streaming
                            ? "Wait for the assistant response to finish"
                            : undefined
                        }
                        onClick={() =>
                          onActionDecision(
                            msg,
                            action,
                            AssistantActionDecision.CONFIRM
                          )
                        }
                      >
                        <Check className="h-3.5 w-3.5" />
                        {action.type === AssistantActionType.DELETE_ALBUM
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

                  {action.status === AssistantActionStatus.CONFIRMED && (
                    <div className="flex items-center gap-2 shrink-0">
                      {albumId && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onNavigateLink(`/albums/${albumId}`)}
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open Album
                        </Button>
                      )}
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
            disabled={streaming || !canSend}
            onClick={() => onRetryFailedTurn(msg.failedTurn!)}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Retry
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={streaming}
            onClick={() => onEditFailedTurn(msg.failedTurn!)}
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={streaming}
            onClick={() => onDismissFailedTurn(msg.failedTurn!)}
          >
            <X className="h-3.5 w-3.5" />
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
};
