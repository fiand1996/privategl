import { mkdirSync } from "node:fs";
import { stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { and, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../../../common/db/index.js";
import { people, mediaFaces, personFaceRejections } from "../../people/schema/people.schema.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { resolveDataDir } from "../../../common/config/index.js";
import { BoundingBox, DetectionSource, MlClusterFacesResponse } from "@repo/contracts";
import {
  bufferToFloat32,
  float32ToBuffer,
  cosineSimilarity,
  computeNormalizedCentroid,
  computeMultiPrototypes,
  packFloat32Vectors,
  unpackFloat32Vectors,
} from "../../../common/utils/vector.utils.js";

const AVATAR_CACHE_DIR = resolveDataDir("avatars");
const FACE_ASSIGN_THRESHOLD = 0.58;
const FACE_AMBIGUITY_MARGIN = 0.04;
const FACE_NEGATIVE_SIMILARITY_THRESHOLD = 0.8;
const FACE_NEGATIVE_CLEAR_THRESHOLD = 0.84;
const FACE_CLUSTER_THRESHOLD = 0.6;
const MIN_AUTO_CLUSTER_FACES = 2;
const MAX_PROTOTYPES_PER_PERSON = 5;
const PROTOTYPE_SPLIT_THRESHOLD = 0.72;
const MAX_REJECTIONS_PER_PERSON = 200;
const DEFAULT_FACE_EMBEDDING_DIMS = 512;

interface PersonPrototypes {
  personId: string;
  prototypes: Float32Array[];
}

interface PersonRejectionEntry {
  faceIds: Set<string>;
  embeddings: Float32Array[];
}

export class FaceClusteringService {
  public static async invalidateAvatar(personId: string): Promise<void> {
    const p = resolve(AVATAR_CACHE_DIR, `${personId}.webp`);
    try {
      await unlink(p);
    } catch {
      // ignore if missing
    }
  }

  public static async getOrCreateAvatarPath(
    spaceId: string,
    personId: string
  ): Promise<string | null> {
    const person = db
      .select({
        id: people.id,
        spaceId: people.spaceId,
        thumbnailMediaId: people.thumbnailMediaId,
        representativeFaceId: people.representativeFaceId,
      })
      .from(people)
      .where(and(eq(people.id, personId), eq(people.spaceId, spaceId)))
      .get();

    if (!person) return null;

    const avatarPath = resolve(AVATAR_CACHE_DIR, `${personId}.webp`);
    try {
      await stat(avatarPath);
      return avatarPath;
    } catch {
      // Generate avatar on demand below
    }

    let faceRow = person.representativeFaceId
      ? db
          .select({
            id: mediaFaces.id,
            mediaId: mediaFaces.mediaId,
            boundingBox: mediaFaces.boundingBox,
          })
          .from(mediaFaces)
          .where(eq(mediaFaces.id, person.representativeFaceId))
          .get()
      : undefined;

    if (!faceRow) {
      faceRow = db
        .select({
          id: mediaFaces.id,
          mediaId: mediaFaces.mediaId,
          boundingBox: mediaFaces.boundingBox,
        })
        .from(mediaFaces)
        .innerJoin(
          mediaItems,
          and(eq(mediaFaces.mediaId, mediaItems.id), eq(mediaItems.spaceId, spaceId))
        )
        .where(and(eq(mediaFaces.personId, personId), isNotNull(mediaFaces.boundingBox)))
        .orderBy(desc(mediaFaces.confidence))
        .limit(1)
        .get();
    }

    const sourceMediaId = faceRow?.mediaId ?? person.thumbnailMediaId;
    if (!sourceMediaId) return null;

    const media = db
      .select({
        id: mediaItems.id,
        absolutePath: mediaItems.absolutePath,
        mediaType: mediaItems.mediaType,
      })
      .from(mediaItems)
      .where(and(eq(mediaItems.id, sourceMediaId), eq(mediaItems.spaceId, spaceId)))
      .get();

    if (!media) return null;

    let srcImagePath = await ThumbnailService.getOrGenerateThumbnail(
      media.id,
      media.absolutePath,
      "medium",
      media.mediaType === "video"
    );
    if (!srcImagePath) {
      srcImagePath = media.absolutePath;
    }

    let box: BoundingBox | null = null;
    if (faceRow?.boundingBox) {
      try {
        box = JSON.parse(faceRow.boundingBox) as BoundingBox;
      } catch {
        box = null;
      }
    }

    if (!box || box.width <= 0 || box.height <= 0) {
      return srcImagePath;
    }

    try {
      const cropped = await this.renderFaceCropBuffer(srcImagePath, box, 256);
      if (!cropped) return srcImagePath;
      mkdirSync(AVATAR_CACHE_DIR, { recursive: true });
      await writeFile(avatarPath, cropped);
      return avatarPath;
    } catch {
      return srcImagePath;
    }
  }

  private static async renderFaceCropBuffer(
    srcImagePath: string,
    box: BoundingBox | null,
    outputSize = 224
  ): Promise<Buffer | null> {
    if (!box || box.width <= 0 || box.height <= 0) {
      return null;
    }
    const img = sharp(srcImagePath).rotate();
    const meta = await img.metadata();
    const imgW = meta.width || 0;
    const imgH = meta.height || 0;
    if (imgW <= 0 || imgH <= 0) return null;

    const cx = (box.x + box.width / 2) * imgW;
    const cy = (box.y + box.height / 2) * imgH;
    const side = Math.max(box.width * imgW, box.height * imgH) * 1.65;
    const clampedSide = Math.min(Math.max(48, Math.round(side)), Math.min(imgW, imgH));
    const left = Math.max(0, Math.min(imgW - clampedSide, Math.round(cx - clampedSide / 2)));
    const top = Math.max(0, Math.min(imgH - clampedSide, Math.round(cy - clampedSide / 2)));

    return img
      .extract({ left, top, width: clampedSide, height: clampedSide })
      .resize(outputSize, outputSize, { fit: "cover" })
      .webp({ quality: 82 })
      .toBuffer();
  }

  public static async getFaceCropBuffer(
    spaceId: string,
    faceId: string
  ): Promise<{ buffer: Buffer; fallbackPath?: undefined } | { buffer?: undefined; fallbackPath: string } | null> {
    const row = db
      .select({
        mediaId: mediaFaces.mediaId,
        boundingBox: mediaFaces.boundingBox,
        absolutePath: mediaItems.absolutePath,
        mediaType: mediaItems.mediaType,
      })
      .from(mediaFaces)
      .innerJoin(
        mediaItems,
        and(eq(mediaFaces.mediaId, mediaItems.id), eq(mediaItems.spaceId, spaceId))
      )
      .where(eq(mediaFaces.id, faceId))
      .get();

    if (!row) return null;

    let srcImagePath = await ThumbnailService.getOrGenerateThumbnail(
      row.mediaId,
      row.absolutePath,
      "medium",
      row.mediaType === "video"
    );
    if (!srcImagePath) {
      srcImagePath = row.absolutePath;
    }

    let box: BoundingBox | null = null;
    if (row.boundingBox) {
      try {
        box = JSON.parse(row.boundingBox) as BoundingBox;
      } catch {
        box = null;
      }
    }

    try {
      const buffer = await this.renderFaceCropBuffer(srcImagePath, box, 224);
      if (buffer) return { buffer };
    } catch {
      // Fallback to source thumbnail path
    }
    return { fallbackPath: srcImagePath };
  }

  public static recordRejection(
    spaceId: string,
    personId: string,
    faceId: string | null,
    embedding: unknown
  ): void {
    if (faceId) {
      const existing = db
        .select({ id: personFaceRejections.id })
        .from(personFaceRejections)
        .where(
          and(
            eq(personFaceRejections.spaceId, spaceId),
            eq(personFaceRejections.personId, personId),
            eq(personFaceRejections.faceId, faceId)
          )
        )
        .get();
      if (existing) return;
    }

    const embBuf = Buffer.isBuffer(embedding) ? embedding : null;
    if (!faceId && !embBuf) return;

    db.insert(personFaceRejections)
      .values({
        id: randomUUID(),
        spaceId,
        personId,
        faceId,
        embedding: embBuf,
      })
      .run();

    // Keep negative memory bounded per person
    const oldestBeyondCap = db
      .select({ id: personFaceRejections.id })
      .from(personFaceRejections)
      .where(
        and(
          eq(personFaceRejections.spaceId, spaceId),
          eq(personFaceRejections.personId, personId)
        )
      )
      .orderBy(desc(personFaceRejections.createdAt), desc(personFaceRejections.id))
      .limit(500)
      .offset(MAX_REJECTIONS_PER_PERSON)
      .all();

    if (oldestBeyondCap.length > 0) {
      const idsToDelete = oldestBeyondCap.map((r) => r.id);
      for (let i = 0; i < idsToDelete.length; i += 200) {
        db.delete(personFaceRejections)
          .where(inArray(personFaceRejections.id, idsToDelete.slice(i, i + 200)))
          .run();
      }
    }
  }

  public static clearRejectionsForFace(
    spaceId: string,
    personId: string,
    faceId: string | null,
    embedding?: unknown
  ): void {
    if (faceId) {
      db.delete(personFaceRejections)
        .where(
          and(
            eq(personFaceRejections.spaceId, spaceId),
            eq(personFaceRejections.personId, personId),
            eq(personFaceRejections.faceId, faceId)
          )
        )
        .run();
    }

    const vec = bufferToFloat32(embedding);
    if (!vec) return;

    const existingRows = db
      .select({ id: personFaceRejections.id, embedding: personFaceRejections.embedding })
      .from(personFaceRejections)
      .where(
        and(
          eq(personFaceRejections.spaceId, spaceId),
          eq(personFaceRejections.personId, personId),
          isNotNull(personFaceRejections.embedding)
        )
      )
      .all();

    const idsToClear: string[] = [];
    for (const row of existingRows) {
      const negVec = bufferToFloat32(row.embedding);
      if (negVec && cosineSimilarity(vec, negVec) >= FACE_NEGATIVE_CLEAR_THRESHOLD) {
        idsToClear.push(row.id);
      }
    }

    for (let i = 0; i < idsToClear.length; i += 200) {
      db.delete(personFaceRejections)
        .where(inArray(personFaceRejections.id, idsToClear.slice(i, i + 200)))
        .run();
    }
  }

  public static clearRejectionsForMergedFaces(
    spaceId: string,
    targetPersonId: string,
    sourceFaceIds: string[],
    sourceEmbeddings: Float32Array[]
  ): void {
    for (let i = 0; i < sourceFaceIds.length; i += 200) {
      db.delete(personFaceRejections)
        .where(
          and(
            eq(personFaceRejections.spaceId, spaceId),
            eq(personFaceRejections.personId, targetPersonId),
            inArray(personFaceRejections.faceId, sourceFaceIds.slice(i, i + 200))
          )
        )
        .run();
    }

    if (sourceEmbeddings.length === 0) return;

    const existingRows = db
      .select({ id: personFaceRejections.id, embedding: personFaceRejections.embedding })
      .from(personFaceRejections)
      .where(
        and(
          eq(personFaceRejections.spaceId, spaceId),
          eq(personFaceRejections.personId, targetPersonId),
          isNotNull(personFaceRejections.embedding)
        )
      )
      .all();

    const idsToClear: string[] = [];
    for (const row of existingRows) {
      const negVec = bufferToFloat32(row.embedding);
      if (!negVec) continue;
      for (const srcVec of sourceEmbeddings) {
        if (cosineSimilarity(srcVec, negVec) >= FACE_NEGATIVE_CLEAR_THRESHOLD) {
          idsToClear.push(row.id);
          break;
        }
      }
    }

    for (let i = 0; i < idsToClear.length; i += 200) {
      db.delete(personFaceRejections)
        .where(inArray(personFaceRejections.id, idsToClear.slice(i, i + 200)))
        .run();
    }
  }

  private static loadPersonPrototypes(spaceId: string): PersonPrototypes[] {
    const existingPeople = db
      .select({
        id: people.id,
        representativeEmbedding: people.representativeEmbedding,
        prototypeEmbeddings: people.prototypeEmbeddings,
      })
      .from(people)
      .where(
        and(
          eq(people.spaceId, spaceId),
          or(isNotNull(people.representativeEmbedding), isNotNull(people.prototypeEmbeddings))
        )
      )
      .all();

    const result: PersonPrototypes[] = [];
    for (const p of existingPeople) {
      const rep = bufferToFloat32(p.representativeEmbedding);
      const dims = rep?.length ?? DEFAULT_FACE_EMBEDDING_DIMS;
      const protos = unpackFloat32Vectors(p.prototypeEmbeddings, dims);
      if (protos.length > 0) {
        result.push({ personId: p.id, prototypes: protos });
      } else if (rep) {
        result.push({ personId: p.id, prototypes: [rep] });
      }
    }
    return result;
  }

  private static loadRejectionMap(spaceId: string): Map<string, PersonRejectionEntry> {
    const rows = db
      .select({
        personId: personFaceRejections.personId,
        faceId: personFaceRejections.faceId,
        embedding: personFaceRejections.embedding,
      })
      .from(personFaceRejections)
      .where(eq(personFaceRejections.spaceId, spaceId))
      .all();

    const map = new Map<string, PersonRejectionEntry>();
    for (const row of rows) {
      let entry = map.get(row.personId);
      if (!entry) {
        entry = { faceIds: new Set<string>(), embeddings: [] };
        map.set(row.personId, entry);
      }
      if (row.faceId) entry.faceIds.add(row.faceId);
      const vec = bufferToFloat32(row.embedding);
      if (vec) entry.embeddings.push(vec);
    }
    return map;
  }

  private static isFaceRejectedForPerson(
    faceId: string,
    faceVec: Float32Array,
    personId: string,
    rejectionMap: Map<string, PersonRejectionEntry>
  ): boolean {
    const entry = rejectionMap.get(personId);
    if (!entry) return false;
    if (entry.faceIds.has(faceId)) return true;
    for (const negVec of entry.embeddings) {
      if (cosineSimilarity(faceVec, negVec) >= FACE_NEGATIVE_SIMILARITY_THRESHOLD) {
        return true;
      }
    }
    return false;
  }

  private static findBestPersonMatch(
    faceId: string,
    faceVec: Float32Array,
    personPrototypes: PersonPrototypes[],
    rejectionMap: Map<string, PersonRejectionEntry>
  ): string | null {
    let bestPersonId: string | null = null;
    let bestScore = -Infinity;
    let secondBestScore = -Infinity;

    for (const person of personPrototypes) {
      if (this.isFaceRejectedForPerson(faceId, faceVec, person.personId, rejectionMap)) {
        continue;
      }

      let personMax = -Infinity;
      for (const proto of person.prototypes) {
        const sim = cosineSimilarity(faceVec, proto);
        if (sim > personMax) personMax = sim;
      }

      if (personMax > bestScore) {
        secondBestScore = bestScore;
        bestScore = personMax;
        bestPersonId = person.personId;
      } else if (personMax > secondBestScore) {
        secondBestScore = personMax;
      }
    }

    if (!bestPersonId || bestScore < FACE_ASSIGN_THRESHOLD) {
      return null;
    }

    // Ambiguity guard: if a second person also crosses the threshold closely, leave unassigned
    if (
      secondBestScore >= FACE_ASSIGN_THRESHOLD &&
      bestScore - secondBestScore < FACE_AMBIGUITY_MARGIN
    ) {
      return null;
    }

    return bestPersonId;
  }

  public static async recomputePersonCentroid(
    spaceId: string,
    personId: string
  ): Promise<void> {
    const currentPerson = db
      .select({ representativeFaceId: people.representativeFaceId })
      .from(people)
      .where(and(eq(people.id, personId), eq(people.spaceId, spaceId)))
      .get();

    const faceRows = db
      .select({
        id: mediaFaces.id,
        mediaId: mediaFaces.mediaId,
        confidence: mediaFaces.confidence,
        embedding: mediaFaces.embedding,
      })
      .from(mediaFaces)
      .innerJoin(
        mediaItems,
        and(eq(mediaFaces.mediaId, mediaItems.id), eq(mediaItems.spaceId, spaceId))
      )
      .where(and(eq(mediaFaces.personId, personId), isNotNull(mediaFaces.embedding)))
      .orderBy(desc(mediaFaces.confidence))
      .all();

    const vectors: Float32Array[] = [];
    for (const row of faceRows) {
      const vec = bufferToFloat32(row.embedding);
      if (vec) vectors.push(vec);
    }

    const centroid = computeNormalizedCentroid(vectors);
    const prototypes = computeMultiPrototypes(vectors, {
      maxPrototypes: MAX_PROTOTYPES_PER_PERSON,
      splitThreshold: PROTOTYPE_SPLIT_THRESHOLD,
      minClusterSize: 2,
    });
    const bestFace = faceRows[0];

    db.update(people)
      .set({
        representativeEmbedding: centroid ? float32ToBuffer(centroid) : null,
        prototypeEmbeddings: packFloat32Vectors(prototypes),
        representativeFaceId: bestFace ? bestFace.id : null,
        ...(bestFace ? { thumbnailMediaId: bestFace.mediaId } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(people.id, personId), eq(people.spaceId, spaceId)))
      .run();

    const nextRepFaceId = bestFace ? bestFace.id : null;
    if (currentPerson?.representativeFaceId !== nextRepFaceId) {
      await this.invalidateAvatar(personId);
    }
  }

  public static async matchUnassignedFacesForPerson(
    spaceId: string,
    targetPersonId: string
  ): Promise<number> {
    const personPrototypes = this.loadPersonPrototypes(spaceId);
    if (!personPrototypes.some((p) => p.personId === targetPersonId)) {
      return 0;
    }

    const unassignedRows = db
      .select({
        id: mediaFaces.id,
        mediaId: mediaFaces.mediaId,
        embedding: mediaFaces.embedding,
      })
      .from(mediaFaces)
      .innerJoin(
        mediaItems,
        and(
          eq(mediaFaces.mediaId, mediaItems.id),
          eq(mediaItems.spaceId, spaceId),
          activeMediaCondition()
        )
      )
      .where(
        and(
          isNull(mediaFaces.personId),
          eq(mediaFaces.detectionSource, DetectionSource.ML),
          isNotNull(mediaFaces.embedding)
        )
      )
      .all();

    if (unassignedRows.length === 0) return 0;

    const rejectionMap = this.loadRejectionMap(spaceId);
    const matchedFaceIds: string[] = [];
    const affectedMediaIds = new Set<string>();

    for (const row of unassignedRows) {
      const vec = bufferToFloat32(row.embedding);
      if (!vec) continue;
      const winner = this.findBestPersonMatch(row.id, vec, personPrototypes, rejectionMap);
      if (winner === targetPersonId) {
        matchedFaceIds.push(row.id);
        affectedMediaIds.add(row.mediaId);
      }
    }

    if (matchedFaceIds.length === 0) return 0;

    db.transaction((tx) => {
      const now = new Date();
      for (let i = 0; i < matchedFaceIds.length; i += 200) {
        tx.update(mediaFaces)
          .set({ personId: targetPersonId, updatedAt: now })
          .where(inArray(mediaFaces.id, matchedFaceIds.slice(i, i + 200)))
          .run();
      }
    });

    SearchIndexService.syncMediaIds(Array.from(affectedMediaIds));
    await this.recomputePersonCentroid(spaceId, targetPersonId);
    return matchedFaceIds.length;
  }

  public static assignAndClusterSpaceFaces(spaceId: string): MlClusterFacesResponse {
    // 1. Load existing person multi-prototypes and negative face memory in this Space
    const personPrototypes = this.loadPersonPrototypes(spaceId);
    const rejectionMap = this.loadRejectionMap(spaceId);

    // 2. Load unassigned ML faces in this Space
    const unassignedRows = db
      .select({
        id: mediaFaces.id,
        mediaId: mediaFaces.mediaId,
        confidence: mediaFaces.confidence,
        embedding: mediaFaces.embedding,
      })
      .from(mediaFaces)
      .innerJoin(
        mediaItems,
        and(
          eq(mediaFaces.mediaId, mediaItems.id),
          eq(mediaItems.spaceId, spaceId),
          activeMediaCondition()
        )
      )
      .where(
        and(
          isNull(mediaFaces.personId),
          eq(mediaFaces.detectionSource, DetectionSource.ML),
          isNotNull(mediaFaces.embedding)
        )
      )
      .orderBy(desc(mediaFaces.confidence))
      .all();

    if (unassignedRows.length === 0) {
      return { assignedCount: 0, newClustersCount: 0, totalUnassignedEvaluated: 0 };
    }

    interface ParsedFace {
      id: string;
      mediaId: string;
      confidence: number;
      vec: Float32Array;
    }

    const parsedFaces: ParsedFace[] = [];
    for (const r of unassignedRows) {
      const vec = bufferToFloat32(r.embedding);
      if (!vec) continue;
      parsedFaces.push({
        id: r.id,
        mediaId: r.mediaId,
        confidence: r.confidence ?? 0,
        vec,
      });
    }

    const assignedUpdates: { faceId: string; personId: string; mediaId: string }[] = [];
    const stillUnassigned: ParsedFace[] = [];

    // Match against known People multi-prototypes with negative memory & ambiguity guard
    for (const face of parsedFaces) {
      const bestPersonId = this.findBestPersonMatch(
        face.id,
        face.vec,
        personPrototypes,
        rejectionMap
      );

      if (bestPersonId) {
        assignedUpdates.push({
          faceId: face.id,
          personId: bestPersonId,
          mediaId: face.mediaId,
        });
      } else {
        stillUnassigned.push(face);
      }
    }

    // 3. Form new clusters from remaining unassigned faces via centroid-guarded leader grouping
    interface TempCluster {
      members: ParsedFace[];
      centroid: Float32Array;
    }
    const tempClusters: TempCluster[] = [];

    for (const face of stillUnassigned) {
      let matchedCluster: TempCluster | null = null;
      let bestSim = FACE_CLUSTER_THRESHOLD;

      for (const cl of tempClusters) {
        const sim = cosineSimilarity(face.vec, cl.centroid);
        if (sim >= bestSim) {
          bestSim = sim;
          matchedCluster = cl;
        }
      }

      if (matchedCluster) {
        matchedCluster.members.push(face);
        const updated = computeNormalizedCentroid(
          matchedCluster.members.map((m) => m.vec)
        );
        if (updated) matchedCluster.centroid = updated;
      } else {
        tempClusters.push({
          members: [face],
          centroid: face.vec,
        });
      }
    }

    const validNewClusters = tempClusters.filter(
      (c) => c.members.length >= MIN_AUTO_CLUSTER_FACES
    );

    const affectedMediaIds = new Set<string>();
    const touchedPersonIds = new Set<string>();

    db.transaction((tx) => {
      for (const upd of assignedUpdates) {
        tx.update(mediaFaces)
          .set({ personId: upd.personId, updatedAt: new Date() })
          .where(eq(mediaFaces.id, upd.faceId))
          .run();
        affectedMediaIds.add(upd.mediaId);
        touchedPersonIds.add(upd.personId);
      }

      for (const cl of validNewClusters) {
        const personId = randomUUID();
        const rep = cl.members[0];
        const prototypes = computeMultiPrototypes(
          cl.members.map((m) => m.vec),
          {
            maxPrototypes: MAX_PROTOTYPES_PER_PERSON,
            splitThreshold: PROTOTYPE_SPLIT_THRESHOLD,
            minClusterSize: 2,
          }
        );
        tx.insert(people)
          .values({
            id: personId,
            spaceId,
            name: null,
            thumbnailMediaId: rep.mediaId,
            representativeFaceId: rep.id,
            representativeEmbedding: float32ToBuffer(cl.centroid),
            prototypeEmbeddings: packFloat32Vectors(prototypes),
            isHidden: false,
          })
          .run();

        const faceIds = cl.members.map((m) => m.id);
        for (let i = 0; i < faceIds.length; i += 200) {
          tx.update(mediaFaces)
            .set({ personId, updatedAt: new Date() })
            .where(inArray(mediaFaces.id, faceIds.slice(i, i + 200)))
            .run();
        }
        for (const m of cl.members) {
          affectedMediaIds.add(m.mediaId);
        }
      }
    });

    // Update FTS index & refresh multi-prototypes for touched existing people
    if (affectedMediaIds.size > 0) {
      SearchIndexService.syncMediaIds(Array.from(affectedMediaIds));
    }
    for (const pid of touchedPersonIds) {
      void this.recomputePersonCentroid(spaceId, pid);
    }

    return {
      assignedCount:
        assignedUpdates.length +
        validNewClusters.reduce((acc, c) => acc + c.members.length, 0),
      newClustersCount: validNewClusters.length,
      totalUnassignedEvaluated: parsedFaces.length,
    };
  }
}
