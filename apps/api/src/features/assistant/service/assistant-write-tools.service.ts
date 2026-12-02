import crypto from "node:crypto";
import {
  AlbumType,
  AssistantActionStatus,
  AssistantActionType,
  AssistantProposedAction,
} from "@repo/contracts";
import { AlbumService } from "../../albums/service/album.service.js";
import {
  AssistantToolExecutionContext,
  AssistantToolExecutionOutcome,
  asOptionalBoolean,
  asOptionalNumber,
  asOptionalString,
  asStringArray,
  canProposeWriteActions,
  parseSmartQuery,
} from "../helper/assistant-tool-args.helper.js";

function deniedOutcome(): AssistantToolExecutionOutcome {
  return {
    llmResultJson: JSON.stringify({
      error: "Action proposals are disabled or require Editor role",
    }),
    summary: "Action proposal denied",
  };
}

function errorOutcome(error: string, summary: string): AssistantToolExecutionOutcome {
  return {
    llmResultJson: JSON.stringify({ error }),
    summary,
  };
}

function buildProposedOutcome(
  type: AssistantActionType,
  summary: string,
  payload: AssistantProposedAction["payload"]
): AssistantToolExecutionOutcome {
  const action: AssistantProposedAction = {
    id: crypto.randomUUID(),
    type,
    summary,
    status: AssistantActionStatus.PENDING,
    payload,
  };
  return {
    llmResultJson: JSON.stringify({
      proposed: true,
      actionId: action.id,
      summary: action.summary,
    }),
    summary: action.summary,
    proposedAction: action,
  };
}

const PROPOSAL_TOOL_NAMES = new Set([
  "propose_create_virtual_album",
  "propose_create_smart_album",
  "propose_update_album",
  "propose_delete_album",
  "propose_add_tags",
  "propose_remove_tags",
  "propose_update_media_metadata",
  "propose_tag_people",
  "propose_set_favorite",
  "propose_set_rating",
  "propose_archive_media",
  "propose_trash_media",
]);

