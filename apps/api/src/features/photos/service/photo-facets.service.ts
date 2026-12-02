import { and, desc, eq, gte, isNotNull, lte, or, sql } from "drizzle-orm";
import {
  MapBounds,
  MapClusterItem,
  MapClustersResponse,
  MediaGearFilterOptionsResponse,
  MediaLocationFilterOptionsResponse,
  MediaTimelineView,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { buildViewConditions } from "../helper/photo-query.helper.js";
import { activeMediaCondition, mediaItems } from "../schema/photo.schema.js";

export class PhotoFacetsService {
  public static async getGearFilterOptions(
    spaceId: string,
    query: { view?: MediaTimelineView; favoriteOnly?: boolean } = {}
  ): Promise<MediaGearFilterOptionsResponse> {
    const view = query.view || MediaTimelineView.LIBRARY;
    const conditions = buildViewConditions(spaceId, view);

    if (query.favoriteOnly) {
      conditions.push(eq(mediaItems.isFavorite, true));
    }

    conditions.push(
      sql`((${mediaItems.cameraMake} IS NOT NULL AND ${mediaItems.cameraMake} != '') OR (${mediaItems.cameraModel} IS NOT NULL AND ${mediaItems.cameraModel} != '') OR (${mediaItems.lensModel} IS NOT NULL AND ${mediaItems.lensModel} != ''))`
    );

    const rows = db
      .select({
        make: mediaItems.cameraMake,
        model: mediaItems.cameraModel,
        lens: mediaItems.lensModel,
        count: sql<number>`count(*)`,
      })
      .from(mediaItems)
      .where(and(...conditions))
      .groupBy(mediaItems.cameraMake, mediaItems.cameraModel, mediaItems.lensModel)
      .orderBy(desc(sql`count(*)`))
      .all();

    const makeSet = new Set<string>();
    const modelSet = new Set<string>();
    const lensSet = new Set<string>();

    const combinations = rows.map((row) => {
      const make = row.make?.trim() || null;
      const model = row.model?.trim() || null;
      const lens = row.lens?.trim() || null;
      if (make) makeSet.add(make);
      if (model) modelSet.add(model);
      if (lens) lensSet.add(lens);
      return { make, model, lens, count: row.count };
    });

    return {
      makes: Array.from(makeSet).sort((a, b) => a.localeCompare(b)),
      models: Array.from(modelSet).sort((a, b) => a.localeCompare(b)),
      lenses: Array.from(lensSet).sort((a, b) => a.localeCompare(b)),
      combinations,
    };
  }

  public static async getLocationFilterOptions(
    spaceId: string,
    query: { view?: MediaTimelineView; favoriteOnly?: boolean } = {}
  ): Promise<MediaLocationFilterOptionsResponse> {
    const view = query.view || MediaTimelineView.LIBRARY;
    const conditions = buildViewConditions(spaceId, view);

    if (query.favoriteOnly) {
      conditions.push(eq(mediaItems.isFavorite, true));
    }

    conditions.push(
      sql`((${mediaItems.locationCountry} IS NOT NULL AND ${mediaItems.locationCountry} != '') OR (${mediaItems.locationState} IS NOT NULL AND ${mediaItems.locationState} != '') OR (${mediaItems.locationCity} IS NOT NULL AND ${mediaItems.locationCity} != ''))`
    );

    const rows = db
      .select({
        country: mediaItems.locationCountry,
        state: mediaItems.locationState,
        city: mediaItems.locationCity,
        count: sql<number>`count(*)`,
      })
      .from(mediaItems)
      .where(and(...conditions))
      .groupBy(mediaItems.locationCountry, mediaItems.locationState, mediaItems.locationCity)
      .orderBy(desc(sql`count(*)`))
      .all();

    const countrySet = new Set<string>();
    const stateSet = new Set<string>();
    const citySet = new Set<string>();

    const combinations = rows.map((row) => {
      const country = row.country?.trim() || null;
      const state = row.state?.trim() || null;
      const city = row.city?.trim() || null;
      if (country) countrySet.add(country);
      if (state) stateSet.add(state);
      if (city) citySet.add(city);
      return { country, state, city, count: row.count };
    });

    return {
      countries: Array.from(countrySet).sort((a, b) => a.localeCompare(b)),
      states: Array.from(stateSet).sort((a, b) => a.localeCompare(b)),
      cities: Array.from(citySet).sort((a, b) => a.localeCompare(b)),
      combinations,
    };
  }

  public static async getMapClusters(
    spaceId: string,
    query: {
      zoom?: number;
      north?: number;
      south?: number;
      east?: number;
      west?: number;
    } = {}
  ): Promise<MapClustersResponse> {
    const zoom = Math.max(1, Math.min(18, Math.round(query.zoom ?? 3)));
    const baseConditions = [
      eq(mediaItems.spaceId, spaceId),
      activeMediaCondition(),
      isNotNull(mediaItems.latitude),
      isNotNull(mediaItems.longitude),
    ];

    const hasViewport =
      typeof query.north === "number" &&
      typeof query.south === "number" &&
      typeof query.east === "number" &&
      typeof query.west === "number";

    let totalGeotagged = 0;
    let overallBounds: MapBounds | null = null;

    if (!hasViewport) {
      // Overall geo summary & bounds for active Space (skipped when viewport bounds are supplied)
      const geoSummary = db
        .select({
          totalGeotagged: sql<number>`count(*)`,
          north: sql<number>`max(${mediaItems.latitude})`,
          south: sql<number>`min(${mediaItems.latitude})`,
          east: sql<number>`max(${mediaItems.longitude})`,
          west: sql<number>`min(${mediaItems.longitude})`,
        })
        .from(mediaItems)
        .where(and(...baseConditions))
        .get();

      totalGeotagged = geoSummary?.totalGeotagged ?? 0;
      if (
        totalGeotagged === 0 ||
        geoSummary?.north == null ||
        geoSummary?.south == null ||
        geoSummary?.east == null ||
        geoSummary?.west == null
      ) {
        return { clusters: [], totalGeotagged: 0, bounds: null };
      }

      overallBounds = {
        north: geoSummary.north,
        south: geoSummary.south,
        east: geoSummary.east,
        west: geoSummary.west,
      };
    }

    const viewportConditions = [...baseConditions];
    if (hasViewport) {
      viewportConditions.push(
        gte(mediaItems.latitude, query.south!),
        lte(mediaItems.latitude, query.north!)
      );
      if (query.west! <= query.east!) {
        viewportConditions.push(
          gte(mediaItems.longitude, query.west!),
          lte(mediaItems.longitude, query.east!)
        );
      } else {
        viewportConditions.push(
          or(gte(mediaItems.longitude, query.west!), lte(mediaItems.longitude, query.east!))
        );
      }
    }

    const rows = db
      .select({
        id: mediaItems.id,
        latitude: mediaItems.latitude,
        longitude: mediaItems.longitude,
        ts: sql<number>`COALESCE(${mediaItems.takenAt}, ${mediaItems.createdAt})`.as("ts"),
      })
      .from(mediaItems)
      .where(and(...viewportConditions))
      .all();

    if (hasViewport) {
      totalGeotagged = rows.length;
    }

    // Cluster points using Web Mercator pixel grid cells (64px cell size per zoom level)
    const TILE_SIZE = 256;
    const CELL_PX = 64;
    const worldPxSize = TILE_SIZE * Math.pow(2, zoom);

    interface Bucket {
      clusterId: string;
      sumLat: number;
      sumLng: number;
      count: number;
      coverMediaId: string;
      latestTs: number;
      minLat: number;
      maxLat: number;
      minLng: number;
      maxLng: number;
    }

    const buckets = new Map<string, Bucket>();

    for (const row of rows) {
      if (typeof row.latitude !== "number" || typeof row.longitude !== "number") continue;
      const lat = row.latitude;
      const lng = row.longitude;
      const rowTs = typeof row.ts === "number" ? row.ts : 0;
      const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
      const latRad = (clampedLat * Math.PI) / 180;
      const worldX = ((lng + 180) / 360) * worldPxSize;
      const worldY =
        ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
        worldPxSize;

      const cellX = Math.floor(worldX / CELL_PX);
      const cellY = Math.floor(worldY / CELL_PX);
      const key = `${zoom}:${cellX}:${cellY}`;

      const existing = buckets.get(key);
      if (!existing) {
        buckets.set(key, {
          clusterId: key,
          sumLat: lat,
          sumLng: lng,
          count: 1,
          coverMediaId: row.id,
          latestTs: rowTs,
          minLat: lat,
          maxLat: lat,
          minLng: lng,
          maxLng: lng,
        });
      } else {
        existing.sumLat += lat;
        existing.sumLng += lng;
        existing.count += 1;
        if (rowTs > existing.latestTs) {
          existing.latestTs = rowTs;
          existing.coverMediaId = row.id;
        }
        if (lat < existing.minLat) existing.minLat = lat;
        if (lat > existing.maxLat) existing.maxLat = lat;
        if (lng < existing.minLng) existing.minLng = lng;
        if (lng > existing.maxLng) existing.maxLng = lng;
      }
    }

    const BOUND_EPSILON = 0.00001;
    const clusters: MapClusterItem[] = Array.from(buckets.values()).map((b) => ({
      clusterId: b.clusterId,
      latitude: b.sumLat / b.count,
      longitude: b.sumLng / b.count,
      count: b.count,
      coverMediaId: b.coverMediaId,
      mediaId: b.count === 1 ? b.coverMediaId : null,
      bounds: {
        north: Math.min(90, b.maxLat + BOUND_EPSILON),
        south: Math.max(-90, b.minLat - BOUND_EPSILON),
        east: Math.min(180, b.maxLng + BOUND_EPSILON),
        west: Math.max(-180, b.minLng - BOUND_EPSILON),
      },
    }));

    return {
      clusters,
      totalGeotagged,
      bounds: overallBounds,
    };
  }
}
