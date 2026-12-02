import { and, eq } from "drizzle-orm";
import {
  AssistantActionDecision,
  AssistantActionStatus,
  AssistantActionType,
  AssistantConfirmActionInput,
  AssistantConfirmActionResult,
  AssistantProposedAction,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { BadRequestError, NotFoundError } from "../../../common/errors/index.js";
import { AlbumService } from "../../albums/service/album.service.js";
import { PeopleService } from "../../people/service/people.service.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { TagService } from "../../tags/service/tag.service.js";
import { safeJsonParse } from "../helper/assistant-prompt.helper.js";
import {
  assistantConversations,
  assistantMessages,
} from "../schema/assistant.schema.js";

export class AssistantActionService {
  public static async confirmAction(params: {
    spaceId: string;
    userId: string;
    input: AssistantConfirmActionInput;
  }): Promise<AssistantConfirmActionResult> {
    const { spaceId, userId, input } = params;

    const conv = db
      .select({ id: assistantConversations.id })
      .from(assistantConversations)
      .where(
        and(
          eq(assistantConversations.id, input.conversationId),
          eq(assistantConversations.spaceId, spaceId),
          eq(assistantConversations.userId, userId)
        )
      )
      .get();

    if (!conv) {
      throw new NotFoundError("Assistant conversation not found");
    }

    const msg = db
      .select()
      .from(assistantMessages)
      .where(
        and(
          eq(assistantMessages.id, input.messageId),
          eq(assistantMessages.conversationId, input.conversationId),
          eq(assistantMessages.spaceId, spaceId)
        )
      )
      .get();

    if (!msg) {
      throw new NotFoundError("Assistant message not found");
    }

    const actions = safeJsonParse<AssistantProposedAction[]>(
      msg.proposedActionsJson,
      []
    );

    const idx = actions.findIndex((a) => a.id === input.actionId);
    if (idx < 0) {
      throw new NotFoundError("Proposed action not found");
    }

    const target = actions[idx];
    if (target.status !== AssistantActionStatus.PENDING) {
      throw new BadRequestError(`Action is already ${target.status}`);
    }

    if (input.decision === AssistantActionDecision.REJECT) {
      target.status = AssistantActionStatus.REJECTED;
      db.update(assistantMessages)
        .set({ proposedActionsJson: JSON.stringify(actions) })
        .where(eq(assistantMessages.id, msg.id))
        .run();
      return { action: target };
    }

    let createdAlbumId: string | null = null;
    let affectedCount = 0;

    try {
      switch (target.payload.type) {
        case AssistantActionType.CREATE_VIRTUAL_ALBUM: {
          const album = await AlbumService.create(spaceId, {
            name: target.payload.name,
            description: target.payload.description,
            mediaIds: target.payload.mediaIds,
          });
          createdAlbumId = album.id;
          affectedCount = album.itemCount;
          break;
        }
        case AssistantActionType.CREATE_SMART_ALBUM: {
          const album = await AlbumService.create(spaceId, {
            name: target.payload.name,
            description: target.payload.description,
            smartQuery: target.payload.smartQuery,
          });
          createdAlbumId = album.id;
          affectedCount = album.itemCount;
          break;
        }
        case AssistantActionType.UPDATE_ALBUM: {
          const album = await AlbumService.update(
            target.payload.albumId,
            spaceId,
            {
              ...(target.payload.name !== undefined
                ? { name: target.payload.name }
                : {}),
              ...(target.payload.description !== undefined
                ? { description: target.payload.description }
                : {}),
              ...(target.payload.coverMediaId !== undefined
                ? { coverMediaId: target.payload.coverMediaId }
                : {}),
              ...(target.payload.addMediaIds
                ? { addMediaIds: target.payload.addMediaIds }
                : {}),
              ...(target.payload.removeMediaIds
                ? { removeMediaIds: target.payload.removeMediaIds }
                : {}),
              ...(target.payload.smartQuery
                ? { smartQuery: target.payload.smartQuery }
                : {}),
            }
          );
          affectedCount = album.itemCount;
          break;
        }
        case AssistantActionType.DELETE_ALBUM: {
          await AlbumService.delete(target.payload.albumId, spaceId);
          affectedCount = 1;
          break;
        }
        case AssistantActionType.ADD_TAGS: {
          const existingTags = await TagService.list(spaceId, { limit: 500 });
          const byName = new Map(
            existingTags.items.map((t) => [t.name.toLowerCase(), t.id])
          );
          const tagIds: string[] = [];
          for (const rawName of target.payload.tagNames) {
            const clean = rawName.trim();
            if (!clean) continue;
            const existingId = byName.get(clean.toLowerCase());
            if (existingId) {
              tagIds.push(existingId);
            } else {
              const created = await TagService.create(spaceId, { name: clean });
              byName.set(created.name.toLowerCase(), created.id);
              tagIds.push(created.id);
            }
          }
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            tagsToAdd: tagIds,
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.REMOVE_TAGS: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            tagsToRemove: target.payload.tagIds,
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.TAG_PEOPLE: {
          const peopleToAdd: string[] = [];
          if (
            target.payload.addPersonNames &&
            target.payload.addPersonNames.length > 0
          ) {
            const existingPeople = await PeopleService.list(spaceId, {
              includeHidden: true,
              limit: 500,
            });
            const byName = new Map<string, string>();
            for (const p of existingPeople.items) {
              if (p.name) {
                byName.set(p.name.toLowerCase(), p.id);
              }
            }
            for (const rawName of target.payload.addPersonNames) {
              const clean = rawName.trim();
              if (!clean) continue;
              const existingId = byName.get(clean.toLowerCase());
              if (existingId) {
                peopleToAdd.push(existingId);
              } else {
                const created = await PeopleService.create(spaceId, {
                  name: clean,
                });
                byName.set((created.name ?? clean).toLowerCase(), created.id);
                peopleToAdd.push(created.id);
              }
            }
          }
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            ...(peopleToAdd.length > 0 ? { peopleToAdd } : {}),
            ...(target.payload.removePersonIds &&
            target.payload.removePersonIds.length > 0
              ? { peopleToRemove: target.payload.removePersonIds }
              : {}),
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.UPDATE_MEDIA_METADATA: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            title: target.payload.title,
            description: target.payload.description,
            ...(target.payload.takenAt
              ? { takenAt: target.payload.takenAt }
              : {}),
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.SET_FAVORITE: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            isFavorite: target.payload.isFavorite,
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.SET_RATING: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            rating: target.payload.rating,
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.ARCHIVE_MEDIA: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            isArchived: target.payload.isArchived,
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.TRASH_MEDIA: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            isTrashed: target.payload.isTrashed,
          });
          affectedCount = res.updatedCount;
          break;
        }
      }

      target.status = AssistantActionStatus.CONFIRMED;
      target.executedAt = new Date().toISOString();
      target.errorMessage = null;
    } catch (err) {
      target.status = AssistantActionStatus.FAILED;
      target.errorMessage =
        err instanceof Error ? err.message : "Failed to execute action";
      db.update(assistantMessages)
        .set({ proposedActionsJson: JSON.stringify(actions) })
        .where(eq(assistantMessages.id, msg.id))
        .run();
      throw err;
    }

    db.update(assistantMessages)
      .set({ proposedActionsJson: JSON.stringify(actions) })
      .where(eq(assistantMessages.id, msg.id))
      .run();

    return {
      action: target,
      ...(createdAlbumId ? { createdAlbumId } : {}),
      affectedCount,
    };
  }
}
