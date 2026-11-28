import localGeo from "local-geolookup";
import { and, asc, eq, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { BackfillPlacesResult } from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { mediaItems } from "../schema/photo.schema.js";

const log = createScopedLogger("GeocodingService");

const MAX_DISTANCE_KM = 120;
const COORD_CACHE_MAX_ENTRIES = 25_000;
const BACKFILL_BATCH_SIZE = 500;

export interface ResolvedLocation {
  city: string;
  state: string | null;
  countryCode: string | null;
  country: string;
  locationName: string;
}

import {
  formatCountryName,
  normalizeCoordinateKey,
  isValidGpsCoordinate,
  extractAdminName,
  formatLocationDisplay,
} from "../helper/geocoding.helper.js";

export class GeocodingService {
  private static coordCache = new Map<string, ResolvedLocation | null>();
  private static backfillRunning = false;

  /**
   * Resolves GPS coordinates offline via bundled SQLite R*Tree GeoNames dataset
   * up to City/Kabupaten + State/Province + Country without network requests.
   */
  public static async reverseGeocode(
    latitude: number | null | undefined,
    longitude: number | null | undefined
  ): Promise<ResolvedLocation | null> {
    if (!isValidGpsCoordinate(latitude ?? null, longitude ?? null)) {
      return null;
    }

    const lat = latitude as number;
    const lng = longitude as number;
    const cacheKey = normalizeCoordinateKey(lat, lng);

    if (this.coordCache.has(cacheKey)) {
      return this.coordCache.get(cacheKey) ?? null;
    }

    try {
      const result = localGeo.lookUpOne({ latitude: lat, longitude: lng });

      let resolved: ResolvedLocation | null = null;
      if (result && result.name && (result.distance ?? 0) <= MAX_DISTANCE_KM) {
        const city = extractAdminName(result.admin2Code) || result.name.trim();
        const state = extractAdminName(result.admin1Code);
        const countryCode = result.countryCode?.trim().toUpperCase() || null;
        const country = countryCode ? formatCountryName(countryCode) : "Unknown";
        const locationName = formatLocationDisplay(city, state, country);

        resolved = {
          city,
          state,
          countryCode,
          country,
          locationName,
        };
      }

      if (this.coordCache.size >= COORD_CACHE_MAX_ENTRIES) {
        this.coordCache.clear();
      }
      this.coordCache.set(cacheKey, resolved);
      return resolved;
    } catch (err) {
      log.warn({ err, latitude: lat, longitude: lng }, "Offline reverse geocoding lookup failed");
      return null;
    }
  }

  /**
   * Populates missing reverse-geocoded City/State/Country labels on existing
   * geotagged rows in bounded SQLite transactions using keyset pagination.
   */
  public static async backfillMissingPlaces(spaceId?: string): Promise<BackfillPlacesResult> {
    if (this.backfillRunning && !spaceId) {
      return { scannedCount: 0, updatedCount: 0, skippedCount: 0 };
    }

    if (!spaceId) this.backfillRunning = true;

    let scannedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let lastId = "";

    try {
      while (true) {
        const conditions = [
          isNotNull(mediaItems.latitude),
          isNotNull(mediaItems.longitude),
          or(isNull(mediaItems.locationName), isNull(mediaItems.locationState))!,
        ];
        if (spaceId) {
          conditions.push(eq(mediaItems.spaceId, spaceId));
        }
        if (lastId) {
          conditions.push(gt(mediaItems.id, lastId));
        }

        const batch = db
          .select({
            id: mediaItems.id,
            latitude: mediaItems.latitude,
            longitude: mediaItems.longitude,
          })
          .from(mediaItems)
          .where(and(...conditions))
          .orderBy(asc(mediaItems.id))
          .limit(BACKFILL_BATCH_SIZE)
          .all();

        if (batch.length === 0) {
          break;
        }

        lastId = batch[batch.length - 1].id;
        scannedCount += batch.length;

        const updates: { id: string; location: ResolvedLocation }[] = [];
        for (const row of batch) {
          const location = await this.reverseGeocode(row.latitude, row.longitude);
          if (location) {
            updates.push({ id: row.id, location });
          } else {
            skippedCount++;
          }
        }

        if (updates.length > 0) {
          const now = new Date();
          db.transaction((tx) => {
            for (const item of updates) {
              tx.update(mediaItems)
                .set({
                  locationCity: item.location.city,
                  locationState: item.location.state,
                  locationCountry: item.location.country,
                  locationCountryCode: item.location.countryCode,
                  locationName: item.location.locationName,
                  updatedAt: now,
                })
                .where(eq(mediaItems.id, item.id))
                .run();
            }
          });
          updatedCount += updates.length;
        }

        await new Promise<void>((resolve) => setImmediate(resolve));
      }

      if (updatedCount > 0) {
        log.info(
          { spaceId: spaceId ?? "all", scannedCount, updatedCount, skippedCount },
          "Reverse geocoding backfill completed"
        );
      }

      return { scannedCount, updatedCount, skippedCount };
    } finally {
      if (!spaceId) this.backfillRunning = false;
    }
  }

  /** Counts active geotagged media items still awaiting offline reverse geocoding. */
  public static countPendingPlaces(spaceId: string): number {
    const row = db
      .select({ count: sql<number>`count(*)` })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.spaceId, spaceId),
          eq(mediaItems.isArchived, false),
          isNull(mediaItems.trashedAt),
          isNotNull(mediaItems.latitude),
          isNotNull(mediaItems.longitude),
          or(isNull(mediaItems.locationName), isNull(mediaItems.locationCity))
        )
      )
      .get();
    return row?.count ?? 0;
  }
}