export async function executeWriteProposalTool(
  name: string,
  args: Record<string, unknown>,
  ctx: AssistantToolExecutionContext
): Promise<AssistantToolExecutionOutcome | null> {
  if (!PROPOSAL_TOOL_NAMES.has(name)) {
    return null;
  }

  if (!canProposeWriteActions(ctx)) {
    return deniedOutcome();
  }

  switch (name) {
    case "propose_create_virtual_album": {
      const albumName = asOptionalString(args.name);
      const mediaIds = asStringArray(args.mediaIds);
      if (!albumName || mediaIds.length === 0) {
        return errorOutcome(
          "name and non-empty mediaIds are required",
          "Invalid album proposal"
        );
      }
      return buildProposedOutcome(
        AssistantActionType.CREATE_VIRTUAL_ALBUM,
        `Create album "${albumName}" with ${mediaIds.length} item(s)`,
        {
          type: AssistantActionType.CREATE_VIRTUAL_ALBUM,
          name: albumName,
          description: asOptionalString(args.description),
          mediaIds,
        }
      );
    }

    case "propose_create_smart_album": {
      const albumName = asOptionalString(args.name);
      const smartQuery = parseSmartQuery(args.smartQuery);
      if (!albumName || !smartQuery) {
        return errorOutcome(
          "name and non-empty smartQuery are required",
          "Invalid smart album proposal"
        );
      }
      return buildProposedOutcome(
        AssistantActionType.CREATE_SMART_ALBUM,
        `Create Smart Album "${albumName}"`,
        {
          type: AssistantActionType.CREATE_SMART_ALBUM,
          name: albumName,
          description: asOptionalString(args.description),
          smartQuery,
        }
      );
    }

    case "propose_update_album": {
      const albumId = asOptionalString(args.albumId);
      if (!albumId) {
        return errorOutcome("albumId is required", "Album not specified");
      }
      const existing = await AlbumService.getById(albumId, ctx.spaceId);
      if (
        existing.albumType !== AlbumType.VIRTUAL &&
        existing.albumType !== AlbumType.SMART
      ) {
        return errorOutcome(
          "Directory albums cannot be modified directly because they mirror folders on disk.",
          "Directory album cannot be modified"
        );
      }

      const nextName = asOptionalString(args.name);
      const nextDescription =
        args.description === null
          ? null
          : typeof args.description === "string"
            ? args.description.trim()
            : undefined;
      const nextCoverId =
        args.coverMediaId === null
          ? null
          : asOptionalString(args.coverMediaId);
      const addMediaIds = asStringArray(args.addMediaIds);
      const removeMediaIds = asStringArray(args.removeMediaIds);
      const smartQuery = parseSmartQuery(args.smartQuery);

      if (
        existing.albumType === AlbumType.SMART &&
        (addMediaIds.length > 0 || removeMediaIds.length > 0)
      ) {
        return errorOutcome(
          "Cannot manually add or remove items in a Smart Album; update its smartQuery instead.",
          "Smart album items cannot be edited manually"
        );
      }

      const changes: string[] = [];
      if (nextName && nextName !== existing.name) {
        changes.push(`rename to "${nextName}"`);
      }
      if (nextDescription !== undefined) {
        changes.push(
          nextDescription ? "update description" : "clear description"
        );
      }
      if (nextCoverId !== undefined) {
        changes.push(nextCoverId ? "update cover" : "clear cover");
      }
      if (addMediaIds.length > 0) {
        changes.push(`add ${addMediaIds.length} item(s)`);
      }
      if (removeMediaIds.length > 0) {
        changes.push(`remove ${removeMediaIds.length} item(s)`);
      }
      if (smartQuery && existing.albumType === AlbumType.SMART) {
        changes.push("update smart filter rule");
      }

      if (changes.length === 0) {
        return errorOutcome(
          "No album changes specified",
          "No album changes specified"
        );
      }

      return buildProposedOutcome(
        AssistantActionType.UPDATE_ALBUM,
        `Update album "${existing.name}": ${changes.join(", ")}`,
        {
          type: AssistantActionType.UPDATE_ALBUM,
          albumId,
          ...(nextName ? { name: nextName } : {}),
          ...(nextDescription !== undefined
            ? { description: nextDescription }
            : {}),
          ...(nextCoverId !== undefined ? { coverMediaId: nextCoverId } : {}),
          ...(addMediaIds.length > 0 ? { addMediaIds } : {}),
          ...(removeMediaIds.length > 0 ? { removeMediaIds } : {}),
          ...(smartQuery && existing.albumType === AlbumType.SMART
            ? { smartQuery }
            : {}),
        }
      );
    }

    case "propose_delete_album": {
      const albumId = asOptionalString(args.albumId);
      if (!albumId) {
        return errorOutcome("albumId is required", "Album not specified");
      }
      const existing = await AlbumService.getById(albumId, ctx.spaceId);
      if (
        existing.albumType !== AlbumType.VIRTUAL &&
        existing.albumType !== AlbumType.SMART
      ) {
        return errorOutcome(
          "Directory albums cannot be deleted directly; manage folders on disk instead.",
          "Directory album cannot be deleted"
        );
      }

      return buildProposedOutcome(
        AssistantActionType.DELETE_ALBUM,
        `Delete ${existing.albumType} album "${existing.name}" (${existing.itemCount} item(s) remain in library)`,
        {
          type: AssistantActionType.DELETE_ALBUM,
          albumId,
        }
      );
    }

    case "propose_add_tags": {
      const mediaIds = asStringArray(args.mediaIds);
      const tagNames = asStringArray(args.tagNames);
      if (mediaIds.length === 0 || tagNames.length === 0) {
        return errorOutcome(
          "mediaIds and tagNames are required",
          "Invalid tag proposal"
        );
      }
      return buildProposedOutcome(
        AssistantActionType.ADD_TAGS,
        `Add tag(s) [${tagNames.join(", ")}] to ${mediaIds.length} item(s)`,
        {
          type: AssistantActionType.ADD_TAGS,
          mediaIds,
          tagNames,
        }
      );
    }

    case "propose_remove_tags": {
      const mediaIds = asStringArray(args.mediaIds);
      const tagIds = asStringArray(args.tagIds);
      if (mediaIds.length === 0 || tagIds.length === 0) {
        return errorOutcome(
          "mediaIds and tagIds are required",
          "Invalid remove-tags proposal"
        );
      }
      return buildProposedOutcome(
        AssistantActionType.REMOVE_TAGS,
        `Remove ${tagIds.length} tag(s) from ${mediaIds.length} item(s)`,
        {
          type: AssistantActionType.REMOVE_TAGS,
          mediaIds,
          tagIds,
        }
      );
    }

    case "propose_update_media_metadata": {
      const mediaIds = asStringArray(args.mediaIds);
      const title =
        typeof args.title === "string" ? args.title.trim() : undefined;
      const description =
        typeof args.description === "string"
          ? args.description.trim()
          : undefined;
      const rawTakenAt = asOptionalString(args.takenAt);
      let takenAt: string | undefined;
      if (rawTakenAt) {
        const parsed = new Date(rawTakenAt);
        if (Number.isNaN(parsed.getTime())) {
          return errorOutcome(
            "takenAt must be a valid ISO 8601 date-time string",
            "Invalid capture date"
          );
        }
        takenAt = parsed.toISOString();
      }
      if (
        mediaIds.length === 0 ||
        (title === undefined &&
          description === undefined &&
          takenAt === undefined)
      ) {
        return errorOutcome(
          "mediaIds and at least one of title, description, or takenAt are required",
          "Invalid metadata proposal"
        );
      }
      const parts: string[] = [];
      if (title !== undefined) parts.push(`title "${title}"`);
      if (description !== undefined) parts.push("description");
      if (takenAt !== undefined) parts.push(`capture date (${takenAt.slice(0, 10)})`);
      return buildProposedOutcome(
        AssistantActionType.UPDATE_MEDIA_METADATA,
        `Update ${parts.join(", ")} on ${mediaIds.length} item(s)`,
        {
          type: AssistantActionType.UPDATE_MEDIA_METADATA,
          mediaIds,
          ...(title !== undefined ? { title } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(takenAt !== undefined ? { takenAt } : {}),
        }
      );
    }

    case "propose_tag_people": {
      const mediaIds = asStringArray(args.mediaIds);
      const addPersonNames = asStringArray(args.addPersonNames);
      const removePersonIds = asStringArray(args.removePersonIds);
      if (
        mediaIds.length === 0 ||
        (addPersonNames.length === 0 && removePersonIds.length === 0)
      ) {
        return errorOutcome(
          "mediaIds and at least one of addPersonNames or removePersonIds are required",
          "Invalid people tag proposal"
        );
      }
      const parts: string[] = [];
      if (addPersonNames.length > 0) {
        parts.push(`tag ${addPersonNames.join(", ")}`);
      }
      if (removePersonIds.length > 0) {
        parts.push(`untag ${removePersonIds.length} person(s)`);
      }
      return buildProposedOutcome(
        AssistantActionType.TAG_PEOPLE,
        `${parts.join(" & ")} on ${mediaIds.length} item(s)`,
        {
          type: AssistantActionType.TAG_PEOPLE,
          mediaIds,
          ...(addPersonNames.length > 0 ? { addPersonNames } : {}),
          ...(removePersonIds.length > 0 ? { removePersonIds } : {}),
        }
      );
    }

    case "propose_set_favorite": {
      const mediaIds = asStringArray(args.mediaIds);
      const isFavorite = asOptionalBoolean(args.isFavorite);
      if (mediaIds.length === 0 || isFavorite === undefined) {
        return errorOutcome(
          "mediaIds and isFavorite are required",
          "Invalid favorite proposal"
        );
      }
      return buildProposedOutcome(
        AssistantActionType.SET_FAVORITE,
        `${isFavorite ? "Favorite" : "Unfavorite"} ${mediaIds.length} item(s)`,
        {
          type: AssistantActionType.SET_FAVORITE,
          mediaIds,
          isFavorite,
        }
      );
    }

    case "propose_set_rating": {
      const mediaIds = asStringArray(args.mediaIds);
      const rawRating = asOptionalNumber(args.rating);
      if (
        mediaIds.length === 0 ||
        rawRating === undefined ||
        rawRating < 0 ||
        rawRating > 5
      ) {
        return errorOutcome(
          "mediaIds and rating (0..5) are required",
          "Invalid rating proposal"
        );
      }
      const rating = Math.round(rawRating);
      return buildProposedOutcome(
        AssistantActionType.SET_RATING,
        rating === 0
          ? `Clear rating on ${mediaIds.length} item(s)`
          : `Rate ${mediaIds.length} item(s) ${rating} star(s)`,
        {
          type: AssistantActionType.SET_RATING,
          mediaIds,
          rating,
        }
      );
    }

    case "propose_archive_media": {
      const mediaIds = asStringArray(args.mediaIds);
      const isArchived = asOptionalBoolean(args.isArchived);
      if (mediaIds.length === 0 || isArchived === undefined) {
        return errorOutcome(
          "mediaIds and isArchived are required",
          "Invalid archive proposal"
        );
      }
      return buildProposedOutcome(
        AssistantActionType.ARCHIVE_MEDIA,
        `${isArchived ? "Archive" : "Unarchive"} ${mediaIds.length} item(s)`,
        {
          type: AssistantActionType.ARCHIVE_MEDIA,
          mediaIds,
          isArchived,
        }
      );
    }

    case "propose_trash_media": {
      const mediaIds = asStringArray(args.mediaIds);
      const isTrashed = asOptionalBoolean(args.isTrashed);
      if (mediaIds.length === 0 || isTrashed === undefined) {
        return errorOutcome(
          "mediaIds and isTrashed are required",
          "Invalid trash proposal"
        );
      }
      return buildProposedOutcome(
        AssistantActionType.TRASH_MEDIA,
        isTrashed
          ? `Move ${mediaIds.length} item(s) to Trash`
          : `Restore ${mediaIds.length} item(s) from Trash`,
        {
          type: AssistantActionType.TRASH_MEDIA,
          mediaIds,
          isTrashed,
        }
      );
    }

    default:
      return null;
  }
}
