import { mkdirSync } from "node:fs";
import { stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../../../common/db/index.js";
import { people, mediaFaces } from "../../people/schema/people.schema.js";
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
} from "../../../common/utils/vector.utils.js";

const AVATAR_CACHE_DIR = resolveDataDir("avatars");
const FACE_ASSIGN_THRESHOLD = 0.58;
const FACE_CLUSTER_THRESHOLD = 0.6;
const MIN_AUTO_CLUSTER_FACES = 2;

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

  public static async recomputePersonCentroid(
    spaceId: string,
    personId: string
  ): Promise<void> {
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
    const bestFace = faceRows[0];

    db.update(people)
      .set({
        representativeEmbedding: centroid ? float32ToBuffer(centroid) : null,
        representativeFaceId: bestFace ? bestFace.id : undefined,
        thumbnailMediaId: bestFace ? bestFace.mediaId : undefined,
        updatedAt: new Date(),
      })
      .where(and(eq(people.id, personId), eq(people.spaceId, spaceId)))
      .run();

    await this.invalidateAvatar(personId);
  }

  public static assignAndClusterSpaceFaces(spaceId: string): MlClusterFacesResponse {
    // 1. Load existing person centroids in this Space
    const existingPeople = db
      .select({
        id: people.id,
        representativeEmbedding: people.representativeEmbedding,
      })
      .from(people)
      .where(and(eq(people.spaceId, spaceId), isNotNull(people.representativeEmbedding)))
      .all();

    const centroids: { personId: string; vec: Float32Array }[] = [];
    for (const p of existingPeople) {
      const vec = bufferToFloat32(p.representativeEmbedding);
      if (vec) centroids.push({ personId: p.id, vec });
    }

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

    // Match against known People centroids first
    for (const face of parsedFaces) {
      let bestPersonId: string | null = null;
      let bestScore = FACE_ASSIGN_THRESHOLD;

      for (const c of centroids) {
        const sim = cosineSimilarity(face.vec, c.vec);
        if (sim >= bestScore) {
          bestScore = sim;
          bestPersonId = c.personId;
        }
      }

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
        tx.insert(people)
          .values({
            id: personId,
            spaceId,
            name: null,
            thumbnailMediaId: rep.mediaId,
            representativeFaceId: rep.id,
            representativeEmbedding: float32ToBuffer(cl.centroid),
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

    // Update FTS index & touched existing centroids (lightweight)
    if (affectedMediaIds.size > 0) {
      SearchIndexService.syncMediaIds(Array.from(affectedMediaIds));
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
