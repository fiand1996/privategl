import { createReadStream } from "node:fs";
import type { Request, Response, NextFunction } from "express";
import { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import { PeopleService } from "../service/people.service.js";
import { FaceClusteringService } from "../../ml/service/face-clustering.service.js";
import { NotFoundError } from "../../../common/errors/index.js";
import {
  AssignExistingFaceSchema,
  AssignFaceSchema,
  CreatePersonSchema,
  ListPeopleQuerySchema,
  ListUnassignedFacesQuerySchema,
  MergePeopleSchema,
  UpdatePersonSchema,
} from "../dto/people.dto.js";

export class PeopleController {
  public static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = ListPeopleQuerySchema.parse(req.query);
      const data = await PeopleService.list(spaceId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async listUnassigned(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = ListUnassignedFacesQuerySchema.parse(req.query);
      const data = await PeopleService.listUnassignedFaces(spaceId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async get(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const data = await PeopleService.getById(id, spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = CreatePersonSchema.parse(req.body);
      const data = await PeopleService.create(spaceId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const input = UpdatePersonSchema.parse(req.body);
      const data = await PeopleService.update(id, spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async merge(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = MergePeopleSchema.parse(req.body);
      const data = await PeopleService.merge(spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async assignFace(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const mediaId = String(req.params.id);
      const input = AssignFaceSchema.parse(req.body);
      const data = await PeopleService.assignFace(spaceId, mediaId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async assignExistingFace(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const faceId = String(req.params.id);
      const input = AssignExistingFaceSchema.parse(req.body);
      const data = await PeopleService.assignExistingFace(spaceId, faceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getFaceCrop(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const faceId = String(req.params.id);
      const result = await FaceClusteringService.getFaceCropBuffer(spaceId, faceId);
      if (!result) {
        throw new NotFoundError("Face crop not found");
      }
      if (result.buffer) {
        res.writeHead(200, {
          "Content-Type": "image/webp",
          "Cache-Control": "public, max-age=86400",
        });
        res.end(result.buffer);
        return;
      }
      const fallbackPath = result.fallbackPath;
      const contentType = fallbackPath.endsWith(".webp")
        ? "image/webp"
        : fallbackPath.endsWith(".png")
          ? "image/png"
          : "image/jpeg";
      res.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400",
      });
      const stream = createReadStream(fallbackPath);
      res.on("close", () => stream.destroy());
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  }

  public static async unassignFace(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const faceId = String(req.params.id);
      const data = await PeopleService.unassignFace(spaceId, faceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async removeFace(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const faceId = String(req.params.id);
      await PeopleService.removeFace(spaceId, faceId);
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }

  public static async getAvatar(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const avatarPath = await FaceClusteringService.getOrCreateAvatarPath(spaceId, id);
      if (!avatarPath) {
        throw new NotFoundError("Person avatar not found");
      }

      const contentType = avatarPath.endsWith(".webp")
        ? "image/webp"
        : avatarPath.endsWith(".png")
          ? "image/png"
          : "image/jpeg";

      res.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400",
      });
      const stream = createReadStream(avatarPath);
      res.on("close", () => stream.destroy());
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  }
}
