import { DetectionSource } from "@repo/contracts";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../../../common/db/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { dotProduct } from "../../../common/utils/vector.utils.js";
import { mediaFaces, people } from "../../people/schema/people.schema.js";
import { mediaTags, tags } from "../../tags/schema/tag.schema.js";
import { ZERO_SHOT_CONCEPTS } from "../constants/zero-shot-concepts.js";
import { formatCharacterDisplayName } from "../helper/zero-shot-tagger.helper.js";
import {
  MlClientService,
  MlTagIllustrationCharacterResult,
} from "./ml-client.service.js";

export { formatCharacterDisplayName };

const log = createScopedLogger("ZeroShotTaggerService");

const MAX_AUTO_TAGS_PER_IMAGE = 4;
const CALIBRATED_MIN_PROB = 0.08;
const CALIBRATED_RELATIVE_RATIO = 0.4;
const UNCALIBRATED_MIN_DOT = 0.16;
const UNCALIBRATED_MIN_Z = 1.65;

interface CachedConceptBank {
  model: string;
  dimensions: number;
  logitScale: number | null;
  logitBias: number | null;
  concepts: { label: string; vector: Float32Array }[];
}

export interface MediaTagAssignment {
  mediaId: string;
  tags: string[];
}

export interface MediaCharacterAssignment {
  mediaId: string;
  characters: MlTagIllustrationCharacterResult[];
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class ZeroShotTaggerService {
  private static conceptBank: CachedConceptBank | null = null;
  private static pendingLoad: Promise<CachedConceptBank> | null = null;

  private static async getConceptBank(
    expectedModel?: string,
  ): Promise<CachedConceptBank> {
    if (
      this.conceptBank &&
      (!expectedModel || this.conceptBank.model === expectedModel)
    ) {
      return this.conceptBank;
    }

    if (!this.pendingLoad) {
      this.pendingLoad = (async () => {
        const flatPrompts: string[] = [];
        const conceptSlices: { label: string; start: number; count: number }[] =
          [];
        for (const concept of ZERO_SHOT_CONCEPTS) {
          conceptSlices.push({
            label: concept.label,
            start: flatPrompts.length,
            count: concept.prompts.length,
          });
          flatPrompts.push(...concept.prompts);
        }

        const allVectors: number[][] = [];
        let model = "";
        let dimensions = 0;
        let logitScale: number | null = null;
        let logitBias: number | null = null;

        for (let i = 0; i < flatPrompts.length; i += 100) {
          const resp = await MlClientService.embedTextBatch(
            flatPrompts.slice(i, i + 100),
          );
          model = resp.model;
          dimensions = resp.dimensions;
          logitScale = resp.logitScale ?? null;
          logitBias = resp.logitBias ?? null;
          allVectors.push(...resp.vectors);
        }

        const concepts = conceptSlices.map((slice) => {
          const avg = new Float32Array(dimensions);
          for (let j = 0; j < slice.count; j++) {
            const vec = allVectors[slice.start + j];
            if (!vec) continue;
            for (let d = 0; d < dimensions; d++) {
              avg[d]! += vec[d] ?? 0;
            }
          }
          let normSq = 0;
          for (let d = 0; d < dimensions; d++) {
            normSq += avg[d]! * avg[d]!;
          }
          const norm = Math.sqrt(normSq) || 1;
          for (let d = 0; d < dimensions; d++) {
            avg[d]! /= norm;
          }
          return { label: slice.label, vector: avg };
        });

        const bank: CachedConceptBank = {
          model,
          dimensions,
          logitScale,
          logitBias,
          concepts,
        };
        this.conceptBank = bank;
        log.debug(
          {
            model: bank.model,
            conceptCount: concepts.length,
            promptCount: flatPrompts.length,
            hasCalibration: bank.logitScale !== null && bank.logitBias !== null,
          },
          "Cached zero-shot SigLIP concept bank",
        );
        return bank;
      })().finally(() => {
        this.pendingLoad = null;
      });
    }

    return this.pendingLoad;
  }

  /**
   * Predicts up to 3 high-confidence concept labels for an already-computed
   * L2-normalized SigLIP image embedding vector.
   */
  public static async predictTagsFromVector(
    imageVector: Float32Array | number[],
    embeddingModel?: string,
  ): Promise<string[]> {
    const vec =
      imageVector instanceof Float32Array
        ? imageVector
        : new Float32Array(imageVector);
    if (vec.length === 0) return [];

    const bank = await this.getConceptBank(embeddingModel);
    if (embeddingModel && bank.model !== embeddingModel) {
      log.debug(
        { embeddingModel, activeConceptModel: bank.model },
        "Skipping zero-shot auto-tagging due to embedding model mismatch",
      );
      return [];
    }
    if (vec.length !== bank.dimensions) {
      log.warn(
        { imageDims: vec.length, conceptDims: bank.dimensions },
        "Skipping zero-shot auto-tagging due to dimension mismatch",
      );
      return [];
    }

    const useCalibration =
      bank.logitScale !== null &&
      bank.logitBias !== null &&
      Number.isFinite(bank.logitScale) &&
      Number.isFinite(bank.logitBias);
    const scaleExp = useCalibration ? Math.exp(bank.logitScale!) : 1;
    const bias = useCalibration ? bank.logitBias! : 0;

    const scored = bank.concepts.map((concept) => {
      const dot = dotProduct(vec, concept.vector);
      const prob = useCalibration
        ? 1 / (1 + Math.exp(-(dot * scaleExp + bias)))
        : 0;
      return { label: concept.label, dot, prob };
    });

    if (useCalibration) {
      scored.sort((a, b) => b.prob - a.prob);
      const topProb = scored[0]?.prob ?? 0;
      if (topProb < CALIBRATED_MIN_PROB) return [];

      const cutoff = Math.max(
        CALIBRATED_MIN_PROB,
        topProb * CALIBRATED_RELATIVE_RATIO,
      );
      return scored
        .filter((s) => s.prob >= cutoff)
        .slice(0, MAX_AUTO_TAGS_PER_IMAGE)
        .map((s) => s.label);
    }

    // Fallback when a model has no explicit SigLIP logitScale/logitBias
    scored.sort((a, b) => b.dot - a.dot);
    const n = scored.length;
    const mean = scored.reduce((acc, s) => acc + s.dot, 0) / n;
    const variance =
      scored.reduce((acc, s) => acc + (s.dot - mean) ** 2, 0) / n;
    const std = Math.sqrt(variance) || 1e-6;
    const topDot = scored[0]?.dot ?? 0;

    return scored
      .filter(
        (s) =>
          s.dot >= UNCALIBRATED_MIN_DOT &&
          (s.dot - mean) / std >= UNCALIBRATED_MIN_Z &&
          s.dot >= topDot - 0.03,
      )
      .slice(0, MAX_AUTO_TAGS_PER_IMAGE)
      .map((s) => s.label);
  }

  /**
   * Upserts tag definitions inside `spaceId` and creates missing `media_tags` links
   * in a single transaction, returning the number of link rows attempted.
   */
  public static applyTagsToMediaBatchInTx(
    tx: DbTransaction,
    spaceId: string,
    assignments: MediaTagAssignment[],
  ): number {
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

    const mediaTagInserts: { mediaId: string; tagId: string }[] = [];
    for (const item of assignments) {
      for (const rawName of item.tags) {
        const tagId = tagIdByName.get(rawName.trim());
        if (tagId) {
          mediaTagInserts.push({ mediaId: item.mediaId, tagId });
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
