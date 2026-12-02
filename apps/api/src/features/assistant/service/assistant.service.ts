import crypto from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import {
  AssistantChatInput,
  AssistantConfirmActionInput,
  AssistantConfirmActionResult,
  AssistantConversationDetailResponse,
  AssistantConversationRecord,
  AssistantMessageRole,
  AssistantProposedAction,
  AssistantProviderConfig,
  AssistantStatusResponse,
  AssistantStreamEvent,
  AssistantStreamEventType,
  AssistantToolCallStatus,
  AssistantToolInvocation,
  CreateAssistantProviderInput,
  MediaItemRecord,
  MediaQueryInput,
  SpaceAssistantPolicy,
  SpaceRole,
  TestAssistantProviderInput,
  TestAssistantProviderResult,
  UpdateAssistantProviderInput,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import {
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import {
  buildConversationHistoryMessages,
  buildEmptyResponseFallback,
  buildSystemPrompt,
  loadVisionAttachments,
} from "../helper/assistant-prompt.helper.js";
import type {
  LlmChatMessage,
  LlmImageAttachment,
  LlmToolCall,
} from "../provider/assistant-provider.types.js";
import { getAssistantProviderAdapter } from "../provider/provider-factory.js";
import {
  assistantConversations,
  assistantMessages,
  assistantProviders,
  type AssistantConversationDbRecord,
  type AssistantProviderDbRecord,
} from "../schema/assistant.schema.js";
import { AssistantActionService } from "./assistant-action.service.js";
import { AssistantConversationService } from "./assistant-conversation.service.js";
import { AssistantProviderService } from "./assistant-provider.service.js";
import { AssistantToolsService } from "./assistant-tools.service.js";

const MAX_TOOL_ITERATIONS = 6;
const MAX_VISION_IMAGES_PER_TURN = 8;
const HISTORY_LIMIT = 16;

const log = createScopedLogger("AssistantService");

export class AssistantService {
  public static formatProvider(
    row: AssistantProviderDbRecord
  ): AssistantProviderConfig {
    return AssistantProviderService.formatProvider(row);
  }

  public static listProviders(): Promise<AssistantProviderConfig[]> {
    return AssistantProviderService.listProviders();
  }

  public static createProvider(
    userId: string,
    input: CreateAssistantProviderInput
  ): Promise<AssistantProviderConfig> {
    return AssistantProviderService.createProvider(userId, input);
  }

  public static updateProvider(
    id: string,
    input: UpdateAssistantProviderInput
  ): Promise<AssistantProviderConfig> {
    return AssistantProviderService.updateProvider(id, input);
  }

  public static deleteProvider(id: string): Promise<void> {
    return AssistantProviderService.deleteProvider(id);
  }

  public static testProvider(
    input: TestAssistantProviderInput
  ): Promise<TestAssistantProviderResult> {
    return AssistantProviderService.testProvider(input);
  }

  public static getSpacePolicy(
    spaceId: string
  ): Promise<SpaceAssistantPolicy> {
    return AssistantProviderService.getSpacePolicy(spaceId);
  }

  public static updateSpacePolicy(
    spaceId: string,
    input: Partial<SpaceAssistantPolicy>
  ): Promise<SpaceAssistantPolicy> {
    return AssistantProviderService.updateSpacePolicy(spaceId, input);
  }

  public static getStatus(spaceId: string): Promise<AssistantStatusResponse> {
    return AssistantProviderService.getStatus(spaceId);
  }

  public static listConversations(
    spaceId: string,
    userId: string
  ): Promise<AssistantConversationRecord[]> {
    return AssistantConversationService.listConversations(spaceId, userId);
  }

  public static getConversation(
    id: string,
    spaceId: string,
    userId: string
  ): Promise<AssistantConversationDetailResponse> {
    return AssistantConversationService.getConversation(id, spaceId, userId);
  }

  public static deleteConversation(
    id: string,
    spaceId: string,
    userId: string
  ): Promise<void> {
    return AssistantConversationService.deleteConversation(id, spaceId, userId);
  }

  public static confirmAction(params: {
    spaceId: string;
    userId: string;
    input: AssistantConfirmActionInput;
  }): Promise<AssistantConfirmActionResult> {
    return AssistantActionService.confirmAction(params);
  }

  public static async streamChat(params: {
    spaceId: string;
    spaceRole: SpaceRole;
    userId: string;
    input: AssistantChatInput;
    emit: (event: AssistantStreamEvent) => void;
    signal?: AbortSignal;
  }): Promise<void> {
    const { spaceId, spaceRole, userId, input, emit, signal } = params;
    const policy = await AssistantProviderService.getSpacePolicy(spaceId);
    if (!policy.enabled) {
      throw new ForbiddenError("AI Assistant is disabled in this Space");
    }

    const enabledProviders = db
      .select()
      .from(assistantProviders)
      .where(eq(assistantProviders.isEnabled, true))
      .orderBy(desc(assistantProviders.isDefault), asc(assistantProviders.name))
      .all();

    const providerRow = AssistantProviderService.selectEffectiveProvider(
      enabledProviders,
      policy,
      input.providerId
    );
    if (!providerRow) {
      throw new ServiceUnavailableError(
        "No assistant provider is configured or allowed for this Space"
      );
    }

    const runtimeConfig = AssistantProviderService.toRuntimeConfig(providerRow);
    const providerConfig = AssistantProviderService.formatProvider(providerRow);
    const allowTools =
      input.enableTools !== false && providerConfig.capabilities.supportsTools;
    const allowVision =
      input.includeVision !== false &&
      providerConfig.capabilities.supportsVision &&
      providerConfig.privacy.allowVisionImages &&
      policy.allowVisionImages;

    let conversation: AssistantConversationDbRecord;
    let isNewConversation = false;

    if (input.conversationId) {
      const found = db
        .select()
        .from(assistantConversations)
        .where(
          and(
            eq(assistantConversations.id, input.conversationId),
            eq(assistantConversations.spaceId, spaceId),
            eq(assistantConversations.userId, userId)
          )
        )
        .get();
      if (!found) {
        throw new NotFoundError("Assistant conversation not found");
      }
      conversation = found;
    } else {
      isNewConversation = true;
      const now = new Date();
      const rawTitle = input.message.replace(/\s+/g, " ").trim();
      const title =
        rawTitle.length > 60 ? `${rawTitle.slice(0, 57)}...` : rawTitle;
      conversation = db
        .insert(assistantConversations)
        .values({
          id: crypto.randomUUID(),
          spaceId,
          userId,
          title: title || "New conversation",
          lastMessageAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    }

    if (isNewConversation) {
      emit({
        event: AssistantStreamEventType.CONVERSATION_CREATED,
        conversation: AssistantConversationService.formatConversation(
          conversation,
          0
        ),
      });
    }

    const attachedIds = Array.from(new Set(input.attachedMediaIds ?? []));
    const attachedMedia: MediaItemRecord[] = [];
    for (const mediaId of attachedIds) {
      const item = await PhotoService.getById(mediaId, spaceId);
      attachedMedia.push(item);
    }

    const historyRows = db
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.conversationId, conversation.id))
      .orderBy(desc(assistantMessages.createdAt))
      .limit(HISTORY_LIMIT)
      .all()
      .reverse();

    const historyMessages = buildConversationHistoryMessages(historyRows);
    const llmMessages: LlmChatMessage[] = [
      {
        role: "system",
        content: buildSystemPrompt({
          allowTools,
          allowActionProposals: policy.allowActionProposals,
          allowVision,
        }),
      },
      ...historyMessages,
    ];

    let userPromptContent = input.message;
    const contextBlocks: string[] = [];
    if (input.pageContext) {
      contextBlocks.push(
        `[Current page context: ${JSON.stringify(input.pageContext)}]`
      );
    }
    if (attachedMedia.length > 0 && providerConfig.privacy.allowMetadataContext) {
      const contextLines = attachedMedia.map((m) => ({
        id: m.id,
        filename: m.filename,
        takenAt: m.takenAt,
        location: [m.locationCity, m.locationCountry].filter(Boolean).join(", "),
        ...(providerConfig.privacy.allowOcrContext && m.ocrText
          ? { ocrText: m.ocrText.slice(0, 600) }
          : {}),
      }));
      contextBlocks.push(
        `[Attached gallery items context: ${JSON.stringify(contextLines)}]`
      );
    }
    if (contextBlocks.length > 0) {
      userPromptContent = `${input.message}\n\n${contextBlocks.join("\n")}`;
    }

    const visionImages =
      allowVision && attachedMedia.length > 0
        ? await loadVisionAttachments(
            attachedMedia,
            providerConfig.privacy.maxVisionImageSize
          )
        : [];

    llmMessages.push({
      role: "user",
      content: userPromptContent,
      ...(visionImages.length > 0 ? { images: visionImages } : {}),
    });

    const userMsgId = crypto.randomUUID();
    const assistantMsgId = crypto.randomUUID();
    const userCreatedAt = new Date();

    const toolCtx = {
      spaceId,
      spaceRole,
      allowActionProposals: policy.allowActionProposals,
      allowVision,
      remainingVisionBudget: MAX_VISION_IMAGES_PER_TURN,
      privacy: providerConfig.privacy,
    };
    const toolDefs = allowTools
      ? AssistantToolsService.getToolDefinitions(toolCtx)
      : undefined;

    const adapter = getAssistantProviderAdapter(runtimeConfig.protocol);
    const toolInvocations: AssistantToolInvocation[] = [];
    const toolObservations: string[] = [];
    const proposedActions: AssistantProposedAction[] = [];
    const seenActionKeys = new Set<string>();
    let matchedMedia: MediaItemRecord[] = [];
    let matchedQuery: MediaQueryInput | null = null;
    let assistantText = "";
    let completedWithoutTools = false;

    const streamTextOnlyPass = async (req: {
      messages: LlmChatMessage[];
      tools?: typeof toolDefs;
      toolChoice?: "auto" | "none";
    }): Promise<void> => {
      for await (const chunk of adapter.streamChat({
        config: runtimeConfig,
        messages: req.messages,
        tools: req.tools,
        toolChoice: req.toolChoice,
        signal,
      })) {
        if (chunk.type === "text_delta") {
          assistantText += chunk.delta;
          emit({
            event: AssistantStreamEventType.TEXT_DELTA,
            conversationId: conversation.id,
            messageId: assistantMsgId,
            delta: chunk.delta,
          });
        }
      }
    };

    for (let round = 0; round < MAX_TOOL_ITERATIONS; round++) {
      let roundText = "";
      let pendingToolCalls: LlmToolCall[] = [];

      for await (const chunk of adapter.streamChat({
        config: runtimeConfig,
        messages: llmMessages,
        tools: toolDefs,
        signal,
      })) {
        if (chunk.type === "text_delta") {
          roundText += chunk.delta;
          assistantText += chunk.delta;
          emit({
            event: AssistantStreamEventType.TEXT_DELTA,
            conversationId: conversation.id,
            messageId: assistantMsgId,
            delta: chunk.delta,
          });
        } else if (chunk.type === "tool_calls") {
          pendingToolCalls = chunk.calls;
        }
      }

      if (pendingToolCalls.length === 0) {
        completedWithoutTools = true;
        break;
      }

      llmMessages.push({
        role: "assistant",
        content: roundText,
        toolCalls: pendingToolCalls,
      });

      const roundVisionImages: LlmImageAttachment[] = [];
      const roundVisionNotes: string[] = [];

      for (const call of pendingToolCalls) {
        const runningStatus: AssistantToolInvocation = {
          id: call.id,
          toolName: call.name,
          status: AssistantToolCallStatus.RUNNING,
        };
        emit({
          event: AssistantStreamEventType.TOOL_STATUS,
          conversationId: conversation.id,
          messageId: assistantMsgId,
          tool: runningStatus,
        });

        try {
          const outcome = await AssistantToolsService.executeTool(
            call.name,
            call.argumentsJson,
            toolCtx
          );

          const completedStatus: AssistantToolInvocation = {
            id: call.id,
            toolName: call.name,
            status: AssistantToolCallStatus.COMPLETED,
            summary: outcome.summary,
            resultCount: outcome.resultCount ?? null,
          };
          toolInvocations.push(completedStatus);
          toolObservations.push(
            `- ${call.name} (${outcome.summary}): ${outcome.llmResultJson.slice(0, 1200)}`
          );
          emit({
            event: AssistantStreamEventType.TOOL_STATUS,
            conversationId: conversation.id,
            messageId: assistantMsgId,
            tool: completedStatus,
          });

          if (
            outcome.matchedMedia &&
            (outcome.clearMatchedMedia ||
              outcome.matchedMedia.length > 0 ||
              matchedMedia.length === 0)
          ) {
            matchedMedia = outcome.matchedMedia;
            matchedQuery = outcome.matchedQuery ?? null;
            emit({
              event: AssistantStreamEventType.MEDIA_RESULTS,
              conversationId: conversation.id,
              messageId: assistantMsgId,
              items: outcome.matchedMedia,
              query: matchedQuery,
              totalMatched: outcome.resultCount,
            });
          }

          if (outcome.visionImages && outcome.visionImages.length > 0) {
            toolCtx.remainingVisionBudget = Math.max(
              0,
              toolCtx.remainingVisionBudget - outcome.visionImages.length
            );
            roundVisionImages.push(...outcome.visionImages);
            if (outcome.visionPromptNote) {
              roundVisionNotes.push(outcome.visionPromptNote);
            }
          }

          if (outcome.proposedAction) {
            const actionKey = `${outcome.proposedAction.type}:${JSON.stringify(outcome.proposedAction.payload)}`;
            if (!seenActionKeys.has(actionKey)) {
              seenActionKeys.add(actionKey);
              proposedActions.push(outcome.proposedAction);
              emit({
                event: AssistantStreamEventType.PROPOSED_ACTION,
                conversationId: conversation.id,
                messageId: assistantMsgId,
                action: outcome.proposedAction,
              });
            }
          }

          llmMessages.push({
            role: "tool",
            toolCallId: call.id,
            toolName: call.name,
            content: outcome.llmResultJson,
          });
        } catch (toolErr) {
          const errMsg =
            toolErr instanceof Error ? toolErr.message : "Tool execution failed";
          const failedStatus: AssistantToolInvocation = {
            id: call.id,
            toolName: call.name,
            status: AssistantToolCallStatus.FAILED,
            summary: errMsg,
          };
          toolInvocations.push(failedStatus);
          toolObservations.push(`- ${call.name} (failed): ${errMsg}`);
          emit({
            event: AssistantStreamEventType.TOOL_STATUS,
            conversationId: conversation.id,
            messageId: assistantMsgId,
            tool: failedStatus,
          });
          llmMessages.push({
            role: "tool",
            toolCallId: call.id,
            toolName: call.name,
            content: JSON.stringify({ error: errMsg }),
          });
        }
      }

      if (roundVisionImages.length > 0) {
        llmMessages.push({
          role: "user",
          content:
            roundVisionNotes.join("\n") ||
            "[Visual inspection thumbnails attached. Inspect carefully against the user's request.]",
          images: roundVisionImages,
        });
      }
    }

    // Force a final text-only synthesis pass if the max tool iteration budget was exhausted
    if (!completedWithoutTools && toolInvocations.length > 0) {
      log.warn(
        {
          conversationId: conversation.id,
          model: runtimeConfig.model,
          protocol: runtimeConfig.protocol,
          toolCount: toolInvocations.length,
        },
        "Assistant tool loop hit iteration limit; synthesizing final response"
      );

      // Push a standard user turn after tool messages (some proxies drop trailing system turns)
      llmMessages.push({
        role: "user",
        content:
          "[Instruction: Tool step limit reached. Do not call any more tools; provide your final answer to my previous request directly in plain text based on the tool outputs above.]",
      });

      try {
        await streamTextOnlyPass({
          messages: llmMessages,
          tools: toolDefs,
          toolChoice: "none",
        });
      } catch (err) {
        log.warn(
          { conversationId: conversation.id, err },
          "toolChoice='none' synthesis pass failed; falling back to plain-text synthesis"
        );
      }
    }

    // Universal fallback if provider returned no text (e.g., proxy mishandles tool_choice='none')
    if (assistantText.trim().length === 0 && toolObservations.length > 0) {
      log.warn(
        { conversationId: conversation.id, model: runtimeConfig.model },
        "Empty synthesis text after tool runs; retrying without tool definitions"
      );
      const digest = toolObservations.slice(-8).join("\n");
      const fallbackMessages: LlmChatMessage[] = [
        {
          role: "system",
          content: buildSystemPrompt({
            allowTools: false,
            allowActionProposals: false,
            allowVision: false,
          }),
        },
        ...historyMessages,
        {
          role: "user",
          content: `${userPromptContent}\n\n[Observed gallery search and tool results:\n${digest}\n]\n\nAnswer the request above in the user's language based strictly on these observed results.`,
        },
      ];
      try {
        await streamTextOnlyPass({ messages: fallbackMessages });
      } catch (err) {
        log.warn(
          { conversationId: conversation.id, err },
          "Plain-text fallback synthesis failed"
        );
      }
    }

    if (assistantText.trim().length === 0) {
      const fallback = buildEmptyResponseFallback(
        toolInvocations,
        matchedMedia.length
      );
      assistantText = fallback;
      emit({
        event: AssistantStreamEventType.TEXT_DELTA,
        conversationId: conversation.id,
        messageId: assistantMsgId,
        delta: fallback,
      });
    }

    const assistantCreatedAt = new Date();
    const matchedIds = matchedMedia.map((m) => m.id);

    const insertedAssistantRow = db.transaction((tx) => {
      tx.insert(assistantMessages)
        .values({
          id: userMsgId,
          conversationId: conversation.id,
          spaceId,
          role: AssistantMessageRole.USER,
          content: input.message,
          attachedMediaIdsJson:
            attachedIds.length > 0 ? JSON.stringify(attachedIds) : null,
          createdAt: userCreatedAt,
        })
        .run();

      const assistantRow = tx
        .insert(assistantMessages)
        .values({
          id: assistantMsgId,
          conversationId: conversation.id,
          spaceId,
          role: AssistantMessageRole.ASSISTANT,
          content: assistantText.trim(),
          matchedMediaIdsJson:
            matchedIds.length > 0 ? JSON.stringify(matchedIds) : null,
          matchedQueryJson: matchedQuery ? JSON.stringify(matchedQuery) : null,
          toolCallsJson:
            toolInvocations.length > 0 ? JSON.stringify(toolInvocations) : null,
          proposedActionsJson:
            proposedActions.length > 0 ? JSON.stringify(proposedActions) : null,
          providerId: providerConfig.id,
          model: providerConfig.model,
          createdAt: assistantCreatedAt,
        })
        .returning()
        .get();

      tx.update(assistantConversations)
        .set({
          lastMessageAt: assistantCreatedAt,
          updatedAt: assistantCreatedAt,
        })
        .where(eq(assistantConversations.id, conversation.id))
        .run();

      return assistantRow;
    });

    const mediaMap = new Map<string, MediaItemRecord>();
    for (const item of [...attachedMedia, ...matchedMedia]) {
      mediaMap.set(item.id, item);
    }

    emit({
      event: AssistantStreamEventType.DONE,
      conversationId: conversation.id,
      message: AssistantConversationService.formatMessage(
        insertedAssistantRow,
        mediaMap
      ),
    });
  }
}
