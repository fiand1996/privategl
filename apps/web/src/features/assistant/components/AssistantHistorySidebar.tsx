import { AssistantConversationRecord } from "@repo/contracts";
import { MessageSquarePlus, Trash2, X } from "lucide-react";
import React from "react";
import { Button } from "../../../common/components/ui/Button";
import { Skeleton } from "../../../common/components/ui/Skeleton";

interface AssistantHistorySidebarProps {
  isDrawer: boolean;
  mobileSidebarOpen: boolean;
  loadingInit: boolean;
  streaming: boolean;
  conversations: AssistantConversationRecord[];
  activeConversationId: string | null;
  onStartNewChat: () => void;
  onCloseSidebar: () => void;
  onSelectConversation: (id: string) => void;
  onRequestDeleteConversation: (conv: AssistantConversationRecord) => void;
}

export const AssistantHistorySidebar: React.FC<AssistantHistorySidebarProps> = ({
  isDrawer,
  mobileSidebarOpen,
  loadingInit,
  streaming,
  conversations,
  activeConversationId,
  onStartNewChat,
  onCloseSidebar,
  onSelectConversation,
  onRequestDeleteConversation,
}) => (
  <>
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
          onClick={onStartNewChat}
          disabled={streaming}
          className="flex-1 justify-start"
        >
          <MessageSquarePlus className="h-4 w-4" />
          New Chat
        </Button>
        <button
          type="button"
          onClick={onCloseSidebar}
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
                  onClick={() => onSelectConversation(conv.id)}
                  className="flex-1 min-w-0 text-left truncate cursor-pointer"
                  title={conv.title}
                >
                  {conv.title}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestDeleteConversation(conv);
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
        onClick={onCloseSidebar}
        className={
          isDrawer
            ? "absolute inset-0 z-20 bg-overlay"
            : "fixed inset-0 z-20 bg-overlay md:hidden"
        }
      />
    )}
  </>
);
