import { AssistantPageContext, MediaItemRecord } from "@repo/contracts";
import { Compass, Eye, EyeOff, ImagePlus, Send, Square, X } from "lucide-react";
import React from "react";
import { Button } from "../../../common/components/ui/Button";
import { api } from "../../../common/lib/api-client";

interface AssistantComposerProps {
  isDrawer: boolean;
  detectedPageContext: AssistantPageContext | null;
  activePageContext: AssistantPageContext | null;
  pageContextLabel: string | null;
  pageContextRouteKey: string;
  onDismissPageContext: (routeKey: string | null) => void;
  attachedMedia: MediaItemRecord[];
  onRemoveAttachedMedia: (mediaId: string) => void;
  onOpenPicker: () => void;
  canUseVision: boolean;
  includeVision: boolean;
  onToggleVision: () => void;
  prompt: string;
  onPromptChange: (value: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  streaming: boolean;
  canSend: boolean;
  onSend: () => void;
  onStop: () => void;
}

export const AssistantComposer: React.FC<AssistantComposerProps> = ({
  isDrawer,
  detectedPageContext,
  activePageContext,
  pageContextLabel,
  pageContextRouteKey,
  onDismissPageContext,
  attachedMedia,
  onRemoveAttachedMedia,
  onOpenPicker,
  canUseVision,
  includeVision,
  onToggleVision,
  prompt,
  onPromptChange,
  textareaRef,
  streaming,
  canSend,
  onSend,
  onStop,
}) => (
  <div className="shrink-0 border-t border-border-default bg-surface/60 backdrop-blur-md px-4 py-3">
    <div className="max-w-4xl mx-auto space-y-2.5">
      {isDrawer && detectedPageContext && pageContextLabel && (
        <div className="flex items-center justify-between gap-2">
          {activePageContext ? (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] text-content-secondary max-w-full">
              <Compass className="h-3 w-3 text-accent shrink-0" />
              <span className="truncate">
                Context:{" "}
                <strong className="font-medium text-content-primary">
                  {pageContextLabel}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => onDismissPageContext(pageContextRouteKey)}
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
              onClick={() => onDismissPageContext(null)}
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
                onClick={() => onRemoveAttachedMedia(item.id)}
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
          disabled={streaming || !canSend}
          onClick={onOpenPicker}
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
            onClick={onToggleVision}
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
          onChange={(e) => onPromptChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onSend();
            }
          }}
          disabled={streaming || !canSend}
          placeholder={
            canSend
              ? "Ask about your photos, OCR text, cameras, places, or ask to organize an album..."
              : "Configure a provider to start chatting..."
          }
          className="flex-1 resize-none rounded-2xl border border-border-default bg-canvas px-4 py-2.5 text-sm text-content-primary placeholder:text-content-muted focus:outline-none focus:border-accent disabled:opacity-50 max-h-36"
        />

        {streaming ? (
          <Button type="button" variant="danger" onClick={onStop}>
            <Square className="h-3.5 w-3.5 fill-current" />
            Stop
          </Button>
        ) : (
          <Button
            type="button"
            disabled={!prompt.trim() || !canSend}
            onClick={onSend}
          >
            <Send className="h-4 w-4" />
            Send
          </Button>
        )}
      </div>
    </div>
  </div>
);
