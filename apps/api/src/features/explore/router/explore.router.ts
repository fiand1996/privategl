import { Router } from "express";
import { SpaceRole } from "@repo/contracts";
import { ExploreController } from "../controller/explore.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const exploreRouter = Router();

exploreRouter.use(requireAuthOrApiKey);

exploreRouter.get("/summary", requireSpaceRole(SpaceRole.VIEWER), ExploreController.getSummary);
exploreRouter.get("/places", requireSpaceRole(SpaceRole.VIEWER), ExploreController.listPlaces);
exploreRouter.get("/duplicates", requireSpaceRole(SpaceRole.VIEWER), ExploreController.getDuplicates);
exploreRouter.get("/near-duplicates", requireSpaceRole(SpaceRole.VIEWER), ExploreController.getNearDuplicates);
exploreRouter.post(
  "/duplicates/backfill-hashes",
  requireSpaceRole(SpaceRole.EDITOR),
  ExploreController.backfillHashes
);
exploreRouter.post(
  "/places/backfill",
  requireSpaceRole(SpaceRole.EDITOR),
  ExploreController.backfillPlaces
);
