import type { SQLWrapper } from "drizzle-orm";
import {
  BulkUpdateMediaInput,
  DateGrouping,
  DeleteMediaResult,
  MapClustersResponse,
  MediaGearFilterOptionsResponse,
  MediaItemRecord,
  MediaLocationFilterOptionsResponse,
  MediaQueryInput,
  MediaTimelineResponse,
  MediaTimelineView,
  SingleUpdateMediaInput,
  SmartAlbumRule,
} from "@repo/contracts";
import {
  formatMediaItem as formatRowToMediaItem,
  MediaItemListRow,
  parseSmartRule as parseSmartAlbumRule,
  PHOTO_LIST_COLUMNS,
} from "../helper/photo-query.helper.js";
import { PhotoFacetsService } from "./photo-facets.service.js";
import { PhotoMutationService } from "./photo-mutation.service.js";
import { PhotoTimelineService } from "./photo-timeline.service.js";

export class PhotoService {
  /**
   * Explicit column projection excluding metadataJson to avoid reading large raw EXIF/probe blobs
   * across timeline, folder browse, and duplicate list queries.
   */
  public static readonly LIST_COLUMNS = PHOTO_LIST_COLUMNS;

  public static formatMediaItem(row: MediaItemListRow): MediaItemRecord {
    return formatRowToMediaItem(row);
  }

  public static getGearFilterOptions(
    spaceId: string,
    query: { view?: MediaTimelineView; favoriteOnly?: boolean } = {}
  ): Promise<MediaGearFilterOptionsResponse> {
    return PhotoFacetsService.getGearFilterOptions(spaceId, query);
  }

  public static getLocationFilterOptions(
    spaceId: string,
    query: { view?: MediaTimelineView; favoriteOnly?: boolean } = {}
  ): Promise<MediaLocationFilterOptionsResponse> {
    return PhotoFacetsService.getLocationFilterOptions(spaceId, query);
  }

  public static getMapClusters(
    spaceId: string,
    query: {
      zoom?: number;
      north?: number;
      south?: number;
      east?: number;
      west?: number;
    } = {}
  ): Promise<MapClustersResponse> {
    return PhotoFacetsService.getMapClusters(spaceId, query);
  }

  public static parseSmartRule(
    rawJson: string | null | undefined
  ): SmartAlbumRule | null {
    return parseSmartAlbumRule(rawJson);
  }

  public static getSmartAlbumStats(
    spaceId: string,
    smartRule: SmartAlbumRule | null
  ): Promise<{ count: number; fallbackCoverId: string | null }> {
    return PhotoTimelineService.getSmartAlbumStats(spaceId, smartRule);
  }

  public static getSmartAlbumDownloadRows(
    spaceId: string,
    smartRule: SmartAlbumRule | null,
    maxRows = 5000
  ): Promise<{ filename: string; absolutePath: string }[]> {
    return PhotoTimelineService.getSmartAlbumDownloadRows(
      spaceId,
      smartRule,
      maxRows
    );
  }

  public static getTimeline(
    spaceId: string,
    query: MediaQueryInput = {}
  ): Promise<MediaTimelineResponse> {
    return PhotoTimelineService.getTimeline(spaceId, query);
  }

  public static queryBySmartRule(
    spaceId: string,
    smartRule: SmartAlbumRule,
    options: { limit?: number; view?: MediaTimelineView } = {}
  ): Promise<MediaTimelineResponse> {
    return PhotoTimelineService.queryBySmartRule(spaceId, smartRule, options);
  }

  public static getRankedMatchesTimeline(
    spaceId: string,
    matches: { mediaId: string; score: number }[],
    limit = 160,
    view: MediaTimelineView = MediaTimelineView.LIBRARY,
    dateLabel = "Visually Similar Region"
  ): MediaTimelineResponse {
    return PhotoTimelineService.getRankedMatchesTimeline(
      spaceId,
      matches,
      limit,
      view,
      dateLabel
    );
  }

  /**
   * Executes a cursor-paginated timeline query and groups rows by day, month, or year.
   * Shared by PhotoService.getTimeline and MomentService.getDetail.
   */
  public static executeTimelineQuery(
    baseConditions: (SQLWrapper | undefined)[],
    options: {
      limit?: number;
      view?: MediaTimelineView;
      cursor?: string;
      dateGrouping?: DateGrouping;
    } = {}
  ): Promise<MediaTimelineResponse> {
    return PhotoTimelineService.executeTimelineQuery(baseConditions, options);
  }

  public static getById(id: string, spaceId?: string): Promise<MediaItemRecord> {
    return PhotoMutationService.getById(id, spaceId);
  }

  public static update(
    id: string,
    spaceId: string,
    input: SingleUpdateMediaInput
  ): Promise<MediaItemRecord> {
    return PhotoMutationService.update(id, spaceId, input);
  }

  public static bulkUpdate(
    spaceId: string,
    input: BulkUpdateMediaInput
  ): Promise<{ updatedCount: number }> {
    return PhotoMutationService.bulkUpdate(spaceId, input);
  }

  public static permanentlyDelete(
    ids: string[],
    spaceId?: string
  ): Promise<DeleteMediaResult> {
    return PhotoMutationService.permanentlyDelete(ids, spaceId);
  }

  public static emptyTrash(spaceId: string): Promise<DeleteMediaResult> {
    return PhotoMutationService.emptyTrash(spaceId);
  }

  public static purgeExpiredTrash(
    retentionDays: number
  ): Promise<DeleteMediaResult> {
    return PhotoMutationService.purgeExpiredTrash(retentionDays);
  }
}
