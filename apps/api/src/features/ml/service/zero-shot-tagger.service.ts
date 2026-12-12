import { DetectionSource, MediaTagSource } from "@repo/contracts";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../../../common/db/index.js";
import { mediaFaces, people } from "../../people/schema/people.schema.js";
import { mediaTags, tags } from "../../tags/schema/tag.schema.js";
import { formatCharacterDisplayName } from "../helper/zero-shot-tagger.helper.js";
import type { MlTagIllustrationCharacterResult } from "./ml-client.service.js";

export { formatCharacterDisplayName };

export interface MediaTagAssignment {
  mediaId: string;
  tags: string[];
}

export interface MediaCharacterAssignment {
  mediaId: string;
  characters: MlTagIllustrationCharacterResult[];
}

export interface ApplyMediaTagsOptions {
  source?: MediaTagSource;
  /**
   * When provided with an ML source (`AUTO` or `ILLUSTRATION`), replaces
   * existing `media_tags` links of the same `source` on these media IDs before
   * inserting the new assignments. Manual tags (`source = 'manual'`) and tags
   * from other ML sources are always preserved.
   */
  replaceMediaIds?: string[];
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class ZeroShotTaggerService {
  /**
   * Upserts tag definitions inside `spaceId` and creates missing `media_tags` links
   * in a single transaction, returning the number of link rows attempted.
   */
  public static applyTagsToMediaBatchInTx(
    tx: DbTransaction,
    spaceId: string,
    assignments: MediaTagAssignment[],
    options?: ApplyMediaTagsOptions,
  ): number {
    const source = options?.source ?? MediaTagSource.AUTO;
    const replaceMediaIds = options?.replaceMediaIds;

    if (
      replaceMediaIds &&
      replaceMediaIds.length > 0 &&
      source !== MediaTagSource.MANUAL
    ) {
      for (let i = 0; i < replaceMediaIds.length; i += 200) {
        tx.delete(mediaTags)
          .where(
            and(
              inArray(mediaTags.mediaId, replaceMediaIds.slice(i, i + 200)),
              eq(mediaTags.source, source),
            ),
          )
          .run();
      }
    }

    if (assignments.length === 0) return 0;

    const uniqueNames = new Set<string>();
    for (const item of assignments) {
      for (const rawName of item.tags) {
        const clean = rawName.trim();
        if (clean) uniqueNames.add(clean);
      }
    }
    if (uniqueNames.size === 0) return 0;

    const nameList = Array.from(uniqueNames);
    for (let i = 0; i < nameList.length; i += 200) {
      const chunk = nameList.slice(i, i + 200).map((name) => ({
        id: randomUUID(),
        spaceId,
        name,
        color: null,
      }));
      tx.insert(tags).values(chunk).onConflictDoNothing().run();
    }

    const tagIdByName = new Map<string, string>();
    for (let i = 0; i < nameList.length; i += 200) {
      const existingRows = tx
        .select({ id: tags.id, name: tags.name })
        .from(tags)
        .where(
          and(
            eq(tags.spaceId, spaceId),
            inArray(tags.name, nameList.slice(i, i + 200)),
          ),
        )
        .all();
      for (const row of existingRows) {
        tagIdByName.set(row.name, row.id);
      }
    }

    const mediaTagInserts: {
      mediaId: string;
      tagId: string;
      source: MediaTagSource;
    }[] = [];
    for (const item of assignments) {
      for (const rawName of item.tags) {
        const tagId = tagIdByName.get(rawName.trim());
        if (tagId) {
          mediaTagInserts.push({ mediaId: item.mediaId, tagId, source });
        }
      }
    }

    for (let i = 0; i < mediaTagInserts.length; i += 200) {
      tx.insert(mediaTags)
        .values(mediaTagInserts.slice(i, i + 200))
        .onConflictDoNothing()
        .run();
    }

    return mediaTagInserts.length;
  }

  /**
   * Maps WD-Tagger category-4 character detections into Space-scoped `people`
   * profiles and `media_faces` links so characters browse & search seamlessly in People.
   */
  public static syncIllustrationCharactersToPeopleInTx(
    tx: DbTransaction,
    spaceId: string,
    assignments: MediaCharacterAssignment[],
    modelName: string,
  ): { charactersLinked: number; peopleCreated: number } {
    if (assignments.length === 0) {
      return { charactersLinked: 0, peopleCreated: 0 };
    }

    const normalizedByMedia = new Map<
      string,
      Map<string, { displayName: string; confidence: number }>
    >();
    const desiredNames = new Map<
      string,
      { displayName: string; firstMediaId: string }
    >();

    for (const item of assignments) {
      for (const char of item.characters) {
        const displayName = formatCharacterDisplayName(char.name);
        if (!displayName) continue;
        const lowerKey = displayName.toLowerCase();

        if (!desiredNames.has(lowerKey)) {
          desiredNames.set(lowerKey, {
            displayName,
            firstMediaId: item.mediaId,
          });
        }

        let perMedia = normalizedByMedia.get(item.mediaId);
        if (!perMedia) {
          perMedia = new Map();
          normalizedByMedia.set(item.mediaId, perMedia);
        }
        const prev = perMedia.get(lowerKey);
        if (!prev || char.confidence > prev.confidence) {
          perMedia.set(lowerKey, {
            displayName,
            confidence: char.confidence,
          });
        }
      }
    }

    if (desiredNames.size === 0) {
      return { charactersLinked: 0, peopleCreated: 0 };
    }

    // Match existing people in Space case-insensitively to prevent duplicates across scans/renames
    const existingPeople = tx
      .select({
        id: people.id,
        name: people.name,
        thumbnailMediaId: people.thumbnailMediaId,
      })
      .from(people)
      .where(and(eq(people.spaceId, spaceId), sql`${people.name} IS NOT NULL`))
      .all();

    const personByLowerName = new Map<
      string,
      { id: string; thumbnailMediaId: string | null }
    >();
    for (const row of existingPeople) {
      const clean = row.name?.trim().toLowerCase();
      if (clean && !personByLowerName.has(clean)) {
        personByLowerName.set(clean, {
          id: row.id,
          thumbnailMediaId: row.thumbnailMediaId,
        });
      }
    }

    const now = new Date();
    const toCreate: {
      id: string;
      spaceId: string;
      name: string;
      thumbnailMediaId: string;
      isHidden: boolean;
      createdAt: Date;
      updatedAt: Date;
    }[] = [];

    for (const [lowerKey, meta] of desiredNames.entries()) {
      const existing = personByLowerName.get(lowerKey);
      if (existing) {
        if (!existing.thumbnailMediaId) {
          tx.update(people)
            .set({ thumbnailMediaId: meta.firstMediaId, updatedAt: now })
            .where(
              and(eq(people.id, existing.id), isNull(people.thumbnailMediaId)),
            )
            .run();
          existing.thumbnailMediaId = meta.firstMediaId;
        }
        continue;
      }

      const id = randomUUID();
      toCreate.push({
        id,
        spaceId,
        name: meta.displayName,
        thumbnailMediaId: meta.firstMediaId,
        isHidden: false,
        createdAt: now,
        updatedAt: now,
      });
      personByLowerName.set(lowerKey, {
        id,
        thumbnailMediaId: meta.firstMediaId,
      });
    }

    for (let i = 0; i < toCreate.length; i += 200) {
      tx.insert(people)
        .values(toCreate.slice(i, i + 200))
        .run();
    }

    // Avoid duplicate (mediaId, personId) rows on idempotent re-scans
    const targetMediaIds = Array.from(normalizedByMedia.keys());
    const existingLinks = new Set<string>();
    for (let i = 0; i < targetMediaIds.length; i += 200) {
      const rows = tx
        .select({
          mediaId: mediaFaces.mediaId,
          personId: mediaFaces.personId,
        })
        .from(mediaFaces)
        .where(inArray(mediaFaces.mediaId, targetMediaIds.slice(i, i + 200)))
        .all();
      for (const r of rows) {
        if (r.personId) {
          existingLinks.add(`${r.mediaId}:${r.personId}`);
        }
      }
    }

    const faceInserts: (typeof mediaFaces.$inferInsert)[] = [];
    for (const [mediaId, charMap] of normalizedByMedia.entries()) {
      for (const [lowerKey, charInfo] of charMap.entries()) {
        const person = personByLowerName.get(lowerKey);
        if (!person) continue;
        const linkKey = `${mediaId}:${person.id}`;
        if (existingLinks.has(linkKey)) continue;
        existingLinks.add(linkKey);

        faceInserts.push({
          id: randomUUID(),
          mediaId,
          personId: person.id,
          boundingBox: null,
          embedding: null,
          confidence: charInfo.confidence,
          detectionSource: DetectionSource.ML,
          modelName,
          createdAt: now,
        });
      }
    }

    for (let i = 0; i < faceInserts.length; i += 200) {
      tx.insert(mediaFaces)
        .values(faceInserts.slice(i, i + 200))
        .run();
    }

    return {
      charactersLinked: faceInserts.length,
      peopleCreated: toCreate.length,
    };
  }
}
